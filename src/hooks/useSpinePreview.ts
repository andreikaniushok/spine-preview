import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SpineDebugRenderer } from "@esotericsoftware/spine-pixi-v8";
import { Container } from "pixi.js";
import {
  attachAtlasRenderPasses,
  buildAtlasAnalysis,
  buildSkeletonStructureStats,
} from "../analytics";
import type {
  AnimationTrack,
  BenchmarkResult,
  BenchmarkUiState,
  PerformanceSnapshot,
  PlaybackMode,
  PlaybackProgress,
  SpineModel,
  TrackMix,
} from "../types";
import type { MessageKey } from "../i18n/messages";
import type { MessageVars } from "../i18n/types";
import { collectDroppedFiles, SpineBundleParser } from "../import";
import { BenchmarkRunner, PerformanceMonitor } from "../metrics";
import { PixiApp, SceneController } from "../pixi";
import { AnimationController, SpineManager } from "../spine";

const STORAGE_KEY = "spine-preview-state";

interface PersistedState {
  speed: number;
  mode: PlaybackMode;
  theme: "dark" | "light";
}

type NoticeLevel = "success" | "error" | "info";

export interface PreviewNotice {
  id: string;
  level: NoticeLevel;
  messageKey: MessageKey;
  vars?: MessageVars;
}

const rendererBackgroundByTheme = {
  dark: "#121A22",
  light: "#E7F2F8",
} as const;
/** Slower emits = fewer React re-renders while analytics tables are mounted. */
const METRICS_EMIT_INTERVAL_MS = 250;
const PLAYBACK_EMIT_INTERVAL_MS = 100;
const EMPTY_PLAYBACK: PlaybackProgress = { time: 0, duration: 0 };

function isShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return Boolean(target.closest("button, a, [role='slider'], [role='combobox'], [role='listbox']"));
}

function getPersistedState(): PersistedState {
  const fallback: PersistedState = { speed: 1, mode: "loop", theme: "dark" };
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return fallback;
  }
  try {
    return { ...fallback, ...(JSON.parse(raw) as Partial<PersistedState>) };
  } catch {
    return fallback;
  }
}

