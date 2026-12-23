import { describe, expect, it } from "vite-plus/test";
import { finishes, studioIds, studioVariables } from "./studio";
import { getMobileThemeRuntimeVariables } from "./mobileThemeVariables";
import { resolveMobileThemeIds } from "./mobileTheme";

function luminance(hex: string) {
  const rgb = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
}
function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
describe.each(studioIds)("%s on Android", (id) => {
  const finish = finishes[id];
  it("restores a dark choice without replacing the light preference", () => {
    const ids = resolveMobileThemeIds({ darkThemeId: id, lightThemeId: "grove" });
    expect(ids).toEqual({ dark: id, light: "grove" });
    expect(getMobileThemeRuntimeVariables(ids.dark, "dark", "android")).toEqual(
      studioVariables(finish),
    );
  });
  it("keeps labels, links, focus and control outlines readable on all surfaces", () => {
    for (const bg of [finish.deep, finish.canvas, finish.surface, finish.raised, finish.selected]) {
      for (const text of [finish.text, finish.secondary, finish.meta, finish.accent]) {
        expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(finish.edge, bg)).toBeGreaterThanOrEqual(3);
      expect(contrast(finish.detail, bg)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(finish.ink, finish.fill)).toBeGreaterThanOrEqual(4.5);
  });
});
