import { useLocation, useParams } from "@tanstack/react-router";
import { EnvironmentId, ThreadId } from "@upcode/contracts";
import { useEffect, useRef, type CSSProperties } from "react";

import { type CursorPoint } from "../cursor/renderer";
import { cn } from "../lib/utils";
import { observeResize } from "../lib/observeResize";
import { useThreadShell } from "../state/entities";
import {
  resolveBackground,
  resolveBackgroundImage,
  type BackgroundId,
  type StudioPreferences,
  useStudioPreferences,
} from "./preferences";
import { useStudioThemeId } from "./useStudioThemeId";

export function AmbientBackground({
  id,
  options,
  image,
  mode,
  animated = true,
}: {
  readonly id: BackgroundId;
  readonly options: StudioPreferences;
  readonly image: string | null;
  readonly mode: "global" | "welcome" | "preview";
  readonly animated?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const theme = useStudioThemeId();
  const { intensity, opacity, density, blur, pointer, frameRate } = options;

  useEffect(() => {
    const node = canvas.current;
    const region = wrapper.current;
    if (!node || !region || !animated || opacity === 0 || intensity === 0 || density === 0) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
    const controller = new AbortController();
    const listeners = { signal: controller.signal, passive: true } as const;
    let active = false;
    let intersecting = false;
    let timer: number | undefined;
    let frame: number | undefined;
    let last = 0;
    let point: CursorPoint | undefined;
    let origin: DOMRect | undefined;
    let renderer: ReturnType<typeof import("./backgroundRenderer").paintBackground>;
    let loading = false;

    function resize() {
      origin = region!.getBoundingClientRect();
      renderer?.resize(origin.width, origin.height);
    }

    function tick(time: number) {
      frame = undefined;
      if (!active || !renderer) return;
      try {
        renderer.frame(Math.min(0.1, last === 0 ? 1 / frameRate : (time - last) / 1000), point);
      } catch {
        suspend();
        renderer = null;
        node!.width = node!.height = 1;
        return;
      }
      const renderMs = performance.now() - time;
      last = time;
      timer = window.setTimeout(
        () => {
          frame = requestAnimationFrame(tick);
        },
        Math.max(0, 1000 / frameRate - renderMs),
      );
    }

    function suspend() {
      active = false;
      last = 0;
      point = undefined;
      window.clearTimeout(timer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    }

    function sync() {
      if (
        !intersecting ||
        media.matches ||
        document.visibilityState !== "visible" ||
        !document.hasFocus()
      ) {
        suspend();
        return;
      }
      if (active) return;
      if (!renderer) {
        if (loading) return;
        loading = true;
        void import("./backgroundRenderer")
          .then(({ paintBackground }) => {
            if (controller.signal.aborted) return;
            renderer = paintBackground(node!, id, options);
            if (!renderer) return;
            resize();
            sync();
          })
          .catch(() => {
            /* Keep the static background if canvas initialization fails. */
          });
        return;
      }
      active = true;
      frame = requestAnimationFrame(tick);
    }

    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry?.isIntersecting ?? false;
      sync();
    });
    const stopMeasuring = observeResize(region, resize);
    observer.observe(region);
    media.addEventListener("change", sync, listeners);
    document.addEventListener("visibilitychange", sync, listeners);
    window.addEventListener("focus", sync, listeners);
    window.addEventListener("blur", suspend, listeners);
    window.addEventListener("pagehide", suspend, listeners);
    if (pointer && (id === "constellations" || id === "ink")) {
      const target = mode === "preview" ? (region.parentElement ?? region) : window;
      target.addEventListener(
        "pointermove",
        (event) => {
          if (
            !active ||
            !origin ||
            !(event instanceof PointerEvent) ||
            event.pointerType !== "mouse"
          )
            return;
          point = { x: event.clientX - origin.left, y: event.clientY - origin.top };
        },
        listeners,
      );
      target.addEventListener(
        "pointerleave",
        () => {
          point = undefined;
        },
        listeners,
      );
    }
    return () => {
      controller.abort();
      observer.disconnect();
      stopMeasuring();
      suspend();
      node.width = node.height = 1;
    };
  }, [animated, id, options, theme, mode, opacity, intensity, density, pointer, frameRate]);

  const visual = {
    "--ambient-opacity": opacity / 100,
    "--ambient-blur": `${blur * 0.045}px`,
    ...(image ? { "--ambient-image": `url("${image}")` } : {}),
  } as CSSProperties;
  return (
    <div
      aria-hidden="true"
      ref={wrapper}
      data-studio-ambient={mode}
      data-studio-background-kind={id}
      className={cn(
        "pointer-events-none inset-0 overflow-hidden",
        mode === "global" ? "fixed -z-10" : "absolute",
      )}
      style={visual}
    >
      {image ? <div data-studio-backdrop-image className="absolute inset-0" /> : null}
      {animated ? (
        <canvas
          ref={canvas}
          width={1}
          height={1}
          className="absolute inset-0 size-full text-(--app-theme-accent) motion-reduce:hidden"
        />
      ) : null}
    </div>
  );
}

