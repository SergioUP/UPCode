import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "../lib/utils";
import { type CursorStyleId, type CursorTuning } from "./styles";
import { attachCursorSurface } from "./surface";

export function CursorPreview({
  active,
  autoplay,
  children,
  onEnter,
  onLeave,
  large = false,
  styleId,
  tuning,
  slot,
}: {
  readonly active: boolean;
  readonly autoplay: boolean;
  readonly children: ReactNode;
  readonly onEnter: () => void;
  readonly onLeave: () => void;
  readonly large?: boolean;
  readonly styleId: CursorStyleId;
  readonly tuning: CursorTuning;
  readonly slot: string;
}) {
  const region = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active || !canvas.current || !region.current) return;
    return attachCursorSurface(canvas.current, {
      id: styleId,
      tuning,
      preview: region.current,
      autoplay,
    });
  }, [active, autoplay, styleId, tuning]);

  return (
    <div
      ref={region}
      data-cursor-preview={slot}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onEnter();
      }}
      onPointerLeave={onLeave}
      className={cn(
        "relative isolate grid place-items-center overflow-hidden bg-background/70",
        large ? "min-h-36 rounded-lg border border-border" : "min-h-16 border-b border-border/70",
      )}
    >
      {children}
      {active ? (
        <canvas
          aria-hidden="true"
          ref={canvas}
          width={1}
          height={1}
          className="pointer-events-none absolute inset-0 z-10 size-full text-(--app-theme-accent) motion-reduce:hidden"
        />
      ) : null}
    </div>
  );
}
