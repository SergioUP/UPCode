import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";
import { backgroundParticleCount } from "./backgroundRenderer";
import {
  BACKGROUND_IDS,
  DEFAULT_STUDIO_PREFERENCES,
  resolveBackground,
  StudioPreferencesSchema,
} from "./preferences";

describe("Appearance Studio settings", () => {
  it("resolves theme backgrounds only when requested and keeps explicit selections across theme changes", () => {
    expect(resolveBackground("off", "nexus")).toBeNull();
    expect(resolveBackground("recommended", "nexus")).toBe("constellations");
    expect(resolveBackground("recommended", "cyberpunk")).toBe("rain");
    expect(resolveBackground("recommended", "obsidian-glass")).toBe("mist");
    expect(resolveBackground("recommended", "shinobi")).toBe("leaves");
    expect(resolveBackground("recommended", "user-imported-palette")).toBeNull();
    expect(resolveBackground("ink", "nexus")).toBe("ink");
  });

  it("round-trips an explicit background, color, and performance cap", () => {
    const schema = Schema.fromJsonString(StudioPreferencesSchema);
    const input = {
      ...DEFAULT_STUDIO_PREFERENCES,
      background: "ink",
      backgroundScope: "global",
      color: "#443388",
      frameRate: 15,
    } as const;
    expect(Schema.decodeSync(schema)(Schema.encodeSync(schema)(input))).toEqual(input);
  });

  it("bounds background particle counts independently of display size", () => {
    for (const id of BACKGROUND_IDS) {
      expect(backgroundParticleCount(id, 0)).toBe(0);
      expect(backgroundParticleCount(id, 28)).toBeLessThan(backgroundParticleCount(id, 100));
      expect(backgroundParticleCount(id, 100)).toBeLessThanOrEqual(95);
    }
  });
});
