import AddIcon from "@mui/icons-material/Add";
import CloseIcon from "@mui/icons-material/Close";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import {
  Box,
  Button,
  Checkbox,
  Collapse,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Popper,
  Select,
  Slider,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import { forwardRef, useEffect, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { useI18n } from "../i18n/useI18n";
import { MAX_ANIMATION_TRACKS, type AnimationTrack, type PlaybackMode, type PlaybackProgress, type SpineModel, type TrackMix } from "../types";

interface PlaybackBarProps {
  activeModel: SpineModel | null;
  animationTracks: AnimationTrack[];
  activeTrackId: string | null;
  speed: number;
  mode: PlaybackMode;
  paused: boolean;
  subscribePlayback: (listener: () => void) => () => void;
  getPlayback: () => PlaybackProgress;
  onTrackSelect: (trackId: string) => void;
  onTrackAnimation: (trackId: string, animation: string | null) => void;
  onTrackMix: (trackId: string, mix: TrackMix) => void;
  onAddTrack: () => void;
  onRemoveTrack: (trackId: string) => void;
  onSpeedChange: (value: number) => void;
  onModeChange: (value: PlaybackMode) => void;
  onPauseToggle: () => void;
  onSeek: (time: number) => void;
  onSeekEnd: () => void;
  onReset: () => void;
}

const speedPreset = [0.5, 1, 1.5, 2];

const visuallyHidden = {
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: 0,
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  whiteSpace: "nowrap",
  border: 0,
} as const;

function formatSeconds(value: number): string {
  return `${value.toFixed(2)}s`;
}

const LockedControl = forwardRef<
  HTMLSpanElement,
  {
    locked: boolean;
    onLocked: (event: MouseEvent<HTMLElement>) => void;
    fill?: boolean;
    children: ReactNode;
  }
>(function LockedControl({ locked, onLocked, fill = false, children }, ref) {
  return (
    <Box
      ref={ref}
      component="span"
      onClick={locked ? onLocked : undefined}
      sx={{
        display: fill ? "flex" : "inline-flex",
        flex: fill ? 1 : undefined,
        minWidth: fill ? 0 : undefined,
        cursor: locked ? "not-allowed" : undefined,
      }}
    >
      <Box
        sx={{
          display: "inherit",
          flex: fill ? 1 : undefined,
          minWidth: fill ? 0 : undefined,
          pointerEvents: locked ? "none" : "auto",
        }}
      >
        {children}
      </Box>
    </Box>
  );
});

/** Playback dock. Parent must be position:relative and sit on the scene footer. */
export function PlaybackBar(props: PlaybackBarProps) {
  const {
    activeModel,
    animationTracks,
    activeTrackId,
    speed,
    mode,
    paused,
    subscribePlayback,
    getPlayback,
    onTrackSelect,
    onTrackAnimation,
    onTrackMix,
    onAddTrack,
    onRemoveTrack,
    onSpeedChange,
    onModeChange,
    onPauseToggle,
    onSeek,
    onSeekEnd,
    onReset,
  } = props;

  const { t } = useI18n();
  const playback = useSyncExternalStore(subscribePlayback, getPlayback, getPlayback);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [tracksOpen, setTracksOpen] = useState(false);
  const animations = activeModel?.animations ?? [];
  const hasModel = activeModel !== null;
  const shownTracks: AnimationTrack[] =
    animationTracks.length > 0
      ? animationTracks
      : [{ id: "pending", animation: null, mix: "replace" }];
  const canAddTrack =
    hasModel && animationTracks.length > 0 && animationTracks.length < MAX_ANIMATION_TRACKS;
  const canControl = playback.duration > 0;
  const [hint, setHint] = useState<{ el: HTMLElement; at: number } | null>(null);
  const sliderMax = playback.duration > 0 ? playback.duration : 1;
  const shownTime = scrubTime ?? playback.time;
  const sliderValue =
    playback.duration > 0 ? Math.min(Math.max(shownTime, 0), playback.duration) : 0;

  useEffect(() => {
    if (!hint) {
      return;
    }
    const timer = window.setTimeout(() => setHint(null), 2200);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const showLockedHint = (event: MouseEvent<HTMLElement>) => {
    setHint({ el: event.currentTarget, at: Date.now() });
  };

  return (
    <Paper
      component="section"
      aria-label={t("control.playback")}
      elevation={8}
      sx={{
        position: "absolute",
        zIndex: 3,
        left: { xs: 8, md: 0 },
        right: { xs: 8, md: 0 },
        bottom: { xs: 8, md: "100%" },
        display: "flex",
        flexDirection: "column",
        maxHeight: "min(62dvh, 520px)",
        overflow: "hidden",
        borderStyle: "solid",
        borderColor: "divider",
        borderWidth: { xs: 1, md: "1px 0 0" },
        borderRadius: 0,
        bgcolor: "background.paper",
        backgroundImage: (theme) =>
          `linear-gradient(to bottom, ${alpha(theme.palette.primary.main, 0.07)}, ${alpha(theme.palette.primary.main, 0)} 40px)`,
        boxShadow: (theme) =>
          `0 -16px 40px ${alpha(theme.palette.common.black, theme.palette.mode === "dark" ? 0.35 : 0.1)}`,
      }}
    >
      <Collapse in={tracksOpen} unmountOnExit>
        <Box
          id="animation-tracks-content"
          role="region"
          aria-label={t("control.tracks")}
          sx={{
            overflow: "auto",
            maxHeight: "min(40dvh, 320px)",
            px: { xs: 1.5, md: 2 },
            pt: 1.5,
            pb: 1.25,
            borderBottom: 1,
            borderColor: "divider",
            bgcolor: (theme) => alpha(theme.palette.common.black, theme.palette.mode === "dark" ? 0.18 : 0.03),
          }}
        >
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">
              {t("control.tracks_hint")}
            </Typography>
            {shownTracks.map((track, index) => {
              const isActive = hasModel && track.id === activeTrackId;
              const selectedAnimation = animations.includes(track.animation ?? "") ? (track.animation ?? "") : "";
              return (
                <Box
                  key={track.id}
                  sx={{
                    border: 1,
                    borderColor: isActive ? "primary.main" : "divider",
                    bgcolor: isActive ? "action.selected" : "background.paper",
                    p: 1,
                  }}
                >
                  <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.75 }}>
                    <Button
                      size="small"
                      variant={isActive ? "contained" : "text"}
                      disabled={!hasModel}
                      aria-pressed={isActive}
                      onClick={() => onTrackSelect(track.id)}
                      sx={{ minHeight: 44, px: 1.25 }}
                    >
                      {t("control.track_label", { index })}
                    </Button>
                    <IconButton
                      aria-label={t("control.remove_track", { index })}
                      disabled={!hasModel || animationTracks.length < 2}
                      onClick={() => onRemoveTrack(track.id)}
                      sx={{ width: 44, height: 44 }}
                    >
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                  <FormControl fullWidth size="small" disabled={!hasModel || animations.length === 0}>
                    <InputLabel id={`track-${track.id}-label`}>{t("control.select_animation")}</InputLabel>
                    <Select
                      labelId={`track-${track.id}-label`}
                      label={t("control.select_animation")}
                      value={selectedAnimation}
                      onChange={(event) => {
                        const name = event.target.value;
                        onTrackAnimation(track.id, name || null);
                      }}
                    >
                      <MenuItem value="">
                        <em>{t("control.track_empty")}</em>
                      </MenuItem>
                      {animations.map((name) => (
                        <MenuItem key={name} value={name} sx={{ whiteSpace: "normal" }}>
                          {name}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  {index > 0 ? (
                    <FormControlLabel
                      disabled={!hasModel}
                      sx={{ m: 0, mt: 0.5 }}
                      control={
                        <Checkbox
                          size="small"
                          checked={track.mix === "add"}
                          onChange={(event) => onTrackMix(track.id, event.target.checked ? "add" : "replace")}
                          slotProps={{ input: { "aria-label": t("control.track_additive") } }}
                        />
                      }
                      label={t("control.track_additive")}
                    />
                  ) : null}
                </Box>
              );
            })}
            <Button
              fullWidth
              variant="outlined"
              startIcon={<AddIcon aria-hidden />}
              disabled={!canAddTrack}
              onClick={onAddTrack}
              sx={{ minHeight: 44 }}
            >
              {t("control.add_track")}
            </Button>
          </Stack>
        </Box>
      </Collapse>

      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ alignItems: "center", flexWrap: "wrap", px: { xs: 1, md: 1.5 }, py: 0.75 }}
      >
          <LockedControl locked={!canControl} onLocked={showLockedHint} fill>
            <Slider
              aria-labelledby="progress-label"
              min={0}
              max={sliderMax}
              step={0.01}
              size="small"
              value={sliderValue}
              disabled={!canControl}
              onChange={(_, value) => {
                const next = value as number;
                setScrubTime(next);
                onSeek(next);
              }}
              onChangeCommitted={() => {
                onSeekEnd();
                setScrubTime(null);
              }}
              sx={(theme) => ({
                py: 0,
                height: 28,
                width: "100%",
                color: "primary.main",
                "& .MuiSlider-rail": {
                  height: 4,
                  opacity: 1,
                  backgroundColor: alpha(theme.palette.text.primary, theme.palette.mode === "dark" ? 0.2 : 0.16),
                },
                "& .MuiSlider-track": { height: 4, border: "none" },
                "& .MuiSlider-thumb": {
                  width: 16,
                  height: 16,
                  "&:hover, &.Mui-focusVisible, &.Mui-active": {
                    boxShadow: `0 0 0 6px ${alpha(theme.palette.primary.main, 0.28)}`,
                  },
                },
              })}
            />
          </LockedControl>
          <Typography
            id="progress-label"
            variant="body2"
            sx={{ flexShrink: 0, minWidth: 132, textAlign: "right", fontVariantNumeric: "tabular-nums" }}
          >
            <Box component="span" sx={visuallyHidden}>
              {t("control.progress")}:{" "}
            </Box>
            {formatSeconds(shownTime)}
            <Box component="span" sx={{ color: "text.secondary" }}>
              {" / "}
              {formatSeconds(playback.duration)}
            </Box>
            </Typography>
          <Tooltip title={canControl ? (paused ? t("control.play") : t("control.pause")) : ""}>
            <LockedControl locked={!canControl} onLocked={showLockedHint}>
              <Button
                variant="contained"
                aria-label={paused ? t("control.play") : t("control.pause")}
                disabled={!canControl}
                onClick={onPauseToggle}
                sx={{ minWidth: 44, width: 44, height: 44, p: 0 }}
              >
                {paused ? <PlayArrowIcon /> : <PauseIcon />}
              </Button>
            </LockedControl>
          </Tooltip>
          <Tooltip title={canControl ? t("control.reset") : ""}>
            <LockedControl locked={!canControl} onLocked={showLockedHint}>
              <Button
                aria-label={t("control.reset")}
                disabled={!canControl}
                onClick={onReset}
                sx={{ minWidth: 44, width: 44, height: 44, p: 0 }}
              >
                <RestartAltIcon />
              </Button>
            </LockedControl>
          </Tooltip>
          <Box
            aria-hidden
            sx={{ width: "1px", height: 28, bgcolor: "divider", display: { xs: "none", sm: "block" } }}
          />
          <LockedControl locked={!canControl} onLocked={showLockedHint}>
            <ToggleButtonGroup
              exclusive
              disabled={!canControl}
              value={mode}
              aria-labelledby="mode-label"
              onChange={(_, value: PlaybackMode | null) => {
                if (value) onModeChange(value);
              }}
            >
              <ToggleButton value="loop" sx={{ minHeight: 44, px: 1.75 }}>
                {t("control.loop")}
              </ToggleButton>
              <ToggleButton value="once" sx={{ minHeight: 44, px: 1.75 }}>
                {t("control.once")}
              </ToggleButton>
            </ToggleButtonGroup>
          </LockedControl>
          <LockedControl locked={!canControl} onLocked={showLockedHint}>
            <ToggleButtonGroup
              exclusive
              disabled={!canControl}
              value={String(speed)}
              aria-labelledby="speed-label"
              onChange={(_, value: string | null) => {
                if (value) onSpeedChange(Number(value));
              }}
            >
              {speedPreset.map((item) => (
                <ToggleButton key={item} value={String(item)} sx={{ minHeight: 44, minWidth: 44, px: 1.25 }}>
                  {item}x
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </LockedControl>
          <Button
            aria-expanded={tracksOpen}
            aria-controls="animation-tracks-content"
            aria-pressed={tracksOpen}
            onClick={() => setTracksOpen((open) => !open)}
            endIcon={
              <ExpandLessIcon
                aria-hidden
                sx={{
                  transform: tracksOpen ? "rotate(180deg)" : "none",
                  transition: (theme) => theme.transitions.create("transform"),
                  "@media (prefers-reduced-motion: reduce)": { transition: "none" },
                }}
              />
            }
            sx={{
              minHeight: 44,
              px: 1.5,
              bgcolor: tracksOpen ? "action.selected" : "transparent",
            }}
          >
            {t("control.tracks")}
          </Button>
        <Typography id="mode-label" sx={visuallyHidden}>
          {t("control.mode")}
        </Typography>
        <Typography id="speed-label" sx={visuallyHidden}>
          {t("control.speed")}
        </Typography>
      </Stack>
      <Popper
        open={hint !== null}
        anchorEl={hint?.el ?? null}
        placement="top"
        modifiers={[{ name: "offset", options: { offset: [0, 8] } }]}
      >
        <Paper elevation={6} sx={{ px: 1.25, py: 0.75, border: 1, borderColor: "divider", maxWidth: 260 }}>
          <Typography variant="body2" role="status">
            {t("control.player_locked")}
          </Typography>
        </Paper>
      </Popper>
    </Paper>
  );
}
