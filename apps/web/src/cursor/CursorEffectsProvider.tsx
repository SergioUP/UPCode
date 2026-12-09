import { useEffect, useRef } from "react";

import { useCursorPreferences } from "./preferences";
import { cursorTuningFor } from "./styles";
import { attachCursorSurface } from "./surface";

export function CursorEffectsProvider() {
  const [preferences] = useCursorPreferences();
  const { style } = preferences;
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (style === "system" || !canvas.current) return;
    const tuning = cursorTuningFor(preferences, style);
    if (tuning.intensity === 0 || (style === "pulse" && !tuning.click)) return;
    return attachCursorSurface(canvas.current, { id: style, tuning });
  }, [preferences, style]);

  if (style === "system") return null;
  return (
    <canvas
      aria-hidden="true"
      ref={canvas}
      width={1}
      height={1}
      className="pointer-events-none fixed inset-0 z-[160] size-full text-(--app-theme-accent) motion-reduce:hidden"
    />
  );
}
