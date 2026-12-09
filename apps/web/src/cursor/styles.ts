import * as Schema from "effect/Schema";

const StyleId = Schema.Literals([
  "system",
  "minimal",
  "pulse",
  "neon",
  "shinobi",
  "target",
  "ghost",
  "magnetic",
  "cyber",
  "ink",
  "energy",
  "pixel",
]);
export type CursorStyleId = typeof StyleId.Type;

const Profile = Schema.Literals(["professional", "balanced", "immersive"]);
export type CursorProfile = typeof Profile.Type;

const Percentage = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));
const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/iu));

const Tuning = Schema.Struct({
  profile: Profile,
  intensity: Percentage,
  size: Percentage,
  trail: Percentage,
  duration: Percentage,
  speed: Percentage,
  glow: Percentage,
  click: Schema.Boolean,
  followAccent: Schema.Boolean,
  color: HexColor,
});

export type CursorTuning = typeof Tuning.Type;
export type CursorSlider = "intensity" | "size" | "trail" | "duration" | "speed" | "glow";
type Trail = "line" | "blade" | "mist" | "ink" | "energy" | "pixels";
type Marker = "ring" | "target" | "magnet" | "crosshair";

interface CursorStyle {
  readonly name: string;
  readonly description: string;
  readonly color: string;
  readonly followAccent?: boolean;
  readonly trail?: Trail;
  readonly marker?: Marker;
  readonly sparks?: boolean;
  readonly clickOnly?: boolean;
}

export const CURSOR_STYLES: Readonly<Record<CursorStyleId, CursorStyle>> = {
  system: {
    name: "System Default",
    description: "Your operating system cursor.",
    color: "#87919f",
  },
  minimal: {
    name: "Minimal",
    description: "A soft ring that follows the pointer.",
    color: "#72a5ba",
    marker: "ring",
  },
  pulse: {
    name: "Pulse",
    description: "A quiet ripple with each click.",
    color: "#a4a1ed",
    clickOnly: true,
  },
  neon: {
    name: "Neon Trail",
    description: "A narrow ribbon of fading light.",
    color: "#58b4ff",
    trail: "line",
  },
  shinobi: {
    name: "Shinobi",
    description: "A tapered vermilion slash with embers.",
    color: "#c84d46",
    followAccent: false,
    trail: "blade",
    sparks: true,
  },
  target: {
    name: "Target",
    description: "Corner brackets that frame controls.",
    color: "#83b1e6",
    marker: "target",
  },
  ghost: {
    name: "Ghost",
    description: "Soft wisps that curl away from the pointer.",
    color: "#9baabb",
    trail: "mist",
  },
  magnetic: {
    name: "Magnetic",
    description: "A halo pulled toward nearby controls.",
    color: "#b3a0eb",
    marker: "magnet",
  },
  cyber: {
    name: "Cyber",
    description: "A precise crosshair with a responsive reticle.",
    color: "#59c5bb",
    marker: "crosshair",
  },
  ink: {
    name: "Ink Flow",
    description: "A fluid brushstroke with little drops of ink.",
    color: "#8e83bf",
    trail: "ink",
    sparks: true,
  },
  energy: {
    name: "Energy",
    description: "An electric ribbon with scattering sparks.",
    color: "#6aaaf1",
    trail: "energy",
    sparks: true,
  },
  pixel: {
    name: "Pixel Trail",
    description: "A short trail that dissolves into pixels.",
    color: "#d2a45e",
    trail: "pixels",
    sparks: true,
  },
};

export const CURSOR_STYLE_IDS = StyleId.literals;

export const CURSOR_PROFILES: Readonly<Record<CursorProfile, Pick<CursorTuning, CursorSlider>>> = {
  professional: { intensity: 30, size: 31, trail: 27, duration: 28, speed: 59, glow: 16 },
  balanced: { intensity: 59, size: 52, trail: 55, duration: 55, speed: 49, glow: 48 },
  immersive: { intensity: 93, size: 76, trail: 87, duration: 76, speed: 47, glow: 78 },
};

export const CursorPreferencesSchema = Schema.Struct({
  style: StyleId,
  tuning: Schema.Record(Schema.String, Tuning),
});

export type CursorPreferences = typeof CursorPreferencesSchema.Type;
export const DEFAULT_CURSOR_PREFERENCES: CursorPreferences = { style: "system", tuning: {} };

export function defaultCursorTuning(id: CursorStyleId): CursorTuning {
  const style = CURSOR_STYLES[id];
  return {
    ...CURSOR_PROFILES.professional,
    profile: "professional",
    color: style.color,
    followAccent: style.followAccent ?? true,
    click: true,
  };
}

export function cursorTuningFor(preferences: CursorPreferences, style: CursorStyleId) {
  return preferences.tuning[style] ?? defaultCursorTuning(style);
}

export function supportsCursorSlider(styleId: CursorStyleId, key: CursorSlider, click: boolean) {
  const style = CURSOR_STYLES[styleId];
  return (
    styleId !== "system" &&
    (key === "trail"
      ? style.trail !== undefined
      : key === "duration"
        ? style.trail !== undefined || click
        : true)
  );
}
