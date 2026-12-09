import { useId, useRef, useState, type CSSProperties } from "react";

import { compressImageForStash } from "../../lib/imageCompression";
import {
  DEFAULT_SHINOBI_APPEARANCE,
  useShinobiAppearance,
  useShinobiWallpaper,
} from "../../shinobiAppearance";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const CONTROLS = [
  { key: "opacity", label: "Wallpaper opacity", min: 0, max: 100, unit: "%" },
  { key: "darkness", label: "Wallpaper darkness", min: 0, max: 100, unit: "%" },
  { key: "blur", label: "Wallpaper blur", min: 0, max: 16, unit: " px" },
  { key: "accent", label: "Vermilion intensity", min: 0, max: 100, unit: "%" },
] as const;

const TOGGLES = [
  { key: "focus", label: "Focus mode", description: "Hide artwork and fog and use solid panels." },
  { key: "wallpaper", label: "Show wallpaper" },
  {
    key: "ambientMotion",
    label: "Ambient fog",
    description: "Add a slow drift when system motion preferences allow it.",
  },
  {
    key: "themeTypography",
    label: "Shinobi typography",
    description: "Use Shippori Mincho headings and Zen Kaku Gothic New as the interface default.",
  },
] as const;

export function ShinobiAppearanceSettings() {
  const [preferences, update] = useShinobiAppearance();
  const [wallpaper, setWallpaper] = useShinobiWallpaper();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const id = useId();

  async function loadWallpaper(file: File) {
    setUploading(true);
    setError("");
    try {
      const result = await compressImageForStash(file);
      if (!result.ok) {
        setError("Could not use that image. Choose a smaller PNG, JPEG, or WebP.");
        return;
      }
      setWallpaper(result.image.dataUrl);
    } catch {
      setError("Could not read the selected image.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <SettingsSection title="Shinobi" id="appearance-shinobi">
      <SettingsRow
        title="Wallpaper image"
        description={
          error || (wallpaper ? "Custom image on this device." : "Built-in ink landscape.")
        }
        control={
          <div className="flex flex-wrap gap-2">
            <input
              ref={fileInput}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void loadWallpaper(file);
              }}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
            >
              Choose image
            </Button>
            {wallpaper ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={uploading}
                onClick={() => {
                  setError("");
                  setWallpaper(null);
                }}
              >
                Restore original
              </Button>
            ) : null}
          </div>
        }
      />
      {CONTROLS.map(({ key, label, min, max, unit }) => {
        const ratio = (preferences[key] - min) / (max - min);
        const sliderStyle = {
          "--settings-slider-progress": `${ratio * 100}%`,
          "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
        } as CSSProperties;
        return (
          <SettingsRow
            key={key}
            title={label}
            control={
              <div className="flex w-full items-center gap-3 sm:w-52">
                <output
                  className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs tabular-nums"
                  htmlFor={`${id}-${key}`}
                >
                  {preferences[key]}
                  {unit}
                </output>
                <input
                  type="range"
                  className="settings-slider min-w-0 flex-1"
                  id={`${id}-${key}`}
                  aria-label={label}
                  min={min}
                  max={max}
                  style={sliderStyle}
                  value={preferences[key]}
                  onChange={(event) => {
                    const value = event.currentTarget.valueAsNumber;
                    update((current) => ({ ...current, [key]: value }));
                  }}
                />
              </div>
            }
          />
        );
      })}
      {TOGGLES.map((toggle) => (
        <SettingsRow
          key={toggle.key}
          title={toggle.label}
          {...("description" in toggle ? { description: toggle.description } : {})}
          control={
            <Switch
              aria-label={toggle.label}
              checked={preferences[toggle.key]}
              onCheckedChange={(checked) =>
                update((current) => ({ ...current, [toggle.key]: checked }))
              }
            />
          }
        />
      ))}
      <SettingsRow
        title="Shinobi preferences"
        control={
          <Button size="sm" variant="ghost" onClick={() => update(DEFAULT_SHINOBI_APPEARANCE)}>
            Reset
          </Button>
        }
      />
    </SettingsSection>
  );
}
