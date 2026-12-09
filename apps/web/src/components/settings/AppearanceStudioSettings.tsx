import { CheckIcon, ImageIcon, MonitorIcon } from "lucide-react";
import { useId, useRef, useState, type CSSProperties } from "react";
import { Link } from "@tanstack/react-router";
import { AmbientBackground } from "../../appearance/AmbientBackground";
import { useStudioThemeId } from "../../appearance/useStudioThemeId";
import {
  BACKGROUNDS,
  BACKGROUND_IDS,
  DEFAULT_STUDIO_PREFERENCES,
  STUDIO_PROFILES,
  resolveBackground,
  resolveBackgroundImage,
  type BackgroundChoice,
  type BackgroundId,
  type StudioPreferences,
  useStudioPreferences,
} from "../../appearance/preferences";
import { compressImageForStash } from "../../lib/imageCompression";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const BACKGROUND_CONTROLS = [
  { key: "intensity", label: "Intensity" },
  { key: "opacity", label: "Opacity" },
  { key: "speed", label: "Speed" },
  { key: "density", label: "Particle density" },
  { key: "blur", label: "Blur" },
] as const;
const BACKGROUND_CHOICES = ["off", "recommended", ...BACKGROUND_IDS] as const;
const STUDIO_SECTIONS = [
  ["appearance", "Themes"],
  ["appearance-backgrounds", "Animated Backgrounds"],
  ["appearance-welcome", "Welcome Experience"],
  ["appearance-cursor-effects", "Cursor Effects"],
  ["appearance-microinteractions", "Microinteractions"],
  ["appearance-visual-effects", "Visual Effects"],
  ["appearance-performance", "Performance"],
] as const;

export function AppearanceStudioNavigation() {
  return (
    <nav aria-label="Appearance Studio" className="space-y-2 px-3 sm:px-4">
      <h2 className="text-base font-semibold tracking-tight">Appearance Studio</h2>
      <div className="flex flex-wrap gap-1.5">
        {STUDIO_SECTIONS.map(([id, title]) => (
          <Button
            key={id}
            size="xs"
            variant="outline"
            onClick={() => {
              const section = document.getElementById(id);
              section?.scrollIntoView({
                block: "start",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              });
              section?.focus({ preventScroll: true });
            }}
          >
            {title}
          </Button>
        ))}
      </div>
    </nav>
  );
}

function BackgroundCard({
  choice,
  current,
  onChoose,
  onHover,
  children,
}: {
  readonly choice: BackgroundChoice;
  readonly current: boolean;
  readonly onChoose: () => void;
  readonly onHover: (over: boolean) => void;
  readonly children: React.ReactNode;
}) {
  const effect = choice === "off" || choice === "recommended" ? undefined : BACKGROUNDS[choice];
  const name = effect?.name ?? (choice === "off" ? "Off" : "Theme Recommended");
  const description =
    effect?.description ??
    (choice === "off" ? "Turn off the ambient layer." : "Follow the current theme.");
  return (
    <button
      type="button"
      aria-pressed={current}
      onClick={onChoose}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onHover(true);
      }}
      onPointerLeave={() => onHover(false)}
      className={cn(
        "group relative min-w-0 overflow-hidden rounded-lg border bg-card/60 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-colors",
        current ? "border-ring/65" : "border-border hover:border-ring/40",
      )}
    >
      <span
        data-studio-background-kind={choice}
        data-studio-background-card
        className="relative block h-18 overflow-hidden border-b border-border/60"
      >
        {children}
      </span>
      <span className="flex min-w-0 items-start justify-between gap-1 px-2.5 py-2">
        <span className="min-w-0">
          <span className="block text-xs font-semibold">{name}</span>
          <span className="mt-0.5 block text-2xs leading-snug text-muted-foreground">
            {description}
          </span>
        </span>
        {current ? (
          <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-(--app-theme-accent)" />
        ) : null}
      </span>
    </button>
  );
}

