import { useTheme } from "../hooks/useTheme";
import { resolveThemeHalf } from "../themePalette";

export function useStudioThemeId() {
  const { theme, themeHalves, resolvedTheme } = useTheme();
  return resolveThemeHalf(theme, themeHalves, resolvedTheme);
}
