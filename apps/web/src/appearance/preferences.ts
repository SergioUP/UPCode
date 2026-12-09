import * as Schema from "effect/Schema";

import { useLocalStorage } from "../hooks/useLocalStorage";

const Percentage = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));
const BackgroundId = Schema.Literals(["leaves", "rain", "embers", "mist", "constellations", "ink"]);
export type BackgroundId = typeof BackgroundId.Type;
export const BACKGROUND_IDS = BackgroundId.literals;

export const BACKGROUNDS: Readonly<
  Record<BackgroundId, { name: string; description: string; color: string }>
> = {
  leaves: {
    name: "Falling Leaves",
    description: "Maple leaves drifting at different depths.",
    color: "#bc6a48",
  },
  rain: {
    name: "Rainy Night",
    description: "Fine rain against a dark city skyline.",
    color: "#839bbf",
  },
  embers: {
    name: "Embers",
    description: "Small points of warm light rising and fading.",
    color: "#f69a59",
  },
  mist: {
    name: "Silent Mist",
    description: "Slow layers of fog across the background.",
    color: "#a5abba",
  },
  constellations: {
    name: "Constellations",
    description: "Points that connect as they drift closer.",
    color: "#75b9df",
  },
  ink: {
    name: "Liquid Ink",
    description: "Soft, overlapping waves of flowing ink.",
    color: "#857daf",
  },
};

const Theme = {
  "obsidian-glass": { background: "mist", image: null },
  nexus: { background: "constellations", image: null },
  cyberpunk: { background: "rain", image: "/themes/cyberpunk/city.webp" },
  shinobi: { background: "leaves", image: "/themes/shinobi/wallpaper.webp" },
} as const satisfies Record<string, { background: BackgroundId; image: string | null }>;

export function studioExperienceFor(theme: string) {
  return Object.hasOwn(Theme, theme) ? Theme[theme as keyof typeof Theme] : undefined;
}

const StudioProfile = Schema.Literals(["professional", "balanced", "immersive"]);
type StudioProfile = typeof StudioProfile.Type;
const BackgroundChoice = Schema.Union([BackgroundId, Schema.Literals(["off", "recommended"])]);
export type BackgroundChoice = typeof BackgroundChoice.Type;
const HexColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/iu));
const Image = Schema.NullOr(
  Schema.String.check(Schema.isPattern(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/u)),
);

export const StudioPreferencesSchema = Schema.Struct({
  profile: StudioProfile,
  background: BackgroundChoice,
  backgroundScope: Schema.Literals(["welcome", "global"]),
  intensity: Percentage,
  opacity: Percentage,
  speed: Percentage,
  density: Percentage,
  blur: Percentage,
  color: Schema.NullOr(HexColor),
  pointer: Schema.Boolean,
  image: Image,
  useThemeImage: Schema.Boolean,
  welcome: Schema.Boolean,
  microinteractions: Schema.Boolean,
  lighting: Schema.Boolean,
  nexusAccent: Schema.NullOr(HexColor),
  pauseWhileWorking: Schema.Boolean,
  frameRate: Schema.Literals([15, 24, 30]),
});

export type StudioPreferences = typeof StudioPreferencesSchema.Type;
export const STUDIO_PROFILES: Readonly<
  Record<
    StudioProfile,
    Pick<StudioPreferences, "intensity" | "opacity" | "speed" | "density" | "blur" | "frameRate">
  >
> = {
  professional: { intensity: 30, opacity: 48, speed: 28, density: 28, blur: 10, frameRate: 24 },
  balanced: { intensity: 52, opacity: 66, speed: 43, density: 51, blur: 8, frameRate: 24 },
  immersive: { intensity: 76, opacity: 80, speed: 57, density: 74, blur: 5, frameRate: 30 },
};

export const DEFAULT_STUDIO_PREFERENCES: StudioPreferences = {
  ...STUDIO_PROFILES.professional,
  profile: "professional",
  background: "recommended",
  backgroundScope: "welcome",
  color: null,
  pointer: false,
  image: null,
  useThemeImage: true,
  welcome: true,
  microinteractions: true,
  lighting: true,
  nexusAccent: null,
  pauseWhileWorking: true,
};

export function useStudioPreferences() {
  return useLocalStorage(
    "upcode:appearance-studio:v1",
    DEFAULT_STUDIO_PREFERENCES,
    StudioPreferencesSchema,
  );
}

export function resolveBackground(choice: BackgroundChoice, theme: string): BackgroundId | null {
  if (choice === "off") return null;
  return choice === "recommended" ? (studioExperienceFor(theme)?.background ?? null) : choice;
}

export function resolveBackgroundImage(
  settings: StudioPreferences,
  theme: string,
  background: BackgroundId | null,
) {
  if (settings.image) return settings.image;
  if (!settings.useThemeImage) return null;
  if (background === "rain") return Theme.cyberpunk.image;
  return studioExperienceFor(theme)?.image ?? null;
}
