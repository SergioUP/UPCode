import type { EnvironmentId, OrchestrationV2TurnItem as Item } from "@upcode/contracts";
import { scopeThreadRef } from "@upcode/client-runtime/environment";
import {
  activityDuration,
  activityFacts,
  toolResultSummary,
} from "@upcode/client-runtime/work-log/presentation";
import { formatTokens } from "@upcode/shared/usageFormat";
import { testReport } from "@upcode/shared/testReport";
import { useAtomValue } from "@effect/atom-react";
import {
  ActivityIcon,
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  BrainIcon,
  CheckCircle2Icon,
  CircleXIcon,
  Clock3Icon,
  DatabaseIcon,
  ExternalLinkIcon,
  FilePenLineIcon,
  FlaskConicalIcon,
  FileJsonIcon,
  GlobeIcon,
  ImagesIcon,
  BookOpenIcon,
  FolderSearchIcon,
  SearchIcon,
  PlugIcon,
  ShieldCheckIcon,
  TerminalIcon,
  WorkflowIcon,
  WrenchIcon,
} from "lucide-react";
import { environmentThreadDetails } from "../../state/threads";
import { Popover, PopoverTrigger, PopoverPopup } from "../ui/popover";
import { resolveExternalWebLinkHref } from "./externalLinkContextMenu";
import "./executionActivity.css";

const symbols = {
  command: TerminalIcon,
  mcp: PlugIcon,
  tool: WrenchIcon,
  hook: WorkflowIcon,
  review: ShieldCheckIcon,
  sleep: Clock3Icon,
  image: ImagesIcon,
  patch: FilePenLineIcon,
  search: GlobeIcon,
};

export function ActivityGlyph({ item }: { item: Item }) {
  const actions = item.activity?.actions;
  const action = actions?.length === 1 ? actions[0]?.type : null;
  const Icon = item.activity?.tests
    ? FlaskConicalIcon
    : action === "read"
      ? BookOpenIcon
      : action === "listFiles"
        ? FolderSearchIcon
        : action === "search"
          ? SearchIcon
          : item.activity
            ? symbols[item.activity.kind]
            : item.type === "command_execution"
              ? TerminalIcon
              : item.type === "web_search"
                ? GlobeIcon
                : item.type === "file_change"
                  ? FilePenLineIcon
                  : ActivityIcon;
  return <Icon className="size-4.5" aria-hidden />;
}

export function ActivityBadge({ item }: { item: Item }) {
  const facts = activityFacts(item);
  if (item.type === "command_execution" && item.exitCode != null && !item.activity?.tests)
    facts.unshift("Exit " + item.exitCode);
  if (!facts.length) return null;
  return (
    <span
      className="hidden max-w-[32%] truncate font-mono text-3xs tabular-nums text-muted-foreground @sm:inline"
      aria-label={facts.join(" · ")}
    >
      {facts.slice(0, 3).join(" · ")}
    </span>
  );
}

export function LivePreview({ item }: { item: Item }) {
  const preview = item.activity?.preview;
  if ((!preview && item.activity?.detail !== "Preview limit reached") || item.status !== "running")
    return null;
  return (
    <span
      data-execution-tail=""
      className="block w-full min-w-0 overflow-hidden rounded-md border border-border/60 bg-code px-3 py-2 text-left font-mono text-2xs leading-relaxed text-code-foreground"
      dir="ltr"
    >
      <span className="line-clamp-3 whitespace-pre-wrap break-all">{preview}</span>
      {item.activity?.detail === "Preview limit reached" ? (
        <span className="text-muted-foreground">Preview limit reached</span>
      ) : null}
    </span>
  );
}

function TestResults({ tests }: { tests: NonNullable<NonNullable<Item["activity"]>["tests"]> }) {
  const counts = [
    ["passed", tests.passed, "bg-success"],
    ["failed", tests.failed, "bg-destructive"],
    ["skipped", tests.skipped, "bg-warning"],
  ] as const;
  const sum = counts.reduce((n, [, value]) => n + (value ?? 0), 0);
  return (
    <div className="space-y-2 rounded-md border border-border/70 bg-background/45 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        <FlaskConicalIcon className="size-4 text-info" />
        <strong>Tests</strong>
        {counts.map(([label, count, color]) =>
          count === undefined ? null : (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span className={"size-1.5 rounded-full " + color} />
              {count} {label}
            </span>
          ),
        )}
        {tests.total != null ? (
          <span className="ml-auto text-muted-foreground">{tests.total} total</span>
        ) : null}
      </div>
      {sum > 0 && (tests.total === undefined || tests.total === sum) ? (
        <div aria-hidden className="flex h-1.5 gap-px overflow-hidden rounded-full">
          {counts.map(([label, count, color]) =>
            count ? <span key={label} className={color} style={{ flex: count }} /> : null,
          )}
        </div>
      ) : null}
      {tests.failure ? (
        <div className="break-words font-mono text-destructive-foreground">{tests.failure}</div>
      ) : null}
    </div>
  );
}

