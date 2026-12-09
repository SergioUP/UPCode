import * as Schema from "effect/Schema";
import { useLayoutEffect } from "react";

import { useLocalStorage } from "./hooks/useLocalStorage";

const percentage = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));
const Appearance = Schema.Struct({
  wallpaper: Schema.Boolean,
  opacity: percentage,
  darkness: percentage,
  blur: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 16 })),
  accent: percentage,
  ambientMotion: Schema.Boolean,
  themeTypography: Schema.Boolean,
  focus: Schema.Boolean,
});

export const DEFAULT_SHINOBI_APPEARANCE: typeof Appearance.Type = {
  wallpaper: true,
  opacity: 76,
  darkness: 24,
  blur: 0,
  accent: 100,
  ambientMotion: false,
  themeTypography: true,
  focus: false,
};

const WallpaperImage = Schema.NullOr(
  Schema.String.check(Schema.isPattern(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/u)),
);

export function useShinobiAppearance() {
  return useLocalStorage("upcode:shinobi-appearance:v1", DEFAULT_SHINOBI_APPEARANCE, Appearance);
}

export function useShinobiWallpaper() {
  return useLocalStorage("upcode:shinobi-wallpaper:v1", null, WallpaperImage);
}

export function ShinobiAppearanceSync() {
  const [preferences] = useShinobiAppearance();
  const [wallpaper] = useShinobiWallpaper();

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.shinobiWallpaper = preferences.wallpaper ? "on" : "off";
    root.dataset.shinobiMotion = preferences.ambientMotion ? "on" : "off";
    root.dataset.shinobiTypography = preferences.themeTypography ? "on" : "off";
    root.dataset.shinobiFocus = preferences.focus ? "on" : "off";
    const variables = {
      "--shinobi-wallpaper-opacity": `${preferences.opacity}%`,
      "--shinobi-wallpaper-darkness": `${preferences.darkness}%`,
      "--shinobi-wallpaper-filter": preferences.blur === 0 ? "none" : `blur(${preferences.blur}px)`,
      "--shinobi-accent-strength": `${preferences.accent}%`,
    };
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);

    return () => {
      delete root.dataset.shinobiWallpaper;
      delete root.dataset.shinobiMotion;
      delete root.dataset.shinobiTypography;
      delete root.dataset.shinobiFocus;
      for (const name of Object.keys(variables)) root.style.removeProperty(name);
    };
  }, [preferences]);

  useLayoutEffect(() => {
    if (wallpaper === null) return;
    const style = document.documentElement.style;
    const property = "--shinobi-wallpaper-image";
    style.setProperty(property, `url("${wallpaper}")`);
    return () => {
      style.removeProperty(property);
    };
  }, [wallpaper]);

  return null;
}
