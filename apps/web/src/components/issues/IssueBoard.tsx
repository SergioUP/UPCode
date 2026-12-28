import type { AzureDevOpsWorkItem, AzureDevOpsWorkItemStateOption } from "@upcode/contracts";
import { TagIcon } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";

import { Badge } from "../ui/badge";
import { IssueCard, IssueResolveAction } from "./IssueCard";
import {
  groupByState,
  inkOn,
  resolveIssueBoardState,
  stateHex,
  stateTint,
  stateVeil,
} from "./issueVisuals";
import { groupPersonalTasksByColumn, personalTaskAccent, type PersonalTask } from "./personalTasks";
import { useIssueBoardDragScroll } from "./useIssueBoardDragScroll";

type DraggedCard = { source: "azure"; id: number } | { source: "personal"; task: PersonalTask };

/**
 * Columns are the type's own states, in the order ADO defines them, and each one
 * wears the colour the process gives it: border, header and count. Dropping a
 * card writes `System.State` straight away; there is no drag preview to confirm.
 */
export function IssueBoard({
  items,
  states,
  density,
  labelsFor,
  now,
  busyIds,
  onOpen,
  onMove,
  personalItems,
  onOpenPersonal,
  onMovePersonal,
  allowMove = true,
  allowResolve,
  showEmpty,
}: {
  readonly items: readonly AzureDevOpsWorkItem[];
  readonly states: readonly AzureDevOpsWorkItemStateOption[];
  readonly density: "comoda" | "compacta";
  readonly labelsFor: (item: AzureDevOpsWorkItem) => readonly string[];
  readonly now: number;
  readonly busyIds: ReadonlySet<number>;
  readonly onOpen: (item: AzureDevOpsWorkItem) => void;
  readonly onMove: (item: AzureDevOpsWorkItem, state: string) => void;
  readonly personalItems: readonly PersonalTask[];
  readonly onOpenPersonal: (task: PersonalTask) => void;
  readonly onMovePersonal: (task: PersonalTask, state: string) => void;
  readonly allowMove?: boolean;
  readonly allowResolve: boolean;
  readonly showEmpty: boolean;
}) {
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<DraggedCard | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  useIssueBoardDragScroll(boardRef, dragging !== null);
  const columns: Array<{ state: string | null; items: readonly AzureDevOpsWorkItem[] }> =
    groupByState(
      items,
      states.map((state) => state.name),
    );
  const personalColumns = groupPersonalTasksByColumn(personalItems, states);
  if (personalColumns.has(null)) columns.push({ state: null, items: [] });
  const stateByName = new Map(states.map((state) => [state.name, state]));
  const clearDrag = () => {
    setDragging(null);
    setDragOver(null);
  };
  // Static classes, so Tailwind keeps them; comfort first, compact when the whole
  // board has to fit on a laptop screen.
  const columnWidth =
    density === "comoda"
      ? "min-w-[260px] max-w-[360px] grow basis-[280px]"
      : "min-w-[190px] max-w-[300px] grow basis-[200px]";

  return (
    <div ref={boardRef} className="flex h-full min-h-0 gap-2 overflow-x-auto pb-2">
      {columns.map((column) => {
        const { state } = column;
        const option = state === null ? undefined : stateByName.get(state);
        const personal = personalColumns.get(state) ?? [];
        const color = stateHex(option?.color);
        const isTarget = state !== null && dragOver === state;
        const canDrop =
          state !== null &&
          dragging !== null &&
          (dragging.source === "azure"
            ? allowMove && allowResolve
            : dragging.task.state !== state && option?.projects?.includes(dragging.task.project));
        return (
          <section
            key={state === null ? "personal-unassigned" : `state:${state}`}
            aria-label={state ?? "Sin columna"}
            onDragOver={(event) => {
              if (!canDrop || state === null) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setDragOver(state);
            }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              setDragOver((current) => (current === state ? null : current));
            }}
            onDrop={(event) => {
              if (!canDrop || state === null || !dragging) return;
              event.preventDefault();
              clearDrag();
              if (dragging.source === "personal") {
                const task = personalItems.find((entry) => entry.id === dragging.task.id);
                if (task) onMovePersonal(task, state);
                return;
              }
              const item = items.find((entry) => entry.id === dragging.id);
              if (item && item.state !== state) onMove(item, state);
            }}
            className={`flex flex-col overflow-hidden rounded-xl border-2 transition-colors ${columnWidth}`}
            style={
              {
                borderColor: isTarget ? color : stateVeil(color, 45),
                backgroundColor: stateTint(color, isTarget ? 13 : 5),
                boxShadow: isTarget ? `0 0 0 3px ${stateVeil(color, 25)}` : undefined,
              } as CSSProperties
            }
          >
            <span className="h-1 w-full shrink-0" style={{ backgroundColor: color }} aria-hidden />
            <header
              className="flex items-center gap-2 border-b px-3 py-2"
              style={{
                borderColor: stateVeil(color, 32),
                backgroundColor: stateVeil(color, 12),
              }}
            >
              <h2 className="min-w-0 flex-1 truncate text-xs font-semibold">
                {state ?? "Sin columna"}
              </h2>
              <span
                className="shrink-0 rounded-full px-1.5 py-px font-mono text-3xs font-semibold"
                style={{ backgroundColor: color, color: inkOn(color) }}
              >
                {column.items.length + personal.length}
              </span>
            </header>
            <div
              data-issue-board-scroll-list=""
              className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2"
            >
              {column.items.map((item) => {
                const busy = busyIds.has(item.id);
                const resolved = allowResolve
                  ? resolveIssueBoardState(states, item.project, item.state)
                  : undefined;
                return (
                  <div key={item.id} className={busy ? "opacity-50" : undefined} aria-busy={busy}>
                    <IssueCard
                      item={item}
                      labels={labelsFor(item)}
                      stateColor={option?.color}
                      now={now}
                      compact={density === "compacta"}
                      onOpen={() => onOpen(item)}
                      onResolve={resolved ? () => onMove(item, resolved) : undefined}
                      resolving={busy}
                      {...(allowMove && allowResolve && !busy
                        ? { onDragStart: () => setDragging({ source: "azure", id: item.id }) }
                        : {})}
                      onDragEnd={clearDrag}
                    />
                    {!allowMove ? (
                      <p className="px-2 pt-1 text-3xs text-muted-foreground">{item.project}</p>
                    ) : null}
                  </div>
                );
              })}
              {personal.map((task) => {
                const labelAccent = personalTaskAccent(task);
                const resolved = resolveIssueBoardState(states, task.project, task.state);
                return (
                  <div key={task.id} className="relative">
                    <button
                      type="button"
                      className="flex w-full shrink-0 cursor-grab flex-col items-start gap-1.5 rounded-lg border border-s-4 bg-card p-2.5 text-left text-card-foreground shadow-sm hover:brightness-110 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-[filter] active:cursor-grabbing"
                      style={
                        {
                          "--label": labelAccent,
                          backgroundImage: `linear-gradient(135deg, ${stateTint(color, 24)}, ${stateTint(color, 9)})`,
                          borderColor: stateVeil(color, 42),
                          borderInlineStartColor: color,
                        } as CSSProperties
                      }
                      draggable
                      onClick={() => onOpenPersonal(task)}
                      onDragStart={(event) => {
                        event.dataTransfer.setData("application/x-upcode-personal-task", task.id);
                        event.dataTransfer.effectAllowed = "move";
                        setDragging({ source: "personal", task });
                      }}
                      onDragEnd={clearDrag}
                    >
                      <span
                        className={`flex max-w-full items-center gap-2 text-3xs text-muted-foreground ${resolved ? "pe-6" : ""}`}
                      >
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-card-foreground">
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: labelAccent }}
                            aria-hidden="true"
                          />
                          Personal
                        </span>
                        <span className="truncate">{task.project}</span>
                      </span>
                      <span className="line-clamp-2 text-xs font-semibold wrap-anywhere">
                        {task.title}
                      </span>
                      {task.label ? (
                        <Badge variant="label" size="sm" className="max-w-full">
                          <TagIcon />
                          <span className="truncate">{task.label}</span>
                        </Badge>
                      ) : null}
                      {task.description && density !== "compacta" ? (
                        <span className="line-clamp-2 text-2xs text-muted-foreground wrap-anywhere">
                          {task.description}
                        </span>
                      ) : null}
                    </button>
                    {resolved ? (
                      <IssueResolveAction onResolve={() => onMovePersonal(task, resolved)} />
                    ) : null}
                  </div>
                );
              })}
              {column.items.length === 0 && personal.length === 0 ? (
                <p className="px-1 py-2 text-2xs text-muted-foreground">
                  {canDrop ? "Suelta aquí" : "Vacío"}
                </p>
              ) : null}
            </div>
          </section>
        );
      })}
      {showEmpty && columns.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          El tipo «Sub Tarea» no devuelve estados en este proyecto.
        </p>
      ) : null}
    </div>
  );
}
