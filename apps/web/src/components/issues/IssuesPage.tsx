import { useAtomValue } from "@effect/atom-react";
import { azureDevOpsIssueKey, type EnvironmentId } from "@upcode/contracts";
import { squashAtomCommandFailure } from "@upcode/client-runtime/state/runtime";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  CalendarDaysIcon,
  CircleAlertIcon,
  LayoutGridIcon,
  ListIcon,
  ListTodoIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import * as Schema from "effect/Schema";
import { useEffect, useMemo, useRef, useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { randomUUID } from "../../lib/utils";
import { azureDevOps } from "../../state/azureDevOps";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogHeader, DialogPanel, DialogTitle } from "../ui/dialog";
import { RefreshIcon } from "../ui/refresh-icon";
import { Switch } from "../ui/switch";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { azureWorkItemFailureNotice } from "../chat/azureWorkItemNotice";
import { IssueBoard } from "./IssueBoard";
import { IssueCalendar } from "./IssueCalendar";
import { IssueDetail, type IssueDetailChanges } from "./IssueDetail";
import { IssueList } from "./IssueList";
import { IssueTasks } from "./IssueTasks";
import { PersonalTaskDialog } from "./PersonalTaskDialog";
import {
  filterPersonalTasks,
  personalStateOptions,
  usePersonalTasks,
  type PersonalTask,
  type PersonalTaskFields,
} from "./personalTasks";
import {
  ISSUE_WORK_ITEM_TYPE,
  monthLabel,
  relativeTime,
  sprintMonths,
  sprintsFromItems,
} from "./issueVisuals";

type View = "tasks" | "list" | "board" | "calendar";
type Notice = { tone: "ok" | "error"; text: string } | null;

const VIEWS: ReadonlyArray<{ key: View; label: string; icon: typeof ListIcon }> = [
  { key: "tasks", label: "Tareas", icon: ListTodoIcon },
  { key: "list", label: "Lista", icon: ListIcon },
  { key: "board", label: "Tablero", icon: LayoutGridIcon },
  { key: "calendar", label: "Calendario", icon: CalendarDaysIcon },
];

const VIEW_STORAGE_KEY = "upcode:issues:view";
const DENSITY_STORAGE_KEY = "upcode:issues:density";
const MONTH_STORAGE_KEY = "upcode:issues:month";
const AZURE_BOARD_PROVIDER = { provider: "azure" } as const;

/** Comfortable is Jira-like; compact fits every column on a laptop screen. */
type Density = "comoda" | "compacta";

function readViewPreference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeViewPreference(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // View preferences are optional when browser storage is blocked.
  }
}

/**
 * One project and one view at a time; both stick, because the first project ADO
 * answers with is rarely the one you work in.
 */
function readStoredView(): View {
  const stored = readViewPreference(VIEW_STORAGE_KEY);
  return stored === "tasks" || stored === "list" || stored === "calendar" || stored === "board"
    ? stored
    : "board";
}

/** The section fills the window, so it carries its own way back. */
function IssuesHeader({ subtitle }: { readonly subtitle?: string }) {
  const navigateToMainApp = useNavigateToMainApp();
  return (
    <WorkspacePageHeader>
      <Button variant="ghost" size="sm" onClick={navigateToMainApp}>
        <ArrowLeftIcon className="size-3.5" />
        Volver
      </Button>
      <h1 className="text-base font-semibold">DevOps</h1>
      {subtitle ? <span className="text-xs text-muted-foreground">{subtitle}</span> : null}
    </WorkspacePageHeader>
  );
}

export function IssuesPage() {
  const environmentId = usePrimaryEnvironmentId();

  if (!environmentId) {
    return (
      <SidebarInset className="min-w-0">
        <IssuesHeader />
        <main className="p-5">
          <p className="text-sm">Conecta un entorno para consultar Azure DevOps.</p>
        </main>
      </SidebarInset>
    );
  }

  return <IssuesWorkspace key={environmentId} environmentId={environmentId} />;
}

