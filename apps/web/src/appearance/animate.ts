import { animate } from "motion/mini";

export function animateVisual(
  element: HTMLElement | null,
  keyframes: { readonly transform: string[]; readonly opacity?: number[] },
  duration: number,
): { cancel: () => void } | undefined {
  if (
    !element?.animate ||
    document.documentElement.dataset.studioMotion !== "on" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  return animate(element, keyframes, { duration, ease: [0.16, 1, 0.3, 1] });
}
