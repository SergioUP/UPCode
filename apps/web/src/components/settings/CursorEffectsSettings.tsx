import {
  CheckIcon,
  CrosshairIcon,
  FocusIcon,
  Grid2X2Icon,
  MagnetIcon,
  MousePointer2Icon,
  PaintbrushIcon,
  RadiusIcon,
  SwordsIcon,
  WavesIcon,
  WindIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";

import { CursorPreview } from "../../cursor/CursorPreview";
import { useCursorPreferences } from "../../cursor/preferences";
import {
  CURSOR_PROFILES,
  CURSOR_STYLES,
  CURSOR_STYLE_IDS,
  cursorTuningFor,
  defaultCursorTuning,
  supportsCursorSlider,
  type CursorProfile,
  type CursorSlider,
  type CursorStyleId,
  type CursorTuning,
} from "../../cursor/styles";
import { supportsCursorAnimation } from "../../cursor/surface";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsSection } from "./settingsLayout";

const GLYPHS: Record<CursorStyleId, LucideIcon> = {
  system: MousePointer2Icon,
  minimal: RadiusIcon,
  pulse: WavesIcon,
  neon: WindIcon,
  shinobi: SwordsIcon,
  target: FocusIcon,
  ghost: WindIcon,
  magnetic: MagnetIcon,
  cyber: CrosshairIcon,
  ink: PaintbrushIcon,
  energy: ZapIcon,
  pixel: Grid2X2Icon,
};
const SLIDERS: ReadonlyArray<{ readonly key: CursorSlider; readonly label: string }> = [
  { key: "intensity", label: "Intensity" },
  { key: "size", label: "Size" },
  { key: "trail", label: "Trail length" },
  { key: "duration", label: "Fade duration" },
  { key: "speed", label: "Animation speed" },
  { key: "glow", label: "Glow" },
];
const PROFILES: ReadonlyArray<{ readonly id: CursorProfile; readonly label: string }> = [
  { id: "professional", label: "Professional" },
  { id: "balanced", label: "Balanced" },
  { id: "immersive", label: "Immersive" },
];

type PreviewSlot = CursorStyleId | "stage";

