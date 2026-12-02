import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputLabel,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Slider,
  Stack,
  Typography,
} from "@mui/material";
import { useI18n } from "../i18n/useI18n";
import { type AnimationTrack, type SpineModel } from "../types";

interface ControlPanelProps {
  models: SpineModel[];
  activeModel: SpineModel | null;
  activeAnimation: string | null;
  animationTracks: AnimationTrack[];
  activeTrackId: string | null;
  selectedSkin: string;
  alpha: number;
  debugBones: boolean;
  onModelSelect: (id: string) => void;
  onModelRemove: (id: string) => void;
  onAnimationPlay: (name: string) => void;
  onSkinChange: (name: string) => void;
  onAlphaChange: (value: number) => void;
  onDebugToggle: (value: boolean) => void;
}

export function ControlPanel(props: ControlPanelProps) {
  const {
    models,
    activeModel,
    activeAnimation,
    animationTracks,
    activeTrackId,
    selectedSkin,
    alpha,
    debugBones,
    onModelSelect,
    onModelRemove,
    onAnimationPlay,
    onSkinChange,
    onAlphaChange,
    onDebugToggle,
  } = props;

  const { t } = useI18n();
  const animations = activeModel?.animations ?? [];
  const hasModel = activeModel !== null;
  const skins = activeModel?.skins ?? [];
  const activeTrackIndex = Math.max(
    0,
    animationTracks.findIndex((track) => track.id === activeTrackId),
  );

  return (
    <Paper
      component="aside"
      square
      elevation={0}
      sx={{
        gridArea: "controls",
        width: "100%",
        maxWidth: "100%",
        minWidth: 0,
        boxSizing: "border-box",
        borderRight: { xs: 0, md: 1 },
        borderBottom: { xs: 1, md: 0 },
        borderColor: "divider",
        p: { xs: 1.25, md: 2 },
        display: "flex",
        flexDirection: "column",
        gap: { xs: 1.25, md: 2 },
        minHeight: 0,
        height: { xs: "auto", md: "100%" },
        maxHeight: { xs: "min(42dvh, 100%)", md: "none" },
        overflowY: "auto",
        overflowX: "hidden",
        WebkitOverflowScrolling: "touch",
        overscrollBehavior: "contain",
      }}
    >
      <Stack spacing={1}>
        <Typography variant="subtitle2">{t("control.models")}</Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
          <FormControl fullWidth size="small" disabled={models.length === 0} sx={{ minWidth: 0 }}>
            <InputLabel id="model-select-label">{t("control.select_model")}</InputLabel>
            <Select
              labelId="model-select-label"
              label={t("control.select_model")}
              value={activeModel?.id ?? ""}
              disabled={models.length === 0}
              onChange={(e) => onModelSelect(e.target.value)}
            >
              <MenuItem value="">
                <em>{t("control.select_model")}</em>
              </MenuItem>
              {models.map((model) => (
                <MenuItem key={model.id} value={model.id}>
                  {model.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button
            color="error"
            size="small"
            disabled={!activeModel}
            onClick={() => activeModel && onModelRemove(activeModel.id)}
            sx={{ flexShrink: 0 }}
          >
            {t("control.delete_model")}
          </Button>
        </Stack>
      </Stack>

      <Stack spacing={1} sx={{ flexShrink: 0 }}>
        <Typography variant="subtitle2">{t("control.animations")}</Typography>
        <Typography variant="caption" color="text.secondary">
          {t("control.assign_track", { index: activeTrackIndex })}
        </Typography>

        <FormControl
          fullWidth
          size="small"
          sx={{ display: { xs: "flex", md: "none" } }}
        >
          <Select
            value={activeAnimation ?? ""}
            displayEmpty
            disabled={animations.length === 0}
            aria-label={t("control.animations")}
            onChange={(e) => {
              const name = e.target.value;
              if (name) onAnimationPlay(name);
            }}
            renderValue={(selected) => {
              if (!selected) {
                return (
                  <Typography component="span" variant="body2" color="text.secondary">
                    {animations.length === 0
                      ? t("control.no_animations")
                      : t("control.select_animation")}
                  </Typography>
                );
              }
              return selected;
            }}
            MenuProps={{
              slotProps: {
                paper: { sx: { maxHeight: "50dvh" } },
              },
            }}
          >
            {animations.length === 0 ? (
              <MenuItem value="" disabled>
                <em>{t("control.no_animations")}</em>
              </MenuItem>
            ) : (
              animations.map((name) => (
                <MenuItem key={name} value={name} sx={{ whiteSpace: "normal" }}>
                  {name}
                </MenuItem>
              ))
            )}
          </Select>
        </FormControl>

        <List
          dense
          sx={{
            display: { xs: "none", md: "block" },
            maxHeight: 220,
            overflow: "auto",
            border: 1,
            borderColor: "divider",
            borderRadius: 1,
            py: 0,
          }}
        >
          {animations.length > 0 ? (
            animations.map((name) => {
              const usedOn = animationTracks
                .flatMap((track, index) => (track.animation === name ? [index] : []))
                .map((index) => t("control.track_label", { index }))
                .join(", ");
              return (
              <ListItemButton
                key={name}
                selected={activeAnimation === name}
                onClick={() => onAnimationPlay(name)}
              >
                <ListItemText
                  primary={name}
                  secondary={usedOn || undefined}
                  slotProps={{
                    primary: {
                      variant: "body2",
                      sx: { whiteSpace: "normal", wordBreak: "break-word" },
                    },
                    secondary: {
                      variant: "caption",
                    },
                  }}
                />
              </ListItemButton>
              );
            })
          ) : (
            <Box sx={{ px: 1.5, py: 1 }}>
              <Typography variant="body2" color="text.secondary">
                {t("control.no_animations")}
              </Typography>
            </Box>
          )}
        </List>
      </Stack>

      <Stack spacing={1.5}>
        <Typography variant="subtitle2">{t("control.appearance")}</Typography>
        <FormControl fullWidth size="small" disabled={!hasModel || skins.length === 0}>
          <InputLabel id="skin-label">{t("control.skin")}</InputLabel>
          <Select
            labelId="skin-label"
            label={t("control.skin")}
            value={skins.includes(selectedSkin) ? selectedSkin : ""}
            disabled={!hasModel || skins.length === 0}
            onChange={(e) => onSkinChange(e.target.value)}
          >
            {skins.length > 0 ? (
              skins.map((skinName) => (
                <MenuItem key={skinName} value={skinName}>
                  {skinName}
                </MenuItem>
              ))
            ) : (
              <MenuItem value="">{t("control.default_skin")}</MenuItem>
            )}
          </Select>
        </FormControl>
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            {t("control.alpha")}: {alpha.toFixed(2)}
          </Typography>
          <Slider
            aria-label={t("control.alpha")}
            min={0.2}
            max={1}
            step={0.05}
            value={alpha}
            disabled={!hasModel}
            onChange={(_, value) => onAlphaChange(value as number)}
            size="small"
          />
        </Box>
        <FormControlLabel
          disabled={!hasModel}
          control={
            <Checkbox
              checked={debugBones}
              onChange={(e) => onDebugToggle(e.target.checked)}
              slotProps={{ input: { "aria-label": t("control.debug_bones") } }}
            />
          }
          label={t("control.debug_bones")}
        />
      </Stack>

    </Paper>
  );
}
