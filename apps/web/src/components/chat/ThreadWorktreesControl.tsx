import { Link, useNavigate } from "@tanstack/react-router";
import {
  ActivityIcon,
  ArrowDownUpIcon,
  ArrowLeftRightIcon,
  ChevronRightIcon,
  CloudDownloadIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  FolderIcon,
  GitBranchIcon,
  HouseIcon,
  LayersIcon,
  ListFilterIcon,
  MessageSquareIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
} from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";
import {
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
  type EditorId,
  type EnvironmentId,
  type ProjectId,
  type ThreadId,
  type VcsWorktreeCheckout,
} from "@upcode/contracts";
import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@upcode/client-runtime/state/models";
import { squashAtomCommandFailure } from "@upcode/client-runtime/state/runtime";
import { useOpenInPreferredEditor } from "~/editorPreferences";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useProjects, useThreadShells } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { buildThreadRouteParams } from "~/threadRoutes";
import { cn } from "~/lib/utils";
import GitActionsControl from "../GitActionsControl";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./threadDetailsPanelStyles";
import "./threadWorktrees.css";

function checkoutPathKey(path: string | null | undefined) {
  if (!path) return null;
  const windows = /^[a-z]:[/\\]|^\\\\/i.test(path);
  const normalized = (windows ? path.replaceAll("\\", "/") : path).replace(/\/+$/, "");
  return windows ? normalized.toLowerCase() : normalized;
}

function activity(thread: EnvironmentThreadShell) {
  switch (thread.runtime?.status) {
    case "running":
      return "Trabajando";
    case "waiting":
      return "En espera";
    case "queued":
      return "En cola";
    case "preparing":
    case "starting":
      return "Iniciando";
    default:
      return "Inactivo";
  }
}