export function CursorEffectsSettings() {
  const [preferences, setPreferences] = useCursorPreferences();
  const { style } = preferences;
  const tunings = useMemo(
    () => new Map(CURSOR_STYLE_IDS.map((id) => [id, cursorTuningFor(preferences, id)] as const)),
    [preferences],
  );
  const tuning = tunings.get(style) ?? defaultCursorTuning(style);
  const previewGroup = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<PreviewSlot | null>(null);
  const [autoplay, setAutoplay] = useState<PreviewSlot>("stage");
  const id = useId();
  const selectedStyle = CURSOR_STYLES[style];
  const profileValues = CURSOR_PROFILES[tuning.profile];
  const profileMatches = SLIDERS.every(({ key }) => tuning[key] === profileValues[key]);

  useEffect(() => {
    const group = previewGroup.current;
    if (!group || hovered !== null) return;
    let timer: number | undefined;
    let visible = false;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => window.clearInterval(timer);
    const sync = () => {
      stop();
      if (
        !visible ||
        !supportsCursorAnimation() ||
        document.visibilityState !== "visible" ||
        !document.hasFocus()
      )
        return;
      timer = window.setInterval(() => {
        const slots = [...group.querySelectorAll<HTMLElement>("[data-cursor-preview]")]
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.top >= 0 && box.bottom <= window.innerHeight;
          })
          .map((element) => element.dataset.cursorPreview as PreviewSlot);
        setAutoplay((previous) => slots[(slots.indexOf(previous) + 1) % slots.length] ?? previous);
      }, 2900);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    observer.observe(group);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("blur", stop);
    motion.addEventListener("change", sync);
    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("blur", stop);
      motion.removeEventListener("change", sync);
    };
  }, [hovered]);

  function select(next: CursorStyleId) {
    setAutoplay("stage");
    setPreferences((current) => ({ ...current, style: next }));
  }

  function tune(patch: Partial<CursorTuning>) {
    setAutoplay("stage");
    setPreferences((current) => ({
      ...current,
      tuning: { ...current.tuning, [style]: { ...cursorTuningFor(current, style), ...patch } },
    }));
  }

  const preview = (slot: PreviewSlot) => ({
    slot,
    active: (hovered ?? autoplay) === slot,
    autoplay: hovered === null && autoplay === slot,
    onEnter: () => setHovered(slot),
    onLeave: () => setHovered((previous) => (previous === slot ? null : previous)),
  });

  return (
    <SettingsSection title="Cursor Effects" id="appearance-cursor-effects">
      <div ref={previewGroup} className="grid gap-4 p-3 sm:p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <CursorPreview {...preview("stage")} styleId={style} tuning={tuning} large>
            <div className="grid justify-items-center gap-2 p-4 text-center">
              <Button variant="outline" size="sm">
                Try a click
              </Button>
              <p className="max-w-40 text-2xs text-muted-foreground">
                Move your mouse here to try {selectedStyle.name}.
              </p>
            </div>
          </CursorPreview>
          <div className="flex min-w-0 flex-col justify-center gap-3 rounded-lg border border-border bg-muted/25 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground">{selectedStyle.name}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{selectedStyle.description}</p>
              </div>
              {style !== "system" ? (
                <Button size="xs" variant="ghost-muted" onClick={() => select("system")}>
                  Turn off
                </Button>
              ) : null}
            </div>
            {style === "system" ? (
              <p className="text-xs text-muted-foreground">
                Try any style below before selecting it.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <ToggleGroup
                  variant="segmented"
                  size="sm"
                  aria-label="Cursor intensity profile"
                  value={profileMatches ? [tuning.profile] : []}
                  onValueChange={(values) => {
                    const profile = PROFILES.find((item) => item.id === values[0]);
                    if (profile) tune({ ...CURSOR_PROFILES[profile.id], profile: profile.id });
                  }}
                >
                  {PROFILES.map((profile) => (
                    <Toggle key={profile.id} value={profile.id}>
                      {profile.label}
                    </Toggle>
                  ))}
                </ToggleGroup>
                {!profileMatches ? (
                  <span className="text-xs text-muted-foreground">Custom</span>
                ) : null}
              </div>
            )}
          </div>
        </div>
        <div
          className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 2xl:grid-cols-4"
          role="group"
          aria-label="Cursor styles"
        >
          {CURSOR_STYLE_IDS.map((key) => {
            const item = CURSOR_STYLES[key];
            const itemTuning = tunings.get(key) ?? defaultCursorTuning(key);
            const Glyph = GLYPHS[key];
            const selected = key === style;
            const swatch = {
              "--cursor-swatch": itemTuning.followAccent
                ? "var(--app-theme-accent)"
                : itemTuning.color,
            } as CSSProperties;
            return (
              <div
                key={key}
                style={swatch}
                className={cn(
                  "group/cursor relative flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card/60 motion-safe:transition-colors",
                  selected ? "border-ring/65" : "border-border hover:border-ring/40",
                )}
              >
                <CursorPreview {...preview(key)} styleId={key} tuning={itemTuning}>
                  <span
                    aria-hidden="true"
                    data-cursor-target
                    className="grid size-8 place-items-center rounded-lg border border-(--cursor-swatch)/30 bg-(--cursor-swatch)/10 text-(--cursor-swatch) motion-safe:transition-transform motion-safe:group-hover/cursor:scale-105"
                  >
                    <Glyph className="size-4" />
                  </span>
                </CursorPreview>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => select(key)}
                  className="flex min-w-0 flex-1 items-start gap-1.5 px-2.5 py-2 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-foreground">{item.name}</span>
                    <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
                      {item.description}
                    </span>
                  </span>
                  {selected ? (
                    <CheckIcon
                      aria-hidden="true"
                      className="mt-0.5 size-3.5 shrink-0 text-(--app-theme-accent)"
                    />
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>

        {style !== "system" ? (
          <div className="grid gap-3 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Fine tuning</h3>
              <Button
                variant="ghost-muted"
                size="xs"
                onClick={() => tune(defaultCursorTuning(style))}
              >
                Reset style
              </Button>
            </div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {SLIDERS.filter(({ key }) => supportsCursorSlider(style, key, tuning.click)).map(
                ({ key, label }) => {
                  const ratio = tuning[key] / 100;
                  const slider = {
                    "--settings-slider-progress": `${tuning[key]}%`,
                    "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
                  } as CSSProperties;
                  return (
                    <div key={key} className="grid gap-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <label htmlFor={`${id}-${key}`}>{label}</label>
                        <output
                          htmlFor={`${id}-${key}`}
                          className="font-mono text-2xs text-muted-foreground tabular-nums"
                        >
                          {tuning[key]}%
                        </output>
                      </div>
                      <input
                        id={`${id}-${key}`}
                        className="settings-slider w-full"
                        type="range"
                        min={0}
                        max={100}
                        value={tuning[key]}
                        style={slider}
                        onChange={(event) => tune({ [key]: event.currentTarget.valueAsNumber })}
                      />
                    </div>
                  );
                },
              )}
              <label className="flex items-center justify-between gap-2 text-xs">
                Use theme accent{" "}
                <Switch
                  checked={tuning.followAccent}
                  onCheckedChange={(followAccent) => tune({ followAccent })}
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs">
                Click effects{" "}
                <Switch checked={tuning.click} onCheckedChange={(click) => tune({ click })} />
              </label>
              {!tuning.followAccent ? (
                <label className="flex items-center justify-between gap-2 text-xs">
                  Effect color{" "}
                  <input
                    type="color"
                    className="size-7 cursor-pointer rounded border border-border bg-background"
                    value={tuning.color}
                    onChange={(event) => tune({ color: event.currentTarget.value })}
                  />
                </label>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </SettingsSection>
  );
}