export function StudioBackgroundSlot({ scope }: { readonly scope: "global" | "welcome" }) {
  const [options] = useStudioPreferences();
  const theme = useStudioThemeId();
  const settingsOpen = useLocation({
    select: ({ pathname }) => pathname === "/settings/appearance",
  });
  const { environmentId, threadId } = useParams({ strict: false });
  const shell = useThreadShell(
    scope === "global" && options.pauseWhileWorking && environmentId && threadId
      ? {
          environmentId: EnvironmentId.make(environmentId),
          threadId: ThreadId.make(threadId),
        }
      : null,
  );
  const working = shell?.latestRun != null && shell.latestRun.completedAt === null;
  const id = resolveBackground(options.background, theme);
  const visible = id !== null && scope === options.backgroundScope;

  useEffect(() => {
    if (scope !== "global" || !visible) return;
    document.documentElement.dataset.studioGlobalBackground = "true";
    return () => {
      delete document.documentElement.dataset.studioGlobalBackground;
    };
  }, [scope, visible]);

  if (!id || !visible) return null;
  // Shinobi already paints its configured wallpaper underneath the workspace.
  const image =
    theme === "shinobi" && id !== "rain"
      ? options.image
      : resolveBackgroundImage(options, theme, id);
  return (
    <AmbientBackground
      id={id}
      options={options}
      image={image}
      mode={scope}
      animated={!working && !settingsOpen}
    />
  );
}

export function StudioVisualSettingsSync() {
  const [options] = useStudioPreferences();
  const { profile, microinteractions, lighting, nexusAccent } = options;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.studioProfile = profile;
    root.dataset.studioMotion = microinteractions ? "on" : "off";
    root.dataset.studioLighting = lighting ? "on" : "off";
    if (nexusAccent) {
      root.dataset.nexusAccent = "custom";
      root.style.setProperty("--studio-nexus-accent", nexusAccent);
    }
    return () => {
      delete root.dataset.studioProfile;
      delete root.dataset.studioMotion;
      delete root.dataset.studioLighting;
      delete root.dataset.nexusAccent;
      root.style.removeProperty("--studio-nexus-accent");
    };
  }, [profile, microinteractions, lighting, nexusAccent]);

  useEffect(() => {
    if (!lighting) return;
    const root = document.documentElement;
    const motion = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
    const selectors = "[data-studio-interactive], [data-theme-library-card]";
    const abort = new AbortController();
    const passive = { passive: true, signal: abort.signal } as const;
    let active: Element | null = null;
    let box: DOMRect | undefined;
    let frame: number | undefined;
    let pointer: CursorPoint = { x: 0, y: 0 };

    function clear() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      if (active instanceof HTMLElement) active.removeAttribute("data-studio-highlight");
      active = null;
      box = undefined;
    }

    function update() {
      frame = undefined;
      if (!(active instanceof HTMLElement) || !box || motion.matches || document.hidden) {
        clear();
        return;
      }
      active.style.setProperty("--studio-highlight-x", `${pointer.x - box.left}px`);
      active.style.setProperty("--studio-highlight-y", `${pointer.y - box.top}px`);
      active.dataset.studioHighlight = "true";
    }

    root.addEventListener(
      "pointerover",
      (event) => {
        if (event.pointerType !== "mouse" || motion.matches) return;
        const target = event.target instanceof Element ? event.target.closest(selectors) : null;
        if (target === active) return;
        clear();
        active = target;
        box = target?.getBoundingClientRect();
      },
      passive,
    );
    root.addEventListener(
      "pointermove",
      (event) => {
        if (!active || event.pointerType !== "mouse") return;
        pointer = { x: event.clientX, y: event.clientY };
        if (frame === undefined) frame = requestAnimationFrame(update);
      },
      passive,
    );
    window.addEventListener("scroll", clear, { ...passive, capture: true });
    window.addEventListener("resize", clear, passive);
    window.addEventListener("blur", clear, passive);
    document.addEventListener("visibilitychange", clear, passive);
    motion.addEventListener("change", clear, passive);
    return () => {
      abort.abort();
      clear();
    };
  }, [lighting]);
  return null;
}