function WorktreeGit({
  environmentId,
  projectId,
  cwd,
  busy,
}: {
  environmentId: EnvironmentId;
  projectId: ProjectId | null;
  cwd: string;
  busy: boolean;
}) {
  const [showDiff, setShowDiff] = useState(false);
  const status = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd, includeRemote: false } }),
  );
  const preview = useEnvironmentQuery(
    showDiff
      ? reviewEnvironment.diffPreview({
          environmentId,
          input: { cwd, ...(projectId ? { worktreeProjectId: projectId } : {}) },
        })
      : null,
  );
  const diff = preview.data?.sources.find((source) => source.kind === "working-tree");

  if (status.error)
    return (
      <p className="text-xs text-destructive" role="alert">
        {status.error}
      </p>
    );
  if (!status.data)
    return (
      <p className="text-xs text-muted-foreground" role="status">
        Reading Git status…
      </p>
    );
  if (!status.data.isRepo) {
    return <p className="text-xs text-muted-foreground">Checkout unavailable.</p>;
  }

  const { aheadCount, behindCount, hasUpstream, workingTree } = status.data;
  return (
    <div className="mt-2 border-t border-border/70 pt-2">
      <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 text-xs text-muted-foreground">
        <span>
          {workingTree.files.length} changed {workingTree.files.length === 1 ? "file" : "files"}
        </span>
        {hasUpstream ? (
          <span className="inline-flex items-center gap-1">
            <ArrowDownUpIcon aria-hidden className="size-3" />
            {aheadCount} ahead · {behindCount} behind
          </span>
        ) : (
          <span>
            {!status.data.refName
              ? "Detached HEAD"
              : status.data.hasPrimaryRemote
                ? "No upstream data"
                : "No remote"}
          </span>
        )}
      </div>
      {busy && (
        <p className="mb-1 px-2.5 text-xs text-muted-foreground">
          Git writes are paused while this worktree has an active turn.
        </p>
      )}
      <GitActionsControl
        displayMode="panel"
        gitCwd={cwd}
        activeThreadRef={null}
        checkoutEnvironmentId={environmentId}
        checkoutBusy={busy}
        onOpenChanges={() => setShowDiff((visible) => !visible)}
      />
      {showDiff && (
        <div className="space-y-2 border-t border-border/70 pt-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">Local diff</span>
            <Button size="xs" variant="ghost" onClick={preview.refresh}>
              Refresh diff
            </Button>
          </div>
          {preview.error ? (
            <p className="text-xs text-destructive" role="alert">
              {preview.error}
            </p>
          ) : !preview.data ? (
            <p className="text-xs text-muted-foreground" role="status">
              Reading changes…
            </p>
          ) : (
            <>
              {diff?.truncated && (
                <p className="text-xs text-muted-foreground">Diff preview truncated.</p>
              )}
              {diff?.diff ? (
                <pre className="max-h-64 overflow-auto rounded-md border border-border/70 bg-muted/40 p-2 text-2xs">
                  {diff.diff}
                </pre>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {diff?.truncated
                    ? "Open the checkout to inspect all changes."
                    : "No local changes."}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function worktreeRef(worktree: VcsWorktreeCheckout) {
  return (
    worktree.branch ??
    (worktree.head ? `HEAD separado · ${worktree.head.slice(0, 7)}` : "Sin commits")
  );
}

const WORKTREE_FILTERS = [
  { value: "all", label: "Todos" },
  { value: "active", label: "Con turnos activos" },
  { value: "linked", label: "Con chats vinculados" },
  { value: "unavailable", label: "No disponibles" },
] as const;
const WORKTREE_PAGE_SIZE = 8;

type WorktreeFilter = (typeof WORKTREE_FILTERS)[number]["value"];

function WorktreeCard({
  worktree,
  assigned,
  environmentId,
  projectId,
  current,
  selected,
  isDraft,
  canOpen,
  canChat,
  onSelect,
  onOpen,
  onSwitch,
  onChat,
  onOpenThread,
  onCopy,
}: {
  worktree: VcsWorktreeCheckout;
  assigned: readonly EnvironmentThreadShell[];
  environmentId: EnvironmentId;
  projectId: ProjectId | null;
  current: boolean;
  selected: boolean;
  isDraft: boolean;
  canOpen: boolean;
  canChat: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onSwitch: () => void;
  onChat: () => void;
  onOpenThread: () => void;
  onCopy: () => void;
}) {
  const busy = assigned.some((thread) => threadRuntimeIsActive(thread.runtime));
  const status = useEnvironmentQuery(
    worktree.isPrunable
      ? null
      : vcsEnvironment.status({
          environmentId,
          input: { cwd: worktree.path, includeRemote: false },
        }),
  ).data;
  const needsPull = Boolean(status?.hasUpstream && status.behindCount > 0);
  const stateLabel = worktree.isPrunable
    ? "No disponible"
    : busy
      ? "Activo"
      : needsPull
        ? "Necesita pull"
        : status?.hasWorkingTreeChanges
          ? "Con cambios"
          : worktree.isLocked
            ? "Bloqueado"
            : "Inactivo";
  const accessibleName = worktreeRef(worktree);

  return (
    <li data-worktrees-card data-current={current || undefined}>
      <button
        type="button"
        data-worktrees-card-heading
        aria-expanded={selected}
        aria-label={accessibleName}
        disabled={worktree.isPrunable}
        onClick={onSelect}
      >
        <GitBranchIcon aria-hidden className="size-5 shrink-0" />
        <span className="min-w-0 flex-1 wrap-anywhere text-left text-base font-semibold leading-tight">
          {accessibleName}
          {worktree.isMain && (
            <HouseIcon
              aria-label="Checkout principal"
              role="img"
              className="ms-2 inline size-4 align-text-top text-primary"
            />
          )}
        </span>
        <span className="flex items-center gap-2">
          {current && (
            <span className="hidden text-2xs text-muted-foreground sm:block">
              {isDraft ? "Checkout actual" : "Este hilo"}
            </span>
          )}
          <Badge size="sm" variant={busy ? "success" : needsPull ? "warning" : "secondary"}>
            {needsPull && !busy ? (
              <CloudDownloadIcon aria-hidden />
            ) : (
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
            )}
            {stateLabel}
          </Badge>
          <ChevronRightIcon
            aria-hidden
            className={cn("size-4 text-muted-foreground", selected && "rotate-90")}
          />
        </span>
      </button>

      <p className="mt-1 flex items-start gap-2.5 text-xs text-muted-foreground">
        <FolderIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className="wrap-anywhere">{worktree.path}</span>
      </p>
      {(worktree.description || worktree.isMain) && (
        <p className="mt-1.5 whitespace-pre-line wrap-anywhere text-sm text-foreground/85">
          {worktree.description ?? "Checkout principal del repositorio."}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-end justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {assigned.length === 0 ? (
            <span className="text-xs text-muted-foreground">Sin chats vinculados</span>
          ) : (
            assigned.map((thread) => (
              <Link
                key={thread.id}
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams({ environmentId, threadId: thread.id })}
                onClick={onOpenThread}
                data-worktrees-thread-link
              >
                <MessageSquareIcon aria-hidden className="size-3.5 shrink-0" />
                <span className="min-w-0 wrap-anywhere">{thread.title}</span>
                <span
                  className={cn(
                    "shrink-0 text-2xs",
                    threadRuntimeIsActive(thread.runtime)
                      ? "text-success"
                      : "text-muted-foreground",
                  )}
                >
                  {[thread.runtime?.providerName, activity(thread)].filter(Boolean).join(" · ")}
                </span>
                <ExternalLinkIcon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              </Link>
            ))
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            disabled={!canOpen || worktree.isPrunable}
            onClick={onOpen}
          >
            <ExternalLinkIcon aria-hidden /> Abrir
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={current || worktree.isPrunable || (!canChat && assigned.length === 0)}
            onClick={onSwitch}
          >
            <ArrowLeftRightIcon aria-hidden /> Cambiar
          </Button>
          <Button
            size="xs"
            variant="outline"
            disabled={!canChat || worktree.isPrunable}
            onClick={onChat}
          >
            <MessageSquareIcon aria-hidden /> Chat
          </Button>
          <Menu>
            <MenuTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="outline"
                  aria-label={"Más opciones de " + accessibleName}
                />
              }
            >
              <EllipsisIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem disabled={worktree.isPrunable} onClick={onSelect}>
                {selected ? "Ocultar controles Git" : "Ver Git y cambios"}
              </MenuItem>
              <MenuItem onClick={onCopy}>Copiar ruta</MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </div>
      {selected && !worktree.isPrunable && (
        <WorktreeGit
          environmentId={environmentId}
          projectId={projectId}
          cwd={worktree.path}
          busy={busy}
        />
      )}
    </li>
  );
}

export function ThreadWorktreesControl({
  environmentId,
  threadId,
  projectId,
  cwd,
  isDraft,
  availableEditors,
}: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  projectId: ProjectId | null;
  cwd: string;
  isDraft: boolean;
  availableEditors: readonly EditorId[];
}) {
  const [open, setOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WorktreeFilter>("all");
  const [visibleCount, setVisibleCount] = useState(WORKTREE_PAGE_SIZE);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createPending, setCreatePending] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [baseRef, setBaseRef] = useState("HEAD");
  const [createError, setCreateError] = useState<string | null>(null);
  const panelAnchor = useRef<HTMLElement | null>(null);
  const navigate = useNavigate();
  const openInEditor = useOpenInPreferredEditor(environmentId, availableEditors);
  const startThread = useNewThreadHandler();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const createWorktree = useAtomCommand(vcsEnvironment.createWorktree, { reportFailure: false });
  const canCreate = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const query = useEnvironmentQuery(
    vcsEnvironment.listWorktrees({ environmentId, input: { cwd } }),
  );
  const threads = useThreadShells(open);
  const projects = useProjects();
  const currentPath = checkoutPathKey(query.data?.currentPath);
  const threadsByPath = useMemo(() => {
    const projectRoots = new Map(
      projects
        .filter((project) => project.environmentId === environmentId)
        .map((project) => [project.id, checkoutPathKey(project.workspaceRoot)]),
    );
    const byPath = new Map<string, EnvironmentThreadShell[]>();
    for (const thread of threads) {
      if (thread.environmentId !== environmentId) continue;
      const root = projectRoots.get(thread.projectId);
      const path = thread.worktreePath
        ? checkoutPathKey(thread.worktreePath)
        : thread.id === threadId ||
            (thread.projectId === projectId && root === checkoutPathKey(cwd))
          ? currentPath
          : root;
      if (path == null) continue;
      const assigned = byPath.get(path);
      if (assigned) assigned.push(thread);
      else byPath.set(path, [thread]);
    }
    return byPath;
  }, [currentPath, cwd, environmentId, projectId, projects, threadId, threads]);

  const worktrees = query.data?.worktrees;
  const rows = worktrees
    ?.map((worktree) => {
      const path = checkoutPathKey(worktree.path);
      return {
        worktree,
        current: currentPath !== null && path === currentPath,
        assigned: threadsByPath.get(path ?? "") ?? [],
      };
    })
    .sort((left, right) => Number(right.current) - Number(left.current));
  const availableCount = worktrees?.filter((worktree) => !worktree.isPrunable).length;
  const linkedCount = rows?.reduce((count, row) => count + row.assigned.length, 0) ?? 0;
  const activeCount =
    rows?.reduce(
      (count, row) =>
        count + row.assigned.filter((thread) => threadRuntimeIsActive(thread.runtime)).length,
      0,
    ) ?? 0;
  const searchTerm = search.trim().toLocaleLowerCase();
  const visibleRows = rows?.filter(({ worktree, assigned }) => {
    if (filter === "unavailable" && !worktree.isPrunable) return false;
    if (filter === "linked" && assigned.length === 0) return false;
    if (filter === "active" && !assigned.some((thread) => threadRuntimeIsActive(thread.runtime)))
      return false;
    return (
      !searchTerm ||
      [
        worktreeRef(worktree),
        worktree.path,
        worktree.description ?? "",
        ...assigned.map((thread) => thread.title),
      ].some((value) => value.toLocaleLowerCase().includes(searchTerm))
    );
  });

  async function beginChat(worktree: VcsWorktreeCheckout) {
    const checkoutProject = projects.find(
      (project) =>
        project.environmentId === environmentId &&
        checkoutPathKey(project.workspaceRoot) === checkoutPathKey(worktree.path),
    );
    const destinationProjectId = checkoutProject?.id ?? projectId;
    if (!destinationProjectId) return;
    try {
      await startThread(
        { environmentId, projectId: destinationProjectId },
        {
          branch: worktree.branch,
          worktreePath: checkoutProject ? null : worktree.path,
          envMode: checkoutProject ? "local" : "worktree",
          startFromOrigin: false,
        },
      );
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo abrir un chat.");
    }
  }

  async function submitWorktree(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (createPending || !branchName.trim() || !baseRef.trim()) return;
    setCreateError(null);
    setCreatePending(true);
    try {
      const result = await createWorktree({
        environmentId,
        input: { cwd, refName: baseRef.trim(), newRefName: branchName.trim(), path: null },
      });
      if (result._tag === "Failure") {
        setCreateError(String(squashAtomCommandFailure(result)));
        return;
      }
      setCreating(false);
      setSearch("");
      setFilter("all");
      query.refresh();
    } finally {
      setCreatePending(false);
    }
  }

  async function copyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
    } catch {
      setError("No se pudo copiar la ruta.");
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) query.refresh();
        else {
          setSelectedPath(null);
          setError(null);
        }
      }}
    >
      <PopoverTrigger
        ref={(trigger) => {
          panelAnchor.current =
            trigger?.closest<HTMLElement>("[data-thread-details-card]") ?? trigger;
        }}
        render={<ThreadDetailsControl part="select" data-worktrees-trigger />}
      >
        <LayersIcon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
        <span className={cn("flex-1", THREAD_DETAILS_PANEL_LABEL_CLASS)}>Worktrees</span>
        {availableCount !== undefined && <span data-worktrees-trigger-count>{availableCount}</span>}
      </PopoverTrigger>
      <PopoverPopup
        anchor={panelAnchor}
        side="left"
        align="start"
        sideOffset={12}
        padding="none"
        data-worktrees-popup
      >
        <div data-worktrees-surface>
          <header data-worktrees-header>
            <span data-worktrees-mark>
              <GitBranchIcon aria-hidden className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <PopoverTitle data-worktrees-title>Worktrees</PopoverTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Gestiona tus worktrees de Git y sus conversaciones vinculadas.
              </p>
            </div>
            <Button
              size="sm"
              disabled={!canCreate}
              onClick={() => {
                setBranchName("");
                setBaseRef(rows?.find((row) => row.current)?.worktree.branch ?? "HEAD");
                setCreateError(null);
                setCreating(true);
              }}
            >
              <PlusIcon aria-hidden /> Nuevo worktree
            </Button>
          </header>

          <div data-worktrees-stats aria-label="Resumen de worktrees">
            <span>
              <GitBranchIcon aria-hidden /> {availableCount ?? "–"} worktrees
            </span>
            <span>
              <ActivityIcon aria-hidden /> {activeCount}{" "}
              {activeCount === 1 ? "turno activo" : "turnos activos"}
            </span>
            <span>
              <MessageSquareIcon aria-hidden /> {linkedCount}{" "}
              {linkedCount === 1 ? "chat vinculado" : "chats vinculados"}
            </span>
          </div>

          <div data-worktrees-toolbar>
            <div data-worktrees-search>
              <SearchIcon aria-hidden className="size-4" />
              <Input
                type="search"
                size="sm"
                aria-label="Buscar worktrees"
                placeholder="Buscar por rama, descripción, ruta o chat…"
                value={search}
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  setVisibleCount(WORKTREE_PAGE_SIZE);
                }}
              />
            </div>
            <Menu>
              <MenuTrigger render={<Button size="sm" variant="outline" />}>
                <ListFilterIcon aria-hidden />
                {WORKTREE_FILTERS.find((option) => option.value === filter)?.label}
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuRadioGroup
                  value={filter}
                  onValueChange={(value) => {
                    const picked = WORKTREE_FILTERS.find((option) => option.value === value);
                    if (picked) setFilter(picked.value);
                    setVisibleCount(WORKTREE_PAGE_SIZE);
                  }}
                >
                  {WORKTREE_FILTERS.map((option) => (
                    <MenuRadioItem key={option.value} value={option.value} closeOnClick>
                      {option.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuPopup>
            </Menu>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Actualizar worktrees"
              onClick={query.refresh}
            >
              <RefreshCwIcon aria-hidden />
            </Button>
            <Menu>
              <MenuTrigger
                render={
                  <Button size="icon-sm" variant="outline" aria-label="Opciones de worktrees" />
                }
              >
                <EllipsisIcon aria-hidden />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={() => copyPath(query.data?.currentPath ?? cwd)}>
                  Copiar ruta del checkout actual
                </MenuItem>
                <MenuItem
                  disabled={!search && filter === "all"}
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                    setVisibleCount(WORKTREE_PAGE_SIZE);
                  }}
                >
                  Limpiar búsqueda y filtro
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>

          {(error || query.error) && (
            <p className="text-xs text-destructive" role="alert">
              {error ?? query.error}
            </p>
          )}
          {!query.error && !visibleRows ? (
            <p className="py-4 text-sm text-muted-foreground" role="status">
              Leyendo worktrees…
            </p>
          ) : visibleRows?.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              {worktrees?.length
                ? "No hay worktrees que coincidan."
                : "No se encontraron worktrees."}
            </p>
          ) : (
            visibleRows && (
              <ul className="grid gap-3">
                {visibleRows.slice(0, visibleCount).map(({ worktree, assigned, current }) => {
                  const selected = selectedPath === worktree.path;
                  return (
                    <WorktreeCard
                      key={worktree.path}
                      worktree={worktree}
                      assigned={assigned}
                      environmentId={environmentId}
                      projectId={projectId}
                      current={current}
                      selected={selected}
                      isDraft={isDraft}
                      canOpen={canOperate && availableEditors.length > 0}
                      canChat={canOperate && projectId !== null}
                      onSelect={() => setSelectedPath(selected ? null : worktree.path)}
                      onOpen={async () => {
                        const result = await openInEditor(worktree.path);
                        if (result._tag === "Failure")
                          setError(String(squashAtomCommandFailure(result)));
                      }}
                      onSwitch={() => {
                        const target = assigned[0];
                        if (!target) {
                          void beginChat(worktree);
                          return;
                        }
                        setOpen(false);
                        void navigate({
                          to: "/$environmentId/$threadId",
                          params: buildThreadRouteParams({ environmentId, threadId: target.id }),
                        });
                      }}
                      onChat={() => {
                        void beginChat(worktree);
                      }}
                      onOpenThread={() => setOpen(false)}
                      onCopy={() => {
                        void copyPath(worktree.path);
                      }}
                    />
                  );
                })}
              </ul>
            )
          )}
          {visibleRows && visibleRows.length > visibleCount && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setVisibleCount((count) => count + WORKTREE_PAGE_SIZE)}
            >
              Mostrar más worktrees
            </Button>
          )}

          <Dialog
            open={creating}
            onOpenChange={(next) => {
              if (!createPending) setCreating(next);
            }}
          >
            <DialogPopup>
              <form onSubmit={submitWorktree}>
                <DialogHeader>
                  <DialogTitle>Nuevo worktree</DialogTitle>
                  <DialogDescription>
                    Elige la referencia base y el nombre de la rama nueva.
                  </DialogDescription>
                </DialogHeader>
                <DialogPanel>
                  <div className="grid gap-3">
                    <label className="grid gap-1 text-sm">
                      Rama nueva
                      <Input
                        required
                        value={branchName}
                        onChange={(event) => setBranchName(event.currentTarget.value)}
                        placeholder="feature/mi-cambio"
                      />
                    </label>
                    <label className="grid gap-1 text-sm">
                      Referencia base
                      <Input
                        required
                        value={baseRef}
                        onChange={(event) => setBaseRef(event.currentTarget.value)}
                      />
                    </label>
                    {createError && (
                      <p className="text-xs text-destructive" role="alert">
                        {createError}
                      </p>
                    )}
                  </div>
                </DialogPanel>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={createPending}
                    onClick={() => setCreating(false)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    disabled={createPending || !branchName.trim() || !baseRef.trim()}
                  >
                    {createPending ? "Creando…" : "Crear worktree"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogPopup>
          </Dialog>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