export function useSpinePreview() {
  const [persisted] = useState<PersistedState>(() => getPersistedState());
  const hostRef = useRef<HTMLDivElement | null>(null);
  const pixiRef = useRef<PixiApp | null>(null);
  const sceneRef = useRef<SceneController | null>(null);
  const spineManagerRef = useRef<SpineManager | null>(null);
  const animationRef = useRef<AnimationController | null>(null);
  const metricsRef = useRef<PerformanceMonitor | null>(null);
  const benchmarkRunnerRef = useRef(new BenchmarkRunner());
  const metricsEmitRef = useRef(0);
  const playbackEmitRef = useRef(0);
  const playbackRef = useRef<PlaybackProgress>(EMPTY_PLAYBACK);
  const playbackListenersRef = useRef(new Set<() => void>());
  const seekingRef = useRef(false);

  const [models, setModels] = useState<SpineModel[]>([]);
  const [activeModel, setActiveModel] = useState<SpineModel | null>(null);
  const [activeAnimation, setActiveAnimation] = useState<string | null>(null);
  const [tracks, setTracks] = useState<AnimationTrack[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [speed, setSpeed] = useState(persisted.speed);
  const [mode, setModeState] = useState<PlaybackMode>(persisted.mode);
  const [paused, setPaused] = useState(false);
  const [selectedSkin, setSelectedSkin] = useState<string>("");
  const [alpha, setAlpha] = useState(1);
  const [debugBones, setDebugBones] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">(persisted.theme);
  const [metrics, setMetrics] = useState<PerformanceSnapshot>({
    fps: 0,
    frameTimeMs: 0,
    avgFps: 0,
    avgFrameTimeMs: 0,
    p95FrameTimeMs: 0,
    animationUpdateMs: 0,
    renderMs: 0,
    memoryBytes: null,
  });
  const [notices, setNotices] = useState<PreviewNotice[]>([]);
  const [benchmark, setBenchmark] = useState<BenchmarkUiState>({ status: "idle" });
  const [runHistory, setRunHistory] = useState<BenchmarkResult[]>([]);
  const [stressCount, setStressCount] = useState(1);
  const themeRef = useRef<"dark" | "light">(persisted.theme);

  const centerModelInCanvas = useCallback((model: SpineModel | null) => {
    if (!model) {
      return;
    }
    const scene = sceneRef.current;
    const pixi = pixiRef.current;
    if (!scene || !pixi) {
      return;
    }
    scene.center(model.spine);
    scene.centerInView(pixi.app.renderer.width, pixi.app.renderer.height);
  }, []);

  const recenterView = useCallback(() => {
    centerModelInCanvas(activeModel);
  }, [activeModel, centerModelInCanvas]);

  const pushNotice = useCallback((level: NoticeLevel, messageKey: MessageKey, vars?: MessageVars) => {
    const id = crypto.randomUUID();
    setNotices((old) => [...old, { id, level, messageKey, vars }]);
    window.setTimeout(() => {
      setNotices((old) => old.filter((item) => item.id !== id));
    }, 5500);
  }, []);

  const dismissNotice = useCallback((id: string) => {
    setNotices((old) => old.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ speed, mode, theme }));
  }, [speed, mode, theme]);

  const activeSkinName = activeModel?.spine.skeleton.skin?.name ?? "";

  const skeletonStructure = useMemo(() => {
    if (!activeModel) {
      return null;
    }
    return buildSkeletonStructureStats(activeModel.spine.skeleton);
  }, [activeModel, selectedSkin, activeSkinName]);

  const atlasCore = useMemo(() => {
    if (!activeModel?.atlasText) {
      return null;
    }
    return buildAtlasAnalysis(
      activeModel.atlasText,
      activeModel.atlasFileName,
      activeModel.spine.skeleton,
    );
  }, [activeModel?.id, activeModel?.atlasText, activeModel?.atlasFileName, selectedSkin, activeSkinName]);

  const trackPoseKey = tracks.map((track) => `${track.animation ?? ""}:${track.mix}`).join("|");

  // Draw-call estimate only when pose inputs change — not every frame (that lagged analytics).
  const atlasReport = useMemo(() => {
    if (!atlasCore || !activeModel) {
      return atlasCore;
    }
    return attachAtlasRenderPasses(atlasCore, activeModel.spine.skeleton);
  }, [atlasCore, activeModel, selectedSkin, activeSkinName, trackPoseKey]);

  const liveDrawCalls = atlasReport?.renderPasses?.estimatedDrawCalls ?? null;

  const publishPlayback = useCallback((next: PlaybackProgress) => {
    const time = Math.round(next.time * 100) / 100;
    const prev = playbackRef.current;
    if (prev.time === time && prev.duration === next.duration) {
      return;
    }
    playbackRef.current = { time, duration: next.duration };
    playbackListenersRef.current.forEach((listener) => listener());
  }, []);

  const subscribePlayback = useCallback((listener: () => void) => {
    playbackListenersRef.current.add(listener);
    return () => {
      playbackListenersRef.current.delete(listener);
    };
  }, []);

  const getPlayback = useCallback(() => playbackRef.current, []);
  const publishPlaybackRef = useRef(publishPlayback);
  publishPlaybackRef.current = publishPlayback;

  useEffect(() => {
    animationRef.current?.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    animationRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    themeRef.current = theme;
    pixiRef.current?.setBackground(rendererBackgroundByTheme[theme]);
  }, [theme]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    const pixi = new PixiApp();
    const scene = new SceneController();
    const animationController = new AnimationController();
    void pixi.initialize(host).then(() => {
      pixi.stageRoot.addChild(scene.viewport);
      scene.attach(host);

      const spineLayer = new Container();
      scene.viewport.addChild(spineLayer);

      pixiRef.current = pixi;
      pixi.setBackground(rendererBackgroundByTheme[themeRef.current]);
      sceneRef.current = scene;
      spineManagerRef.current = new SpineManager(spineLayer);
      animationRef.current = animationController;
      metricsRef.current = new PerformanceMonitor(pixi.app);

      pixi.app.ticker.add(() => {
        const monitor = metricsRef.current;
        if (!monitor) {
          return;
        }
        const sample = monitor.getLastSample();
        const now = performance.now();
        if (now - metricsEmitRef.current > METRICS_EMIT_INTERVAL_MS) {
          metricsEmitRef.current = now;
          setMetrics(monitor.getSnapshot());
        }
        if (!seekingRef.current && now - playbackEmitRef.current > PLAYBACK_EMIT_INTERVAL_MS) {
          playbackEmitRef.current = now;
          const progress = animationRef.current?.getProgress();
          if (progress) {
            publishPlaybackRef.current(progress);
          }
        }

        const tickResult = benchmarkRunnerRef.current.tick(sample);
        if (tickResult.kind === "running" && tickResult.shouldEmitProgress) {
          setBenchmark((prev) => ({
            status: "running",
            progress: tickResult.progress,
            skeletonCount: prev.status === "running" ? prev.skeletonCount : 1,
          }));
        } else if (tickResult.kind === "finished") {
          setBenchmark({ status: "done", result: tickResult.result });
          setRunHistory((prev) => [...prev, tickResult.result]);
          spineManagerRef.current?.clearStressInstances();
          setStressCount(1);
        }
      });
    });

    return () => {
      metricsRef.current?.stop();
      pixiRef.current?.destroy();
    };
  }, []);

  const syncPlayback = useCallback(() => {
    const animation = animationRef.current;
    if (!animation) {
      setTracks([]);
      setActiveTrackId(null);
      setActiveAnimation(null);
      publishPlayback(EMPTY_PLAYBACK);
      return;
    }
    const nextTracks = animation.tracks;
    setTracks(nextTracks);
    setActiveTrackId(animation.activeTrackId);
    const active = nextTracks.find((track) => track.id === animation.activeTrackId);
    setActiveAnimation(active?.animation ?? null);
    setPaused(animation.state.paused);
    publishPlayback(animation.getProgress());
  }, [publishPlayback]);

  const bindModel = useCallback(
    (model: SpineModel | null) => {
      const animation = animationRef.current;
      if (!animation) {
        return;
      }
      animation.bind(model);
      animation.setSpeed(speed);
      animation.setMode(mode);
      syncPlayback();
    },
    [mode, speed, syncPlayback],
  );

  const loadFiles = useCallback(async (input: Iterable<File>) => {
    const files = Array.from(input);
    const bundles = SpineBundleParser.parseBundles(files);
    const manager = spineManagerRef.current;
    const animation = animationRef.current;
    const scene = sceneRef.current;
    if (!manager || !animation || !scene) {
      pushNotice("error", "notice.renderer_not_ready");
      return;
    }

    if (files.length === 0) {
      pushNotice("info", "notice.no_files");
      return;
    }

    if (bundles.length === 0) {
      pushNotice("error", "notice.no_valid_bundle");
      return;
    }

    pushNotice("info", "notice.bundles_loading", { count: bundles.length });

    for (const bundle of bundles) {
      try {
        const model = await manager.loadBundle(bundle);
        setModels(manager.models);
        pushNotice("success", "notice.loaded_ok", { name: model.name });
        if (!manager.getActiveModel() || !activeModel) {
          setActiveModel(model);
          bindModel(model);
          centerModelInCanvas(model);
          setSelectedSkin(model.skins[0] ?? "");
        }
      } catch (error) {
        const details =
          error instanceof Error ? error.message : "Unknown error during bundle parsing.";
        pushNotice("error", "notice.load_failed", { name: bundle.name, details });
      }
    }
  }, [activeModel, pushNotice, centerModelInCanvas, bindModel]);

  const loadDataTransfer = useCallback(
    async (dataTransfer: DataTransfer) => {
      const files = await collectDroppedFiles(dataTransfer);
      await loadFiles(files);
    },
    [loadFiles],
  );

  const selectModel = useCallback((id: string) => {
    const manager = spineManagerRef.current;
    const animation = animationRef.current;
    const scene = sceneRef.current;
    if (!manager || !animation || !scene) {
      return;
    }
    const model = manager.setActiveModel(id);
    setActiveModel(model);
    bindModel(model);
    if (model) {
      centerModelInCanvas(model);
      setSelectedSkin(model.skins[0] ?? "");
    }
  }, [centerModelInCanvas, bindModel]);

  const removeModel = useCallback((id: string) => {
    const manager = spineManagerRef.current;
    const animation = animationRef.current;
    const scene = sceneRef.current;
    if (!manager || !animation || !scene) {
      return;
    }

    const nextModel = manager.removeModel(id);
    setModels(manager.models);
    setActiveModel(nextModel);
    setDebugBones(false);

    if (nextModel) {
      bindModel(nextModel);
      centerModelInCanvas(nextModel);
      setSelectedSkin(nextModel.skins[0] ?? "");
      pushNotice("info", "notice.removed_active", { name: nextModel.name });
    } else {
      bindModel(null);
      setSelectedSkin("");
      pushNotice("info", "notice.removed_none");
    }
  }, [pushNotice, centerModelInCanvas, bindModel]);

  const playAnimation = useCallback((name: string) => {
    animationRef.current?.play(name);
    syncPlayback();
  }, [syncPlayback]);

  const selectAnimationTrack = useCallback((trackId: string) => {
    animationRef.current?.selectTrack(trackId);
    syncPlayback();
  }, [syncPlayback]);

  const setTrackAnimation = useCallback((trackId: string, animation: string | null) => {
    animationRef.current?.setTrackAnimation(trackId, animation);
    syncPlayback();
  }, [syncPlayback]);

  const setTrackMix = useCallback((trackId: string, mix: TrackMix) => {
    animationRef.current?.setTrackMix(trackId, mix);
    syncPlayback();
  }, [syncPlayback]);

  const addAnimationTrack = useCallback(() => {
    animationRef.current?.addTrack();
    syncPlayback();
  }, [syncPlayback]);

  const removeAnimationTrack = useCallback((trackId: string) => {
    animationRef.current?.removeTrack(trackId);
    syncPlayback();
  }, [syncPlayback]);

  const seekPlayback = useCallback((time: number) => {
    const animation = animationRef.current;
    if (!animation) {
      return;
    }
    seekingRef.current = true;
    animation.seek(time);
  }, []);

  const endSeekPlayback = useCallback(() => {
    const animation = animationRef.current;
    seekingRef.current = false;
    if (!animation) {
      return;
    }
    animation.finishSeek();
    publishPlayback(animation.getProgress());
  }, [publishPlayback]);

  const setPlaybackMode = useCallback((nextMode: PlaybackMode) => {
    const animation = animationRef.current;
    animation?.setMode(nextMode);
    setModeState(nextMode);
    if (animation) {
      publishPlayback(animation.getProgress());
    }
  }, [publishPlayback]);

  const changeSpeed = useCallback((nextSpeed: number) => {
    animationRef.current?.setSpeed(nextSpeed);
    setSpeed(nextSpeed);
  }, []);

  const togglePause = useCallback(() => {
    if (!activeModel) {
      return;
    }
    animationRef.current?.togglePause();
    setPaused((old) => !old);
  }, [activeModel]);

  const reset = useCallback(() => {
    animationRef.current?.reset();
    syncPlayback();
  }, [syncPlayback]);

  const setSkin = useCallback((skinName: string) => {
    animationRef.current?.setSkin(skinName);
    setSelectedSkin(skinName);
  }, []);

  const setModelAlpha = useCallback((nextAlpha: number) => {
    animationRef.current?.setAlpha(nextAlpha);
    setAlpha(nextAlpha);
  }, []);

  const toggleDebug = useCallback((enabled: boolean) => {
    const model = spineManagerRef.current?.getActiveModel();
    if (!model) return;
    model.spine.debug = enabled ? new SpineDebugRenderer() : undefined;
    setDebugBones(enabled);
  }, []);

  const startBenchmark = useCallback(
    (durationSec: number, skeletonCount: number) => {
      const manager = spineManagerRef.current;
      if (!pixiRef.current || !metricsRef.current || !manager) {
        pushNotice("error", "notice.renderer_not_ready");
        return;
      }
      if (!manager.getActiveModel()) {
        pushNotice("error", "notice.benchmark_need_model");
        return;
      }

      const actualCount = manager.setStressInstanceCount(skeletonCount);
      setStressCount(actualCount);

      if (
        !benchmarkRunnerRef.current.start({
          durationSec,
          skeletonCount: actualCount,
          drawCallsPerSkeleton: liveDrawCalls,
        })
      ) {
        manager.clearStressInstances();
        setStressCount(1);
        return;
      }

      setBenchmark({ status: "running", progress: 0, skeletonCount: actualCount });
      pushNotice("info", "notice.benchmark_started", {
        seconds: durationSec,
        count: actualCount,
      });
    },
    [liveDrawCalls, pushNotice],
  );

  const stopBenchmark = useCallback(() => {
    benchmarkRunnerRef.current.requestStop();
  }, []);

  const clearBenchmark = useCallback(() => {
    benchmarkRunnerRef.current.reset();
    spineManagerRef.current?.clearStressInstances();
    setStressCount(1);
    setBenchmark({ status: "idle" });
  }, []);

  const clearRunHistory = useCallback(() => {
    setRunHistory([]);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isShortcutTarget(event.target)) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        togglePause();
      } else if (event.key.toLowerCase() === "r") {
        reset();
      } else if (event.key.toLowerCase() === "l") {
        setPlaybackMode(mode === "loop" ? "once" : "loop");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, reset, setPlaybackMode, togglePause]);

  const controls = useMemo(
    () => ({
      hostRef,
      subscribePlayback,
      getPlayback,
      viewModel: {
        models,
        activeModel,
        activeAnimation,
        animationTracks: tracks,
        activeTrackId,
        speed,
        mode,
        paused,
        selectedSkin,
        alpha,
        debugBones,
        theme,
        metrics,
        notices,
        benchmark,
        runHistory,
        skeletonStructure,
        skeletonInstanceCount: stressCount,
        drawCalls: liveDrawCalls,
        atlasReport,
      },
      actions: {
        loadFiles,
        loadDataTransfer,
        selectModel,
        removeModel,
        playAnimation,
        selectAnimationTrack,
        setTrackAnimation,
        setTrackMix,
        addAnimationTrack,
        removeAnimationTrack,
        setPlaybackMode,
        changeSpeed,
        togglePause,
        seekPlayback,
        endSeekPlayback,
        reset,
        setSkin,
        setModelAlpha,
        toggleDebug,
        setTheme,
        dismissNotice,
        startBenchmark,
        stopBenchmark,
        clearBenchmark,
        clearRunHistory,
        recenterView,
      },
    }),
    [
      models,
      activeModel,
      activeAnimation,
      tracks,
      activeTrackId,
      speed,
      mode,
      paused,
      selectedSkin,
      alpha,
      debugBones,
      theme,
      metrics,
      notices,
      benchmark,
      runHistory,
      skeletonStructure,
      stressCount,
      liveDrawCalls,
      atlasReport,
      subscribePlayback,
      getPlayback,
      loadFiles,
      loadDataTransfer,
      selectModel,
      removeModel,
      playAnimation,
      selectAnimationTrack,
      setTrackAnimation,
      setTrackMix,
      addAnimationTrack,
      removeAnimationTrack,
      setPlaybackMode,
      changeSpeed,
      togglePause,
      seekPlayback,
      endSeekPlayback,
      reset,
      setSkin,
      setModelAlpha,
      toggleDebug,
      setTheme,
      dismissNotice,
      startBenchmark,
      stopBenchmark,
      clearBenchmark,
      clearRunHistory,
      recenterView,
    ],
  );

  return controls;
}