export function AnimatedBackgroundSettings() {
  const [settings, setSettings] = useStudioPreferences();
  const theme = useStudioThemeId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<BackgroundChoice | null>(null);
  const uid = useId();
  const current = resolveBackground(settings.background, theme);
  const image = resolveBackgroundImage(settings, theme, current);
  const patch = (change: Partial<StudioPreferences>) =>
    setSettings((value) => ({ ...value, ...change }));

  async function loadImage(file: File) {
    setUploading(true);
    setError("");
    try {
      const { image } = await compressImageForStash(file).then((result) => {
        if (!result.ok) throw new Error("unsupported image");
        return result;
      });
      patch({ image: image.dataUrl });
    } catch {
      setError("Choose a smaller PNG, JPEG, or WebP image.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <SettingsSection title="Animated Backgrounds" id="appearance-backgrounds">
      <div className="grid gap-3 p-3 sm:p-4">
        <div
          data-studio-background-stage
          data-studio-background-kind={current ?? "off"}
          className="relative isolate flex min-h-44 items-end overflow-hidden rounded-lg border border-border p-3"
        >
          {current ? (
            <AmbientBackground
              id={current}
              image={image}
              options={settings}
              mode="preview"
              animated={hover === null}
            />
          ) : null}
          <div className="relative rounded-md border border-border bg-popover/90 px-2.5 py-1.5">
            <p className="text-xs font-semibold">
              {current ? BACKGROUNDS[current].name : "Backgrounds off"}
            </p>
            <p className="text-2xs text-muted-foreground">
              {settings.backgroundScope === "welcome" ? "Welcome only" : "Every workspace"}
            </p>
          </div>
        </div>
        <div
          className="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
          role="group"
          aria-label="Background styles"
        >
          {BACKGROUND_CHOICES.map((choice) => {
            const effect = resolveBackground(choice, theme);
            return (
              <BackgroundCard
                key={choice}
                choice={choice}
                current={settings.background === choice}
                onChoose={() => {
                  patch({ background: choice });
                  setHover(null);
                }}
                onHover={(over) =>
                  setHover((value) => (over ? choice : value === choice ? null : value))
                }
              >
                {hover === choice && effect ? (
                  <AmbientBackground id={effect} image={null} options={settings} mode="preview" />
                ) : null}
              </BackgroundCard>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup
            variant="segmented"
            size="sm"
            aria-label="Background scope"
            value={[settings.backgroundScope]}
            onValueChange={(values) => {
              const scope = values[0];
              if (scope === "welcome" || scope === "global") patch({ backgroundScope: scope });
            }}
          >
            <Toggle value="welcome">Welcome only</Toggle>
            <Toggle value="global">Global</Toggle>
          </ToggleGroup>
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() =>
              patch({
                ...STUDIO_PROFILES[settings.profile],
                color: null,
                pointer: false,
                image: null,
                useThemeImage: true,
              })
            }
          >
            Reset background tuning
          </Button>
        </div>
        <div className="grid gap-x-6 gap-y-3 rounded-lg border border-border p-3 sm:grid-cols-2">
          {BACKGROUND_CONTROLS.map(({ key, label }) => {
            const ratio = settings[key] / 100;
            const slider = {
              "--settings-slider-progress": `${settings[key]}%`,
              "--settings-slider-fill-offset": `${0.5 - ratio}rem`,
            } as CSSProperties;
            return (
              <div key={key} className="grid gap-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label htmlFor={`${uid}-${key}`}>{label}</label>
                  <output
                    htmlFor={`${uid}-${key}`}
                    className="font-mono text-2xs text-muted-foreground tabular-nums"
                  >
                    {settings[key]}%
                  </output>
                </div>
                <input
                  id={`${uid}-${key}`}
                  className="settings-slider w-full"
                  style={slider}
                  type="range"
                  min={0}
                  max={100}
                  value={settings[key]}
                  onChange={(event) => patch({ [key]: event.currentTarget.valueAsNumber })}
                />
              </div>
            );
          })}
          <label className="flex items-center justify-between gap-2 text-xs">
            React to pointer{" "}
            <Switch checked={settings.pointer} onCheckedChange={(pointer) => patch({ pointer })} />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
            <label className="flex items-center gap-2">
              Effect color{" "}
              <input
                type="color"
                className="size-7 rounded border border-border bg-background"
                value={settings.color ?? (current ? BACKGROUNDS[current].color : "#839bbf")}
                onChange={(event) => patch({ color: event.currentTarget.value })}
              />
            </label>
            {settings.color ? (
              <Button variant="ghost-muted" size="xs" onClick={() => patch({ color: null })}>
                Automatic color
              </Button>
            ) : null}
          </div>
          <label className="flex items-center justify-between gap-2 text-xs">
            Use theme image{" "}
            <Switch
              checked={settings.useThemeImage}
              onCheckedChange={(useThemeImage) => patch({ useThemeImage })}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <input
              ref={fileInput}
              hidden
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void loadImage(file);
              }}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
            >
              <ImageIcon /> {settings.image ? "Replace image" : "Choose image"}
            </Button>
            {settings.image ? (
              <Button size="xs" variant="ghost-muted" onClick={() => patch({ image: null })}>
                Remove image
              </Button>
            ) : null}
            {error ? (
              <p role="alert" className="text-xs text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}

const VISUAL_PROFILES = [
  { key: "professional", label: "Professional", desc: "Short transitions and a quiet background." },
  { key: "balanced", label: "Balanced", desc: "More visible motion and soft reflections." },
  { key: "immersive", label: "Immersive", desc: "A brighter backdrop and deeper transitions." },
] as const;

export function StudioExperienceSettings() {
  const [settings, setSettings] = useStudioPreferences();
  const theme = useStudioThemeId();
  const patch = (change: Partial<StudioPreferences>) =>
    setSettings((value) => ({ ...value, ...change }));
  return (
    <>
      <SettingsSection title="Welcome Experience" id="appearance-welcome">
        <SettingsRow
          title="Themed welcome"
          description="Show themed artwork and useful shortcuts in new conversations."
          control={
            <Switch
              aria-label="Themed welcome"
              checked={settings.welcome}
              onCheckedChange={(welcome) => patch({ welcome })}
            />
          }
        />
        <SettingsRow
          title="Preview your welcome"
          control={
            <Button size="sm" variant="outline" render={<Link to="/" />}>
              Open new conversation
            </Button>
          }
        />
      </SettingsSection>
      <SettingsSection title="Microinteractions" id="appearance-microinteractions">
        <SettingsRow
          title="Interface motion"
          description="Animate controls, composer transitions, notifications, and live work events."
          control={
            <Switch
              aria-label="Interface motion"
              checked={settings.microinteractions}
              onCheckedChange={(microinteractions) => patch({ microinteractions })}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Visual Effects" id="appearance-visual-effects">
        <div className="grid gap-2 p-3 sm:grid-cols-3 sm:p-4">
          {VISUAL_PROFILES.map(({ key, label, desc }) => (
            <button
              type="button"
              key={key}
              aria-pressed={settings.profile === key}
              onClick={() => patch({ ...STUDIO_PROFILES[key], profile: key })}
              className={cn(
                "rounded-lg border p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-colors",
                settings.profile === key
                  ? "border-ring/60 bg-accent/30"
                  : "border-border hover:bg-accent/20",
              )}
            >
              <span className="block text-xs font-semibold">{label}</span>
              <span className="mt-1 block text-2xs text-muted-foreground">{desc}</span>
            </button>
          ))}
        </div>
        <SettingsRow
          title="Surface lighting"
          description="Show highlights around interactive controls and themed surfaces."
          control={
            <Switch
              aria-label="Surface lighting"
              checked={settings.lighting}
              onCheckedChange={(lighting) => patch({ lighting })}
            />
          }
        />
        {theme === "nexus" ? (
          <SettingsRow
            title="Nexus accent"
            control={
              <div className="flex items-center gap-2">
                <input
                  aria-label="Nexus accent"
                  type="color"
                  className="size-7 rounded border border-border bg-background"
                  value={settings.nexusAccent ?? "#38bdf8"}
                  onChange={(event) => patch({ nexusAccent: event.currentTarget.value })}
                />
                {settings.nexusAccent ? (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    onClick={() => patch({ nexusAccent: null })}
                  >
                    Reset
                  </Button>
                ) : null}
              </div>
            }
          />
        ) : null}
      </SettingsSection>
      <SettingsSection
        title="Performance"
        id="appearance-performance"
        icon={<MonitorIcon className="size-4" />}
      >
        <SettingsRow
          title="Pause while working"
          description="Pause the background while the open conversation has an active run."
          control={
            <Switch
              aria-label="Pause while working"
              checked={settings.pauseWhileWorking}
              onCheckedChange={(pauseWhileWorking) => patch({ pauseWhileWorking })}
            />
          }
        />
        <SettingsRow
          title="Background frame limit"
          description="Backgrounds also pause when UPCode is hidden or loses focus."
          control={
            <ToggleGroup
              variant="segmented"
              size="sm"
              aria-label="Background frame limit"
              value={[String(settings.frameRate)]}
              onValueChange={(values) => {
                const rate = Number(values[0]);
                if (rate === 15 || rate === 24 || rate === 30) patch({ frameRate: rate });
              }}
            >
              <Toggle value="15">15 FPS</Toggle>
              <Toggle value="24">24 FPS</Toggle>
              <Toggle value="30">30 FPS</Toggle>
            </ToggleGroup>
          }
        />
        <SettingsRow
          title="System motion"
          description="Animated backgrounds, cursor effects, and interface motion respect the operating system’s reduced motion preference."
        />
        <SettingsRow
          title="Appearance Studio defaults"
          control={
            <Button
              size="xs"
              variant="ghost-muted"
              onClick={() => setSettings(DEFAULT_STUDIO_PREFERENCES)}
            >
              Reset Studio
            </Button>
          }
        />
      </SettingsSection>
    </>
  );
}
