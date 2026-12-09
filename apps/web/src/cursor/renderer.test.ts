// @vitest-environment jsdom

import { describe, expect, it, vi } from "vite-plus/test";
import { cursorPixelScale, createCursorRenderer, MAX_CURSOR_PARTICLES } from "./renderer";
import { CURSOR_PROFILES, defaultCursorTuning } from "./styles";
import { cursorTargetIsNative } from "./surface";

function makeCanvas() {
  const context = {
    beginPath: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    clearRect: vi.fn(),
    setTransform: vi.fn(),
  };
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "getContext", { value: () => context });
  return { canvas, context };
}

describe("cursor effects", () => {
  it("keeps editors, text and drag targets on their native cursor", () => {
    const root = document.createElement("div");
    root.innerHTML =
      "<div contenteditable><span>edit</span></div><div data-thread-terminal-drawer><span>output</span></div><button>run</button>";
    const [editor, terminal] = root.querySelectorAll("span");
    const control = root.querySelector("button")!;
    expect(cursorTargetIsNative(editor!, "auto")).toBe(true);
    expect(cursorTargetIsNative(terminal!, "default")).toBe(true);
    expect(cursorTargetIsNative(control, "ew-resize")).toBe(true);
    expect(cursorTargetIsNative(control, "text")).toBe(true);
    expect(cursorTargetIsNative(control, "pointer")).toBe(false);
  });

  it("caps backing buffers and stops painting after the last particle fades", () => {
    const w = 3_840;
    const h = 2_160;
    expect(w * h * cursorPixelScale(w, h, 2) ** 2).toBeLessThanOrEqual(2_400_001);
    const { canvas, context } = makeCanvas();
    const renderer = createCursorRenderer(canvas, "energy", {
      ...defaultCursorTuning("energy"),
      ...CURSOR_PROFILES.immersive,
    })!;
    renderer.resize(1280, 800, 1);
    for (let index = 0; index < 70; index += 1) {
      renderer.move({ x: (index % 10) * 12, y: 30 }, index * 7);
      renderer.click({ x: 90, y: 50 }, index * 7);
    }
    expect(renderer.render(491)).toBe(true);
    expect(context.fill.mock.calls.length).toBeGreaterThan(0);
    expect(context.fill.mock.calls.length).toBeLessThanOrEqual(MAX_CURSOR_PARTICLES);
    expect(renderer.render(10_000)).toBe(false);
    const cleared = context.clearRect.mock.calls.length;
    expect(renderer.render(11_000)).toBe(false);
    expect(context.clearRect).toHaveBeenCalledTimes(cleared);
  });
});