export function ActivityDetails({ item }: { item: Item }) {
  const data = item.activity;
  const tests =
    data?.tests ??
    (item.type === "command_execution" && item.output && item.status !== "running"
      ? testReport(item.input, item.output)
      : undefined);
  const title =
    item.type === "command_execution"
      ? "Terminal"
      : item.type === "dynamic_tool"
        ? item.activity && ["review", "sleep", "image", "hook"].includes(item.activity.kind)
          ? item.title
          : item.toolName
        : item.type === "web_search"
          ? "Web search"
          : item.type === "file_change"
            ? "Files"
            : null;
  if (!title) return null;
  const Icon =
    item.status === "failed"
      ? CircleXIcon
      : item.status === "completed"
        ? CheckCircle2Icon
        : ActivityIcon;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          data-execution-title=""
          className="inline-flex min-w-0 items-center gap-2 font-semibold"
        >
          <ActivityGlyph item={item} />
          <span className="truncate">{title}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Icon className="size-3.5" />
          {item.status}
        </span>
        {data?.detail ? (
          <span className="break-all text-muted-foreground">{data.detail}</span>
        ) : null}
        {data?.durationMs != null ? (
          <span className="ml-auto inline-flex items-center gap-1 font-mono tabular-nums">
            <Clock3Icon className="size-3" />
            {activityDuration(data.durationMs)}
          </span>
        ) : null}
      </div>
      {data && (data.source || data.plugin || data.cwd || data.processId) ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 break-all font-mono text-2xs text-muted-foreground">
          {data.source ? <span>{data.source}</span> : null}
          {data.plugin ? <span>{data.plugin}</span> : null}
          {data.readOnlyHint ? <span>Read-only hint</span> : null}
          {data.processId ? <span>Process {data.processId}</span> : null}
          {data.interactions ? <span>{data.interactions} terminal interactions</span> : null}
          {data.cwd ? <span dir="auto">{data.cwd}</span> : null}
        </div>
      ) : null}
      {data?.actions?.map((action, index) =>
        action.type === "unknown" ? null : (
          <div
            key={JSON.stringify([index, action.type, action.path, action.query])}
            className="flex min-w-0 gap-2 text-muted-foreground"
          >
            <span>{action.type === "listFiles" ? "List" : action.type}</span>
            <code className="break-all text-foreground">
              {[action.query, action.path].filter(Boolean).join(" · ")}
            </code>
          </div>
        ),
      )}
      {tests ? <TestResults tests={tests} /> : null}
      <LivePreview item={item} />
    </div>
  );
}

export function StructuredResult({ output }: { output: unknown }) {
  const result = toolResultSummary(output);
  if (!result) return null;
  const href = resolveExternalWebLinkHref(result.url ?? undefined);
  const content = (
    <>
      <FileJsonIcon className="size-4 shrink-0 text-info" />
      <span className="min-w-0 flex-1 break-words">
        {result.number != null ? "#" + result.number + " " : ""}
        {result.title}
      </span>
      {result.status ? (
        <span className="truncate text-muted-foreground">{result.status}</span>
      ) : null}
    </>
  );
  const style = "flex items-center gap-2 rounded-md border border-border/60 bg-background/55 p-2.5";
  return href ? (
    <a className={style + " hover:text-primary"} href={href} target="_blank" rel="noreferrer">
      {content}
      <ExternalLinkIcon className="size-3 shrink-0" />
    </a>
  ) : (
    <div className={style}>{content}</div>
  );
}