function IssuesWorkspace({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const [project, setProject] = useState("");
  const [view, setView] = useState<View>(readStoredView);
  const [density, setDensity] = useState<Density>(() =>
    readViewPreference(DENSITY_STORAGE_KEY) === "compacta" ? "compacta" : "comoda",
  );
  const [assignedToMe, setAssignedToMe] = useState(true);
  const [iteration, setIteration] = useState("");
  const [month, setMonth] = useState(() => readViewPreference(MONTH_STORAGE_KEY) ?? "");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** The project of the open item: the tasks view lists several, so it cannot be the selector's. */
  const [detailProject, setDetailProject] = useState("");
  const [busyIds, setBusyIds] = useState<ReadonlySet<number>>(new Set());
  const pendingBoardMoves = useRef(new Set<number>());
  const [boardNotice, setBoardNotice] = useState<Notice>(null);
  const [detailNotice, setDetailNotice] = useState<Notice>(null);
  const [savingDetail, setSavingDetail] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [personalEnabled, setPersonalEnabled] = useLocalStorage(
    `upcode:issues:personal:v1:${encodeURIComponent(environmentId)}:enabled`,
    false,
    Schema.Boolean,
  );
  const [personalEditor, setPersonalEditor] = useState<"new" | { id: string } | null>(null);
  const personal = usePersonalTasks(environmentId);
  const personalTask =
    typeof personalEditor === "object" && personalEditor !== null
      ? personal.tasks.find((task) => task.id === personalEditor.id)
      : undefined;
  const board = view === "board";
  const showPersonal = board && personalEnabled;
  const providerInput = board ? AZURE_BOARD_PROVIDER : {};
  const trackerProvider = useEnvironmentSettings(
    environmentId,
    (settings) => settings.trackerProvider,
  );
  const trackerName = board || trackerProvider === "azure" ? "Azure DevOps" : "Jira";
  const config = useEnvironmentQuery(azureDevOps.config({ environmentId, input: providerInput }));
  // Older remote servers may ignore the provider override and use their configured tracker.
  const missingAzureOverride =
    board && config.data?.connected === true && config.data.provider !== "azure";
  const connected = config.data?.connected === true && !missingAzureOverride;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    writeViewPreference(VIEW_STORAGE_KEY, view);
  }, [view]);
  useEffect(() => {
    writeViewPreference(DENSITY_STORAGE_KEY, density);
  }, [density]);
  useEffect(() => {
    writeViewPreference(MONTH_STORAGE_KEY, month);
  }, [month]);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const projects = useEnvironmentQuery(
    connected ? azureDevOps.projects({ environmentId, input: providerInput }) : null,
  );
  const selectedProject = view === "board" ? project : project || projects.data?.[0]?.name || "";
  const allProjectsBoard = view === "board" && !selectedProject;
  const workItems = useEnvironmentQuery(
    connected && (selectedProject || allProjectsBoard)
      ? azureDevOps.workItems({
          environmentId,
          input: {
            ...providerInput,
            ...(selectedProject ? { project: selectedProject } : {}),
            assignedToMe,
            type: ISSUE_WORK_ITEM_TYPE,
            ...(iteration ? { iteration } : {}),
            ...(debouncedSearch ? { query: debouncedSearch } : {}),
          },
        })
      : null,
  );
  /**
   * The sprint catalogue reads the project without the board filters, so the
   * sprint selector still offers the sprints this filter hides.
   */
  const catalogue = useEnvironmentQuery(
    connected && selectedProject
      ? azureDevOps.workItems({
          environmentId,
          input: {
            ...providerInput,
            project: selectedProject,
            assignedToMe: false,
            type: ISSUE_WORK_ITEM_TYPE,
          },
        })
      : null,
  );
  const items = workItems.data ?? [];
  /**
   * A work item's project is what every read needs, and a card knows it even when
   * the view keeps no project filter (the all-projects board) or a list handed the
   * item over without one. Falling back to the loaded item keeps the detail dialog
   * from asking a project-less question and sitting on its spinner forever.
   */
  const detailProjectName =
    detailProject ||
    (selectedId === null ? "" : (items.find((item) => item.id === selectedId)?.project ?? ""));
  const activeProject = detailProjectName || selectedProject;
  /**
   * The tasks view reads every project at once. No project in the request means one
   * organisation-wide query on the server, not one list per project stitched here.
   */
  const everyProjectWorkItems = useEnvironmentQuery(
    connected && view === "tasks"
      ? azureDevOps.workItems({
          environmentId,
          input: {
            assignedToMe,
            type: ISSUE_WORK_ITEM_TYPE,
            ...(debouncedSearch ? { query: debouncedSearch } : {}),
          },
        })
      : null,
  );
  const visibleItems = view === "tasks" ? (everyProjectWorkItems.data ?? []) : items;
  const visibleError = view === "tasks" ? everyProjectWorkItems.error : workItems.error;
  /** Months the loaded sprints touch, so the filter can only offer months with work. */
  const monthOptions = useMemo(() => {
    if (view !== "tasks") return [];
    const keys = new Set<string>();
    for (const item of visibleItems) {
      for (const key of sprintMonths(item.iterationStart, item.iterationFinish)) keys.add(key);
    }
    return [...keys].sort();
  }, [view, visibleItems]);
  const tasksItems = useMemo(
    () =>
      month
        ? visibleItems.filter((item) =>
            sprintMonths(item.iterationStart, item.iterationFinish).includes(month),
          )
        : visibleItems,
    [month, visibleItems],
  );
  const sprints = useMemo(() => sprintsFromItems(catalogue.data ?? items), [catalogue.data, items]);
  // The list and calendar borrow the selected project's colors from an existing item.
  const columnSourceId = items[0]?.id ?? catalogue.data?.[0]?.id ?? null;
  const columnSource = useEnvironmentQuery(
    connected && !board && selectedProject && columnSourceId !== null
      ? azureDevOps.workItem({
          environmentId,
          input: { project: selectedProject, id: columnSourceId },
        })
      : null,
  );
  const states = columnSource.data?.states ?? [];
  // A board can be empty, so fetch its workflow directly from the selected projects.
  const projectNames = useMemo(
    () => (projects.data ?? []).flatMap((project) => (project.name ? [project.name] : [])),
    [projects.data],
  );
  const projectsForStates = board && selectedProject ? [selectedProject] : projectNames;
  const everyProjectStates = useEnvironmentQuery(
    connected && (board || view === "tasks") && projectsForStates.length > 0
      ? azureDevOps.workItemStates({
          environmentId,
          input: {
            ...providerInput,
            projects: projectsForStates,
            type: ISSUE_WORK_ITEM_TYPE,
          },
        })
      : null,
  );
  const statePalette = board || view === "tasks" ? (everyProjectStates.data ?? states) : states;
  const personalItems = showPersonal
    ? filterPersonalTasks(personal.tasks, selectedProject, search)
    : [];
  const projectOptions = showPersonal
    ? [...new Set([...projectNames, ...personal.tasks.map((task) => task.project)])]
    : projectNames;
  const detail = useEnvironmentQuery(
    connected && activeProject && selectedId !== null
      ? azureDevOps.workItem({
          environmentId,
          input: { ...providerInput, project: activeProject, id: selectedId },
        })
      : null,
  );
  const labelMap = useEnvironmentSettings(
    environmentId,
    (settings) => settings.azureDevOpsIssueLabels,
  );
  const detailItem = detail.data ?? null;
  const updateWorkItem = useAtomCommand(azureDevOps.updateWorkItem);
  const canWriteWorkItems = useAtomValue(azureDevOps.updateWorkItem.permissionAtom(environmentId));
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, { reportFailure: false });

  const labelsFor = useMemo(
    () => (itemId: number) => labelMap[azureDevOpsIssueKey(activeProject, itemId)] ?? [],
    [labelMap, activeProject],
  );
  const knownLabels = useMemo(
    () =>
      [...new Set(Object.values(labelMap).flat())].sort((left, right) => left.localeCompare(right)),
    [labelMap],
  );
  const people = useMemo(() => {
    const names = new Set<string>();
    for (const item of visibleItems) if (item.assignedTo) names.add(item.assignedTo);
    const current = detail.data?.assignedTo;
    if (current) names.add(current);
    return [...names].sort((left, right) => left.localeCompare(right));
  }, [visibleItems, detail.data?.assignedTo]);

  const write = async (input: IssueDetailChanges & { id: number }) =>
    await updateWorkItem({
      environmentId,
      input: { ...providerInput, project: activeProject, ...input },
    });

  const moveIssue = async (itemId: number, itemProject: string, state: string) => {
    if (!canWriteWorkItems || pendingBoardMoves.current.has(itemId)) return;
    pendingBoardMoves.current.add(itemId);
    setBoardNotice(null);
    setBusyIds(new Set(pendingBoardMoves.current));
    const result = await updateWorkItem({
      environmentId,
      input: { ...AZURE_BOARD_PROVIDER, project: itemProject, id: itemId, state },
    }).finally(() => {
      pendingBoardMoves.current.delete(itemId);
      setBusyIds(new Set(pendingBoardMoves.current));
    });
    if (result._tag === "Success") {
      setBoardNotice({ tone: "ok", text: `#${itemId} → ${state} en Azure DevOps.` });
      workItems.refresh();
      everyProjectWorkItems.refresh();
      everyProjectStates.refresh();
      catalogue.refresh();
      columnSource.refresh();
      detail.refresh();
      return;
    }
    setBoardNotice({
      tone: "error",
      text: `#${itemId}: ${azureWorkItemFailureNotice(squashAtomCommandFailure(result))}`,
    });
  };

  const saveLabels = async (itemId: number, next: readonly string[]) => {
    const key = azureDevOpsIssueKey(activeProject, itemId);
    const merged = { ...labelMap };
    if (next.length === 0) delete merged[key];
    else merged[key] = [...next];
    await updateSettings({ environmentId, input: { patch: { azureDevOpsIssueLabels: merged } } });
  };

  const saveDetail = async (itemId: number, changes: IssueDetailChanges) => {
    setSavingDetail(true);
    setDetailNotice(null);
    const result = await write({ ...changes, id: itemId });
    setSavingDetail(false);
    if (result._tag === "Success") {
      setDetailNotice({ tone: "ok", text: `Publicado en ${trackerName}.` });
      detail.refresh();
      workItems.refresh();
      everyProjectWorkItems.refresh();
      catalogue.refresh();
      columnSource.refresh();
      return;
    }
    setDetailNotice({
      tone: "error",
      text: azureWorkItemFailureNotice(squashAtomCommandFailure(result)),
    });
  };

  const stale = visibleError !== null && visibleItems.length > 0;
  const freshness = workItems.dataUpdatedAt
    ? (relativeTime(new Date(workItems.dataUpdatedAt).toISOString(), now) ?? "ahora")
    : null;

  const openIssue = (itemId: number, itemProject?: string) => {
    setDetailNotice(null);
    setDetailProject(itemProject ?? "");
    setSelectedId(itemId);
  };

  const changeView = (next: View) => {
    if (next === view) return;
    if (trackerProvider === "jira" && board !== (next === "board")) {
      setProject("");
      setIteration("");
      setBoardNotice(null);
      setSelectedId(null);
      setDetailProject("");
    }
    setView(next);
  };

  const savePersonal = (fields: PersonalTaskFields) => {
    if (personalTask) personal.update(personalTask.id, fields);
    else {
      const createdAt = Date.now();
      personal.save({ ...fields, id: randomUUID(), createdAt, updatedAt: createdAt });
    }
    setPersonalEditor(null);
  };

  const movePersonal = (task: PersonalTask, state: string) => {
    if (!personalStateOptions(statePalette, task.project).some((option) => option.name === state))
      return;
    try {
      personal.update(task.id, { state });
      setBoardNotice(null);
    } catch {
      setBoardNotice({ tone: "error", text: "No se pudo mover la tarea personal." });
    }
  };

  return (
    <SidebarInset className="min-w-0">
      <IssuesHeader
        subtitle={connected ? `${config.data.organization} · ${ISSUE_WORK_ITEM_TYPE}` : trackerName}
      />

      <div className="flex h-[calc(100dvh-var(--workspace-topbar-height))] min-h-0 min-w-0 flex-col md:flex-row">
        <nav
          aria-label="Vistas y filtros de Issues"
          className="flex max-h-[35dvh] w-full shrink-0 flex-row flex-wrap gap-3 overflow-y-auto border-b p-3 md:max-h-none md:w-48 md:flex-col md:flex-nowrap md:border-b-0 md:border-r"
        >
          <div className="grid w-full grid-cols-2 gap-1 sm:grid-cols-4 md:flex md:flex-col">
            {VIEWS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                aria-current={view === key}
                onClick={() => changeView(key)}
                className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm transition-colors ${
                  view === key
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>

          {view === "tasks" ? (
            <>
              <p className="rounded border border-dashed px-2 py-1.5 text-3xs leading-relaxed text-muted-foreground">
                Todos los proyectos, agrupadas por sprint.
              </p>
              <div className="flex flex-col gap-1">
                <span className="text-3xs uppercase tracking-wide text-muted-foreground">Mes</span>
                <select
                  aria-label="Mes"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  className="rounded border bg-background px-1.5 py-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <option value="">Todos los meses</option>
                  {monthOptions.map((key) => (
                    <option key={key} value={key}>
                      {monthLabel(key)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-3xs uppercase tracking-wide text-muted-foreground">
                  Proyecto
                </span>
                <select
                  aria-label="Proyecto"
                  value={selectedProject}
                  onChange={(event) => {
                    setProject(event.target.value);
                    setIteration("");
                    setSelectedId(null);
                    setDetailProject("");
                  }}
                  className="rounded border bg-background px-1.5 py-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  {view === "board" ? <option value="">Todos los proyectos</option> : null}
                  {projectOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-3xs uppercase tracking-wide text-muted-foreground">
                  Sprint
                </span>
                <select
                  value={iteration}
                  onChange={(event) => setIteration(event.target.value)}
                  className="rounded border bg-background px-1.5 py-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <option value="">Todos los sprints</option>
                  {sprints.map((sprint) => (
                    <option key={sprint.path} value={sprint.path}>
                      {sprint.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={assignedToMe}
              onChange={(event) => setAssignedToMe(event.target.checked)}
            />
            Solo asignadas a mí
          </label>

          {view === "board" ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  id="issues-personal-label"
                  htmlFor="issues-personal-toggle"
                  className="text-xs font-medium"
                >
                  Mis tareas
                </label>
                <Switch
                  id="issues-personal-toggle"
                  aria-labelledby="issues-personal-label"
                  size="sm"
                  checked={personalEnabled}
                  onCheckedChange={setPersonalEnabled}
                />
              </div>
              {showPersonal ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={personal.unavailable || projectOptions.length === 0}
                  onClick={() => setPersonalEditor("new")}
                >
                  <PlusIcon className="size-3.5" />
                  Nueva tarea
                </Button>
              ) : null}
              <span className="text-3xs uppercase tracking-wide text-muted-foreground">
                Ancho del tablero
              </span>
              <div className="flex gap-1" role="group" aria-label="Ancho del tablero">
                {(["comoda", "compacta"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={density === option}
                    onClick={() => setDensity(option)}
                    className={`flex-1 rounded border px-1.5 py-1 text-2xs transition-colors ${
                      density === option
                        ? "border-ring bg-accent text-foreground"
                        : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                    }`}
                  >
                    {option === "comoda" ? "Cómodo" : "Compacto"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <label className="flex flex-col gap-1">
            <span className="text-3xs uppercase tracking-wide text-muted-foreground">Buscar</span>
            <span className="relative">
              <SearchIcon
                aria-hidden
                className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={showPersonal ? "#ID, título o etiqueta" : "#ID o título"}
                className="w-full rounded border bg-background py-1 pl-7 pr-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
              />
            </span>
          </label>

          <div className="mt-auto flex flex-col gap-1 text-3xs text-muted-foreground">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                config.refresh();
                workItems.refresh();
                everyProjectWorkItems.refresh();
                everyProjectStates.refresh();
                catalogue.refresh();
                columnSource.refresh();
                projects.refresh();
              }}
            >
              <RefreshIcon className="size-3.5" />
              Actualizar
            </Button>
            <span>{freshness ? `${trackerName}: datos de ${freshness}` : "Sin datos todavía"}</span>
            <span className="font-mono">
              {view === "tasks" ? tasksItems.length : items.length + personalItems.length} tareas
            </span>
          </div>
        </nav>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-3">
          {!connected || config.error ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-xs text-muted-foreground">
              <span>
                {config.isPending && !config.error
                  ? `Comprobando la conexión con ${trackerName}…`
                  : (config.error ??
                    (missingAzureOverride
                      ? "Actualiza el servidor de UPCode para consultar Azure DevOps en el tablero."
                      : `${trackerName} no está configurado.`))}
              </span>
              <Link to="/settings/source-control" className="underline">
                Abrir ajustes de conexión
              </Link>
            </div>
          ) : null}
          {board && personal.unavailable ? (
            <p role="alert" className="text-xs text-destructive">
              El almacenamiento de tareas personales no está disponible en este perfil.
            </p>
          ) : null}
          {stale || visibleError ? (
            <p className="flex items-center gap-2 rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-2xs text-destructive">
              <CircleAlertIcon className="size-3.5 shrink-0" />
              {stale
                ? `${trackerName} no responde. Se muestran los últimos datos disponibles (${freshness ?? "sin fecha"}).`
                : (visibleError ?? "")}
            </p>
          ) : null}
          {boardNotice ? (
            <p
              className={`rounded border px-2 py-1 text-2xs ${
                boardNotice.tone === "error"
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "text-muted-foreground"
              }`}
            >
              {boardNotice.text}
            </p>
          ) : null}

          {allProjectsBoard ? (
            <p className="text-xs text-muted-foreground">
              Estados agrupados por nombre. Selecciona un proyecto para mover tarjetas de Azure
              DevOps.
            </p>
          ) : null}

          {board ? (
            <IssueBoard
              items={items}
              states={statePalette}
              allowMove={!allProjectsBoard}
              allowResolve={connected && canWriteWorkItems}
              showEmpty={connected && !workItems.isPending && !everyProjectStates.isPending}
              density={density}
              labelsFor={(item) => labelMap[azureDevOpsIssueKey(item.project, item.id)] ?? []}
              now={now}
              busyIds={busyIds}
              onOpen={(item) => openIssue(item.id, item.project)}
              onMove={(item, state) => void moveIssue(item.id, item.project, state)}
              personalItems={personalItems}
              onOpenPersonal={(task) => setPersonalEditor({ id: task.id })}
              onMovePersonal={movePersonal}
            />
          ) : !connected ? null : view === "tasks" ? (
            <IssueTasks
              items={tasksItems}
              states={statePalette}
              now={now}
              onOpen={(item) => openIssue(item.id, item.project)}
            />
          ) : view === "list" ? (
            <IssueList
              items={items}
              states={statePalette}
              labelsFor={(item) => labelsFor(item.id)}
              now={now}
              onOpen={(item) => openIssue(item.id, item.project)}
            />
          ) : (
            <IssueCalendar
              items={items}
              iterations={sprints}
              states={statePalette}
              labelsFor={(item) => labelsFor(item.id)}
              now={now}
              onOpen={(item) => openIssue(item.id, item.project)}
            />
          )}
        </main>
      </div>

      {showPersonal && (personalEditor === "new" || personalTask) ? (
        <PersonalTaskDialog
          key={personalTask?.id ?? "new"}
          task={personalTask ?? null}
          projects={projectOptions}
          selectedProject={selectedProject}
          states={statePalette}
          onClose={() => setPersonalEditor(null)}
          onSave={savePersonal}
          onDelete={(task) => {
            personal.remove(task.id);
            setPersonalEditor(null);
          }}
        />
      ) : null}

      <Dialog
        open={selectedId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedId(null);
            setDetailProject("");
          }
        }}
      >
        {selectedId !== null && !detailItem ? (
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Tarea #{selectedId}</DialogTitle>
            </DialogHeader>
            <DialogPanel>
              {activeProject === ""
                ? `No sé en qué proyecto vive la tarea #${selectedId}. Elige un proyecto en el filtro y vuelve a abrirla.`
                : (detail.error ?? `Leyendo la tarea de ${trackerName}…`)}
            </DialogPanel>
          </DialogContent>
        ) : null}
        {detailItem ? (
          <IssueDetail
            key={detailItem.id}
            item={detailItem}
            states={
              detailItem.states ??
              (board ? personalStateOptions(statePalette, activeProject) : states)
            }
            iterations={sprints}
            people={people}
            labels={labelsFor(detailItem.id)}
            knownLabels={knownLabels}
            projectRoot={activeProject}
            saving={savingDetail}
            notice={detailNotice}
            onClose={() => setSelectedId(null)}
            onSave={(changes) => saveDetail(detailItem.id, changes)}
            onSaveLabels={(next) => saveLabels(detailItem.id, next)}
          />
        ) : null}
      </Dialog>
    </SidebarInset>
  );
}
