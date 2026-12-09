import { createCursorRenderer, type CursorBox, type CursorPoint } from "./renderer";
import { observeResize } from "../lib/observeResize";
import { type CursorStyleId, type CursorTuning } from "./styles";

const INTERACTIVE = [
  "button:not(:disabled)",
  "a[href]",
  "summary",
  '[role="button"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="option"]',
  "[data-cursor-target]",
].join(",");
const NATIVE_ZONE = [
  "input",
  "textarea",
  "select",
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="separator"]',
  '[role="slider"]',
  "[draggable=true]",
  "iframe",
  "pre",
  "code",
  ".monaco-editor",
  ".cm-editor",
  ".ProseMirror",
  "diffs-container",
  "[data-thread-terminal-drawer]",
  '[data-slot="scroll-area-scrollbar"]',
  "[data-cursor-native]",
].join(",");

export function cursorTargetIsNative(target: Element, cursor: string) {
  return (
    Boolean(target.closest(NATIVE_ZONE)) ||
    (cursor !== "" && cursor !== "auto" && cursor !== "default" && cursor !== "pointer")
  );
}

export function supportsCursorAnimation() {
  return (
    typeof window !== "undefined" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type SurfaceOptions = {
  readonly id: CursorStyleId;
  readonly tuning: CursorTuning;
  readonly preview?: HTMLElement;
  readonly autoplay?: boolean;
};
type PointerSample = CursorPoint & { readonly element: Element; readonly buttons: number };

/** Deliver at most one position sample per frame, even on high-rate mice. */
export function attachCursorSurface(
  canvas: HTMLCanvasElement,
  { id, tuning, preview, autoplay }: SurfaceOptions,
) {
  const renderer = createCursorRenderer(canvas, id, tuning);
  if (!renderer) return;
  const abort = new AbortController();
  const listen = { capture: true, passive: true, signal: abort.signal } as const;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const fine = window.matchMedia("(any-pointer: fine)");
  const inputSurface = preview ?? window;
  let frame: number | null = null;
  let paintTimer: number | null = null;
  let lastPaintAt = -Infinity;
  let pending: PointerSample | undefined;
  let pendingClick: CursorPoint | undefined;
  let lastElement: Element | undefined;
  let lastNative = false;
  let nearTarget: Element | null = null;
  let checkedNearAt = -Infinity;
  let demoStartedAt: number | undefined;
  let demoClick = false;
  let origin: CursorPoint = { x: 0, y: 0 };
  let width = 0;
  let height = 0;
  let inBounds = false;
  let colorDirty = true;

  function canRun() {
    return (
      !motion.matches &&
      (preview !== undefined || fine.matches) &&
      document.visibilityState === "visible" &&
      document.hasFocus()
    );
  }

  function measure() {
    const box = preview?.getBoundingClientRect();
    origin = { x: box?.left ?? 0, y: box?.top ?? 0 };
    width = box?.width ?? window.innerWidth;
    height = box?.height ?? window.innerHeight;
    inBounds =
      width > 0 &&
      height > 0 &&
      (!box ||
        (box.bottom > 0 &&
          box.top < window.innerHeight &&
          box.right > 0 &&
          box.left < window.innerWidth));
    if (inBounds) renderer?.resize(width, height, window.devicePixelRatio || 1);
  }

  function stop() {
    if (frame !== null) window.cancelAnimationFrame(frame);
    if (paintTimer !== null) window.clearTimeout(paintTimer);
    frame = null;
    paintTimer = null;
    lastPaintAt = -Infinity;
    pending = undefined;
    pendingClick = undefined;
    demoStartedAt = undefined;
    lastElement = undefined;
    nearTarget = null;
    checkedNearAt = -Infinity;
    renderer?.reset();
  }

  function relativeBox(rect: DOMRect): CursorBox {
    return { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height };
  }

  function targetBox(element: Element, point: CursorPoint, time: number) {
    if (id !== "target" && id !== "magnetic") return undefined;
    const current = element.closest(INTERACTIVE);
    let target = current;
    if (!current && id === "magnetic") {
      if (time - checkedNearAt >= 48) {
        checkedNearAt = time;
        nearTarget = null;
        for (const [x, y] of [
          [-18, 0],
          [18, 0],
          [0, -18],
          [0, 18],
        ] as const) {
          const candidate = document
            .elementFromPoint(point.x + x, point.y + y)
            ?.closest(INTERACTIVE);
          if (
            candidate &&
            !candidate.closest(NATIVE_ZONE) &&
            (!preview || preview.contains(candidate))
          ) {
            nearTarget = candidate;
            break;
          }
        }
      }
      target = nearTarget;
    }
    if (!target || (preview && !preview.contains(target))) return undefined;
    const box = target.getBoundingClientRect();
    if (
      id === "magnetic" &&
      !current &&
      (point.x < box.left - 20 ||
        point.x > box.right + 20 ||
        point.y < box.top - 20 ||
        point.y > box.bottom + 20)
    )
      return undefined;
    return relativeBox(box);
  }

  function advance(time: number) {
    frame = null;
    lastPaintAt = time;
    if (!canRun() || !renderer) {
      stop();
      return;
    }
    if (colorDirty) {
      renderer.setColor(tuning.followAccent ? getComputedStyle(canvas).color : tuning.color);
      colorDirty = false;
    }

    const event = pending;
    const click = pendingClick;
    pending = undefined;
    pendingClick = undefined;
    if (event) {
      const { element } = event;
      if (
        (!preview && element.closest("[data-cursor-preview]")) ||
        document.getSelection()?.isCollapsed === false
      ) {
        stop();
        return;
      }
      if (element !== lastElement) {
        lastElement = element;
        lastNative = cursorTargetIsNative(element, getComputedStyle(element).cursor);
      }
      if (lastNative) {
        stop();
        return;
      }
      const relative = { x: event.x - origin.x, y: event.y - origin.y };
      if (id !== "pulse" && event.buttons === 0)
        renderer.move(relative, time, targetBox(element, event, time));
    }
    if (click) renderer.click({ x: click.x - origin.x, y: click.y - origin.y }, time);

    if (demoStartedAt !== undefined) {
      const progress = (time - demoStartedAt) / 1050;
      if (progress < 1) {
        const x = width * (0.17 + progress * 0.62);
        const y = height * (0.55 + Math.sin(progress * Math.PI * 2.15) * 0.19);
        const point = { x, y };
        const demoTarget =
          progress > 0.56
            ? { x: width * 0.58, y: height * 0.35, width: width * 0.27, height: height * 0.35 }
            : undefined;
        renderer.move(point, time, demoTarget);
        if (progress > 0.62 && !demoClick) {
          demoClick = true;
          renderer.click(point, time);
        }
        renderer.render(time, point);
        schedule();
        return;
      }
      demoStartedAt = undefined;
    }
    if (renderer.render(time)) schedule();
  }

  function schedule() {
    if (frame !== null || paintTimer !== null) return;
    // High-refresh displays should not turn a short-lived cursor accent into a
    // full-rate canvas animation. Pointer samples are still coalesced per paint.
    const remaining = 1000 / 60 - (performance.now() - lastPaintAt);
    if (remaining <= 1) {
      frame = window.requestAnimationFrame(advance);
    } else {
      paintTimer = window.setTimeout(() => {
        paintTimer = null;
        frame = window.requestAnimationFrame(advance);
      }, remaining - 1);
    }
  }

  function queue(event: PointerEvent, click: boolean) {
    if (
      event.pointerType !== "mouse" ||
      !event.isPrimary ||
      motion.matches ||
      (!preview && !fine.matches)
    ) {
      stop();
      return;
    }
    const element = event.composedPath()[0];
    if (!(element instanceof Element)) {
      stop();
      return;
    }
    if (!click && event.buttons !== 0) {
      stop();
      return;
    }
    if (demoStartedAt !== undefined) stop();
    if (!inBounds) measure();
    if (!inBounds) return;
    pending = { element, x: event.clientX, y: event.clientY, buttons: event.buttons };
    if (click) pendingClick = pending;
    schedule();
  }

  const move = (event: Event) => queue(event as PointerEvent, false);
  const click = (event: Event) => {
    const pointer = event as PointerEvent;
    if (pointer.button === 0 && tuning.click) queue(pointer, true);
  };
  const clearAndMeasure = () => {
    stop();
    measure();
  };
  const clearIfLeaving = (event: PointerEvent) => {
    if (!event.relatedTarget) stop();
  };

  inputSurface.addEventListener("pointermove", move, listen);
  inputSurface.addEventListener("pointerdown", click, listen);
  inputSurface.addEventListener("pointercancel", stop, listen);
  if (preview) preview.addEventListener("pointerleave", stop, { signal: abort.signal });
  else document.addEventListener("pointerout", clearIfLeaving, listen);
  window.addEventListener("blur", stop, listen);
  window.addEventListener("pagehide", stop, listen);
  window.addEventListener("dragstart", stop, listen);
  window.addEventListener("resize", clearAndMeasure, listen);
  window.addEventListener("scroll", preview ? clearAndMeasure : stop, listen);
  document.addEventListener("visibilitychange", stop, listen);
  document.addEventListener(
    "selectionchange",
    () => {
      if (document.getSelection()?.isCollapsed === false) stop();
    },
    listen,
  );
  motion.addEventListener("change", stop, listen);
  fine.addEventListener("change", stop, listen);

  const theme = new MutationObserver(() => {
    colorDirty = true;
  });
  if (tuning.followAccent)
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme-id"],
    });
  const stopMeasuring = preview
    ? observeResize(preview, () => {
        const box = preview.getBoundingClientRect();
        if (box.width !== width || box.height !== height) clearAndMeasure();
      })
    : null;
  if (preview) measure();
  if (preview && autoplay && inBounds && canRun()) {
    demoStartedAt = performance.now();
    demoClick = false;
    schedule();
  }

  return () => {
    abort.abort();
    stopMeasuring?.();
    theme.disconnect();
    stop();
  };
}