function TurnPlan({ item, environmentId }: { item: Item; environmentId: EnvironmentId }) {
  const plan = useAtomValue(
    environmentThreadDetails.threadAtom(scopeThreadRef(environmentId, item.threadId)),
    (thread) =>
      thread?.projection.turnItems.findLast(
        (candidate) =>
          candidate.providerTurnId === item.providerTurnId && candidate.type === "todo_list",
      ),
  );
  if (plan?.type !== "todo_list" || !plan.steps.length) return null;
  const completed = plan.steps.filter((step) => step.status === "completed").length;
  return (
    <details className="border-t border-border pt-2">
      <summary className="cursor-pointer font-medium">
        Plan · {completed}/{plan.steps.length} completed
      </summary>
      {plan.explanation ? <p className="mt-2 text-muted-foreground">{plan.explanation}</p> : null}
      <ol className="mt-2 space-y-2">
        {plan.steps.map((step) => (
          <li key={step.id} className="flex items-start gap-2">
            {step.status === "completed" ? (
              <CheckCircle2Icon
                aria-label="Completed"
                className="mt-0.5 size-3.5 shrink-0 text-success-foreground"
              />
            ) : step.status === "running" ? (
              <ActivityIcon
                aria-label="In progress"
                className="mt-0.5 size-3.5 shrink-0 text-info"
              />
            ) : (
              <Clock3Icon
                aria-label="Pending"
                className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <span className="flex-1 break-words">{step.text}</span>
            {step.durationMs != null ? (
              <span className="font-mono text-3xs">{activityDuration(step.durationMs)}</span>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

export function TurnUsage({
  item,
  environmentId,
  live = false,
}: {
  item: Item;
  environmentId: EnvironmentId;
  live?: boolean;
}) {
  const turn = useAtomValue(
    environmentThreadDetails.threadAtom(scopeThreadRef(environmentId, item.threadId)),
    (thread) =>
      thread?.projection.providerTurns.find((candidate) => candidate.id === item.providerTurnId),
  );
  const diff = turn?.diffSummary;
  const usage = turn?.turnTokenUsage;
  const context = turn?.tokenUsage;
  if (live && turn?.waitingFor)
    return <span className="text-xs text-warning-foreground">Waiting for {turn.waitingFor}</span>;
  const complete = usage?.usageStatus === "complete";
  const label = complete
    ? formatTokens(usage.inputTokens + usage.outputTokens) + " tokens"
    : context
      ? formatTokens(context.usedTokens) + " context"
      : usage?.usageStatus === "partial"
        ? "Partial usage"
        : diff
          ? diff.files + " changed"
          : null;
  if (!label) return null;
  const stats = [
    [ArrowDownToLineIcon, "Input", usage ? usage.inputTokens : context?.inputTokens],
    [DatabaseIcon, "Cached input", usage ? usage.cachedInputTokens : context?.cachedInputTokens],
    [ArrowUpFromLineIcon, "Output", usage ? usage.outputTokens : context?.outputTokens],
    [BrainIcon, "Reasoning", usage ? usage.reasoningTokens : context?.reasoningOutputTokens],
  ] as const;
  return (
    <Popover>
      <PopoverTrigger
        aria-label={(usage || context ? "Token usage · " : "Turn changes · ") + label}
        render={
          <button
            type="button"
            className="flex shrink-0 cursor-pointer items-center gap-1 text-2xs tabular-nums text-muted-foreground hover:text-foreground"
          />
        }
      >
        {diff && live ? (
          <span className="flex gap-1">
            <span className="text-success-foreground">+{diff.additions}</span>
            <span className="text-destructive-foreground">−{diff.deletions}</span>
          </span>
        ) : (
          <ActivityIcon className="size-3.5" />
        )}
        {label}
      </PopoverTrigger>
      <PopoverPopup side="top" width="sm">
        <div className="space-y-2 text-xs">
          {diff ? (
            <div className="flex items-center gap-2">
              <FilePenLineIcon className="size-3.5" />
              {diff.files} {diff.files === 1 ? "file" : "files"} in turn
              <span className="ml-auto text-success-foreground">+{diff.additions}</span>
              <span className="text-destructive-foreground">−{diff.deletions}</span>
            </div>
          ) : null}
          {usage || context ? (
            <strong>{usage ? "Main agent · " + usage.usageStatus : "Latest context report"}</strong>
          ) : null}
          {stats.map(([Glyph, name, value]) =>
            value == null ? null : (
              <div key={name} className="flex items-center gap-2">
                <Glyph className="size-3.5 text-muted-foreground" />
                {name}
                <span className="ml-auto font-mono">{value.toLocaleString()}</span>
              </div>
            ),
          )}
          {context ? (
            <div className="space-y-1 border-t border-border pt-2">
              <div>
                Context · {context.usedTokens.toLocaleString()}
                {context.maxTokens ? " / " + context.maxTokens.toLocaleString() : ""}
              </div>
              {context.maxTokens && context.maxTokens > 0 ? (
                <progress
                  className="h-1.5 w-full accent-primary"
                  aria-label="Context used"
                  max={context.maxTokens}
                  value={context.usedTokens}
                />
              ) : null}
            </div>
          ) : null}
          <TurnPlan item={item} environmentId={environmentId} />
          {usage || context ? (
            <p className="text-2xs text-muted-foreground">
              Cached input and reasoning are included in input and output respectively.
              {usage?.hasSubagents ? " Subagent usage is separate." : ""}
            </p>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

export function GroupActivity({
  count,
  kinds,
  failures,
}: {
  count: number;
  kinds: readonly string[] | undefined;
  failures: number | undefined;
}) {
  const glyphs: Record<string, typeof ActivityIcon> = {
    ...symbols,
    reasoning: BrainIcon,
    command_execution: TerminalIcon,
    dynamic_tool: WrenchIcon,
    file_change: FilePenLineIcon,
    file_search: FilePenLineIcon,
    web_search: GlobeIcon,
  };
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-2xs tabular-nums text-muted-foreground">
      {failures ? (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <CircleXIcon className="size-3" />
          {failures} failed
        </span>
      ) : null}
      <span className="hidden items-center gap-1 @sm:flex">
        {kinds?.map((kind) => {
          const Glyph = glyphs[kind] ?? ActivityIcon;
          return (
            <span key={kind} data-execution-kind={kind} aria-label={kind.replaceAll("_", " ")}>
              <Glyph className="size-3.5" />
            </span>
          );
        })}
      </span>
      {count > 1 ? (
        <span className="rounded-md border border-border/70 px-1.5 font-mono">{count}</span>
      ) : null}
    </span>
  );
}
