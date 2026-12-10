import { useEffect, type RefObject } from "react";

const EDGE_SIZE = 64;
const MAX_SCROLL_SPEED = 1_000;

function edgeSpeed(pointer: number, start: number, end: number) {
  const zone = Math.min(EDGE_SIZE, (end - start) / 3);
  const fromStart = pointer - start;
  const fromEnd = end - pointer;
  const distance = Math.min(fromStart, fromEnd);
  if (zone <= 0 || distance >= zone) return 0;
  const proximity = Math.min(1, 1 - distance / zone);
  const speed = 120 + (MAX_SCROLL_SPEED - 120) * proximity ** 2;
  return fromStart < fromEnd ? -speed : speed;
}

function scrollStep(speed: number, elapsed: number) {
  return Math.sign(speed) * Math.max(1, Math.round((Math.abs(speed) * elapsed) / 1_000));
}

export function useIssueBoardDragScroll(
  boardRef: RefObject<HTMLDivElement | null>,
  dragging: boolean,
) {
  useEffect(() => {
    const board = boardRef.current;
    if (!dragging || !board) return;

    let frame: number | null = null;
    let previousFrame: number | null = null;
    let horizontalSpeed = 0;
    let verticalSpeed = 0;
    let list: HTMLElement | null = null;

    const cancelFrame = () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
      previousFrame = null;
    };

    const tick = (now: number) => {
      frame = null;
      const elapsed = previousFrame === null ? 16 : Math.min(now - previousFrame, 32);
      previousFrame = now;
      const left = board.scrollLeft;
      const top = list?.scrollTop;
      if (horizontalSpeed)
        board.scrollBy({ left: scrollStep(horizontalSpeed, elapsed), behavior: "instant" });
      if (list && verticalSpeed)
        list.scrollBy({ top: scrollStep(verticalSpeed, elapsed), behavior: "instant" });
      if (left !== board.scrollLeft || top !== list?.scrollTop) {
        frame = window.requestAnimationFrame(tick);
      } else {
        previousFrame = null;
      }
    };

    const onDragOver = (event: DragEvent) => {
      const { clientX, clientY } = event;
      const bounds = board.getBoundingClientRect();
      horizontalSpeed =
        clientY >= bounds.top && clientY <= bounds.bottom
          ? edgeSpeed(clientX, Math.max(0, bounds.left), Math.min(window.innerWidth, bounds.right))
          : 0;

      const column = event.target instanceof Element ? event.target.closest("section") : null;
      list =
        column && board.contains(column)
          ? column.querySelector<HTMLElement>("[data-issue-board-scroll-list]")
          : null;
      const listBounds = list?.getBoundingClientRect();
      verticalSpeed = listBounds
        ? edgeSpeed(
            clientY,
            Math.max(0, listBounds.top),
            Math.min(window.innerHeight, listBounds.bottom),
          )
        : 0;

      if (!horizontalSpeed && !verticalSpeed) cancelFrame();
      else if (frame === null) frame = window.requestAnimationFrame(tick);
    };

    const onDragLeave = (event: DragEvent) => {
      if (
        event.relatedTarget === null &&
        (event.clientX <= 0 ||
          event.clientX >= window.innerWidth ||
          event.clientY <= 0 ||
          event.clientY >= window.innerHeight)
      )
        cancelFrame();
    };

    // Listen above the board so crossing into the sidebar still scrolls towards the left edge.
    document.addEventListener("dragover", onDragOver, true);
    document.addEventListener("dragleave", onDragLeave, true);
    document.addEventListener("drop", cancelFrame, true);
    document.addEventListener("dragend", cancelFrame, true);
    window.addEventListener("blur", cancelFrame);
    return () => {
      cancelFrame();
      document.removeEventListener("dragover", onDragOver, true);
      document.removeEventListener("dragleave", onDragLeave, true);
      document.removeEventListener("drop", cancelFrame, true);
      document.removeEventListener("dragend", cancelFrame, true);
      window.removeEventListener("blur", cancelFrame);
    };
  }, [boardRef, dragging]);
}
