import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { ScopedProjectRef } from "@upcode/contracts";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  Code2Icon,
  FolderSearchIcon,
  RadarIcon,
  SearchIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { useThreadShellsForProjectRefs } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { intelligenceMissionsAtom } from "../../state/intelligenceActivity";
import { UpMark } from "../UpMark";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";

const STARTERS = [
  {
    label: "Analyze repository",
    prompt: "Analyze this repository. Summarize its architecture and where to start.",
    icon: FolderSearchIcon,
  },
  {
    label: "Build a feature",
    prompt:
      "Help me plan and implement a feature in this project. Ask me what outcome I want first.",
    icon: Code2Icon,
  },
  {
    label: "Investigate an issue",
    prompt:
      "Help me investigate an issue in this project. Ask me for the symptoms and how to reproduce it.",
    icon: SearchIcon,
  },
  {
    label: "Review changes",
    prompt:
      "Review the current changes in this repository. Prioritize bugs, regressions, and missing checks.",
    icon: PullRequestGlyph.pullRequest,
  },
] as const;

function welcomeGreeting(hour: number) {
  if (hour < 12) return "Good morning";
  return hour < 18 ? "Good afternoon" : "Good evening";
}

// Decorative content can leave independently of the compositor and its focus.
export function StudioWelcomePresence({
  active,
  animate,
  className,
  children,
}: {
  readonly active: boolean;
  readonly animate: boolean;
  readonly className: string;
  readonly children: ReactNode;
}) {
  const [present, setPresent] = useState(active);
  if (active && !present) setPresent(true);
  useEffect(() => {
    if (active || !present) return;
    const duration = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 210 : 0;
    const timeout = window.setTimeout(() => setPresent(false), duration);
    return () => window.clearTimeout(timeout);
  }, [active, animate, present]);

  if (!present || (!active && !animate)) return null;
  return (
    <div
      className={className}
      data-studio-welcome-presence={active ? "enter" : "leave"}
      inert={!active}
      aria-hidden={!active || undefined}
    >
      {children}
    </div>
  );
}

export function StudioWelcomeHeading({
  children,
  theme,
}: {
  readonly children: ReactNode;
  readonly theme: string;
}) {
  const [greeting] = useState(() => welcomeGreeting(new Date().getHours()));
  return (
    <div
      data-studio-welcome={theme}
      className="relative mx-auto grid max-w-xl justify-items-center gap-2 px-4 text-center"
    >
      <div
        data-studio-ornament
        className="relative grid size-14 place-items-center sm:size-17"
        aria-hidden="true"
      >
        <span data-studio-welcome-orbit />
        <span data-studio-welcome-orbit />
        <span data-studio-welcome-mark>
          <UpMark className="text-xl" />
        </span>
      </div>
      <p className="text-sm font-medium text-foreground/87 sm:text-base">{greeting}</p>
      {children}
    </div>
  );
}

export function StudioWelcomeActions({
  project,
  theme,
  onPrompt,
}: {
  readonly project: ScopedProjectRef | null;
  readonly theme: string;
  readonly onPrompt: (prompt: string) => void;
}) {
  const refs = useMemo(() => (project ? [project] : []), [project]);
  const threads = useThreadShellsForProjectRefs(refs);
  const missions = useAtomValue(intelligenceMissionsAtom);
  const { environments } = useEnvironments();
  const environmentOnline =
    project !== null &&
    environments.some(
      (item) =>
        item.environmentId === project.environmentId && item.connection.phase === "connected",
    );
  const activeMissions = missions.filter(
    ({ environmentId, mission }) =>
      environmentId === project?.environmentId &&
      mission.enabled &&
      mission.projectId === project.projectId,
  ).length;
  const sorted = useMemo(
    () =>
      threads
        .filter(
          (thread) =>
            thread.archivedAt === null && thread.lineage.relationshipToParent !== "subagent",
        )
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)),
    [threads],
  );
  const attention = sorted.find(
    (thread) => thread.hasPendingApprovals || thread.hasPendingUserInput,
  );
  const recent = sorted.filter((thread) => thread.id !== attention?.id).slice(0, 3);
  const activeRuns = sorted.filter((thread) => thread.latestRun?.status === "running").length;

  return (
    <div className="mx-auto grid max-w-xl gap-2 px-2 pt-3 sm:px-3" data-studio-welcome-actions>
      {theme === "nexus" && (environmentOnline || activeRuns > 0) ? (
        <p className="flex flex-wrap items-center justify-center gap-2 text-2xs text-muted-foreground">
          {environmentOnline ? (
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
              Environment online
            </span>
          ) : null}
          {activeRuns > 0 ? (
            <span>
              {activeRuns} {activeRuns === 1 ? "run" : "runs"} in progress
            </span>
          ) : null}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-center gap-1.5">
        {STARTERS.map(({ label, prompt, icon: Icon }) => (
          <button
            type="button"
            key={label}
            onClick={() => onPrompt(prompt)}
            data-studio-interactive
            className="inline-flex items-center gap-1.5 rounded-lg border border-border/75 bg-card/80 px-2.5 py-1.5 text-xs text-foreground outline-none hover:border-ring/50 hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-safe:transition-colors"
          >
            <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {recent.length > 0 || attention || activeMissions > 0 ? (
        <div className="flex min-w-0 flex-wrap justify-center gap-1.5" data-studio-welcome-recent>
          {attention ? (
            <Link
              to="/$environmentId/$threadId"
              params={{ environmentId: attention.environmentId, threadId: attention.id }}
              className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-xs text-warning-foreground outline-none hover:bg-warning/20 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <ShieldCheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">
                {attention.hasPendingApprovals ? "Approval needed" : "Input needed"} ·{" "}
                {attention.title}
              </span>
            </Link>
          ) : null}
          {recent.map((thread) => (
            <Link
              key={thread.id}
              to="/$environmentId/$threadId"
              params={{ environmentId: thread.environmentId, threadId: thread.id }}
              className="inline-flex max-w-40 items-center gap-1 rounded-md bg-muted/75 px-2 py-1 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <ArchiveIcon aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{thread.title}</span>
            </Link>
          ))}
          {activeMissions > 0 ? (
            <Link
              to="/intelligence"
              className="inline-flex items-center gap-1.5 rounded-md bg-muted/75 px-2 py-1 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <RadarIcon aria-hidden="true" className="size-3.5" />
              {activeMissions} active {activeMissions === 1 ? "mission" : "missions"}
              <ArrowUpRightIcon aria-hidden="true" className="size-3" />
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
