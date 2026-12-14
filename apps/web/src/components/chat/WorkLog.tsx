import { createContext, use, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { animateVisual } from "../../appearance/animate";

const GroupedRows = createContext(false);

export type WorkLogStage =
  | "sleep"
  | "review"
  | "hook"
  | "image"
  | "stopped"
  | "thinking"
  | "reading"
  | "coding"
  | "tool"
  | "command"
  | "testing"
  | "waiting"
  | "completed"
  | "failed";
const STAGE_LABELS: Record<WorkLogStage, string> = {
  sleep: "Paused",
  review: "Reviewing",
  hook: "Running hook",
  image: "Processing image",
  stopped: "Stopped",
  thinking: "Thinking",
  reading: "Reading",
  coding: "Editing",
  tool: "Calling tool",
  command: "Running",
  testing: "Testing",
  waiting: "Waiting for you",
  completed: "Completed",
  failed: "Failed",
};

export function WorkLogState({ stage }: { readonly stage: WorkLogStage }) {
  const marker = useRef<HTMLSpanElement>(null);
  const previous = useRef(stage);
  useEffect(() => {
    const changed = stage !== previous.current;
    previous.current = stage;
    const isTerminal = stage === "completed" || stage === "failed";
    if (!changed && isTerminal) return;
    const motion = animateVisual(
      marker.current,
      {
        transform: ["scale(0.7)", isTerminal ? "scale(1.42)" : "scale(1.25)", "scale(1)"],
        opacity: [0.6, 1, 1],
      },
      isTerminal ? 0.31 : 0.44,
    );
    return () => motion?.cancel();
  }, [stage]);

  return (
    <span
      data-studio-work-stage={stage}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-current/20 px-1.5 py-0.5 text-2xs leading-none"
    >
      <span ref={marker} className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      <span className="max-sm:sr-only">{STAGE_LABELS[stage]}</span>
    </span>
  );
}

/** Groups may span virtualized timeline items. Each part owns its trailing space. */
export function WorkLogBlock({
  layout = "standalone",
  continues = false,
  children,
}: {
  layout?: "standalone" | "group-header" | "group-content";
  continues?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={
        continues || layout === "group-header"
          ? "pb-0"
          : layout === "group-content"
            ? "pb-1"
            : "pb-2"
      }
    >
      {children}
    </div>
  );
}

/** Expanded members align with the header and use the same compact row geometry. */
export function WorkLogList({ children }: { children: ReactNode }) {
  return (
    <GroupedRows value>
      <div className="flex min-w-0 flex-col">{children}</div>
    </GroupedRows>
  );
}

type RowContent = {
  icon?: ReactNode;
  label: ReactNode;
  trailing?: ReactNode;
  wrapLabel?: boolean;
  activityCard?: boolean;
};

function WorkLogLine({ icon, label, trailing, wrapLabel, activityCard = false }: RowContent) {
  return (
    <div
      className={cn(
        "flex min-h-6 min-w-0 gap-1.5 text-sm leading-relaxed select-none [&_*]:select-none",
        activityCard && "min-h-10 gap-2",
        wrapLabel ? "items-start" : "items-center",
      )}
    >
      <div
        className={cn(
          "flex min-w-0 flex-1 gap-1.5",
          activityCard ? "items-center gap-2.5" : "items-baseline",
        )}
      >
        {icon ? (
          activityCard ? (
            <span
              data-work-glyph=""
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/15 bg-primary/10"
            >
              {icon}
            </span>
          ) : (
            // Align with the first line's capital letters. Centering line boxes drifts
            // when font ascent/descent rounding changes at fractional browser zoom.
            <span className="relative w-6 shrink-0 leading-0">
              <span className="inline-block size-6 overflow-hidden align-[calc(0.5cap_-_0.75rem)]">
                <span className="flex size-full items-center justify-center">{icon}</span>
              </span>
            </span>
          )
        ) : null}
        <div
          className={cn(
            "min-w-0 flex-1 text-secondary-label",
            !wrapLabel && "truncate [&_*]:whitespace-nowrap",
          )}
        >
          {label}
        </div>
      </div>
      {trailing}
    </div>
  );
}

const interactionClassName =
  "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

function useRowClassName(interactive: boolean) {
  const grouped = use(GroupedRows);
  return cn(
    "group/timeline-row relative w-full min-w-0 rounded-md px-0.5 text-left transition-colors",
    grouped ? "py-0" : "py-0.5",
    interactive && interactionClassName,
  );
}

// No className/style escape hatch: consumers supply content and behavior, not geometry.
export function WorkLogButton({
  icon,
  label,
  trailing,
  wrapLabel = false,
  ...buttonProps
}: RowContent & Omit<ComponentProps<"button">, "className" | "style" | "children">) {
  const className = useRowClassName(true);
  return (
    <button {...buttonProps} type="button" className={className}>
      <WorkLogLine icon={icon} label={label} trailing={trailing} wrapLabel={wrapLabel} />
    </button>
  );
}

/** Div-based disclosure supports selectable detail and nested actions in an entry. */
export function WorkLogRow({
  icon,
  label,
  trailing,
  wrapLabel = false,
  activityCard = false,
  children,
  ...rowProps
}: RowContent & Omit<ComponentProps<"div">, "className" | "style">) {
  const className = useRowClassName(rowProps.onClick !== undefined);
  return (
    <div
      {...rowProps}
      data-work-log-card={activityCard || undefined}
      className={cn(
        className,
        activityCard &&
          "@container my-0.5 rounded-lg border border-border/50 bg-muted/25 px-2 py-1.5 hover:bg-muted/45",
      )}
    >
      <WorkLogLine
        icon={icon}
        label={label}
        trailing={trailing}
        wrapLabel={wrapLabel}
        activityCard={activityCard}
      />
      {children}
    </div>
  );
}

export function WorkLogDetails({
  children,
  kind = "text",
}: {
  children: ReactNode;
  kind?: "text" | "panel" | "media";
}) {
  return (
    <div
      className={cn(
        "cursor-auto",
        kind === "text"
          ? "ms-7 flex max-h-96 flex-col gap-3 overflow-auto px-0.5 py-1 select-text"
          : kind === "panel"
            ? "mt-0.5 mb-1.5 pb-2"
            : "mt-1",
      )}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}
