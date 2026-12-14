import * as NodeUtil from "node:util";
import { testReport } from "@upcode/shared/testReport";
import type { OrchestrationV2TurnItem } from "@upcode/contracts";
import type * as Codex from "effect-codex-app-server/schema";

type Activity = NonNullable<OrchestrationV2TurnItem["activity"]>;
type Item = Codex.V2ItemCompletedNotification__ThreadItem;

export function plainTail(value: string) {
  return NodeUtil.stripVTControlCharacters(value.slice(-2048)).replace(/\r(?!\n)/gu, "\n");
}

export function commandActivity(item: Extract<Item, { type: "commandExecution" }>): Activity {
  const tests =
    item.status !== "inProgress" && item.aggregatedOutput
      ? testReport(item.command, item.aggregatedOutput)
      : undefined;
  return {
    kind: "command",
    cwd: item.cwd,
    source: item.source,
    processId: item.processId ?? undefined,
    durationMs: item.durationMs != null && item.durationMs >= 0 ? item.durationMs : undefined,
    plugin: item.pluginId ?? undefined,
    detail: item.scriptPath ?? undefined,
    actions: item.commandActions.slice(0, 16).map((action) => ({
      type: action.type,
      path: action.type !== "unknown" ? action.path?.slice(0, 512) : undefined,
      query: action.type === "search" ? action.query?.slice(0, 256) : undefined,
    })),
    tests,
  };
}

export function webSources(results: readonly unknown[] | null | undefined) {
  const sources = [];
  const seen = new Set<string>();
  for (const result of results ?? []) {
    if (
      !result ||
      typeof result !== "object" ||
      !("url" in result) ||
      typeof result.url !== "string" ||
      result.url.length > 2048
    )
      continue;
    const url = URL.parse(result.url);
    if (
      !url ||
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      seen.has(url.href)
    )
      continue;
    seen.add(url.href);
    sources.push({
      url: url.href,
      title:
        "title" in result && typeof result.title === "string"
          ? result.title.slice(0, 180)
          : undefined,
      snippet:
        "snippet" in result && typeof result.snippet === "string"
          ? result.snippet.slice(0, 320)
          : undefined,
    });
    if (sources.length === 50) break;
  }
  return sources;
}

export function patchDetails(
  changes: Extract<Item, { type: "fileChange" }>["changes"],
  applied: boolean,
) {
  let additions = 0,
    deletions = 0;
  let counted = applied;
  const files = changes.map(({ kind, path, diff }) => {
    const moved = kind.type === "update" ? kind.move_path?.trim() : undefined;
    const file = {
      operation: kind.type,
      path: moved || path,
      ...(moved ? { oldPath: path } : {}),
      diff,
    };
    if (!applied) return file;
    let plus = 0,
      minus = 0;
    if (kind.type === "update") {
      if (!/^@@ /mu.test(diff)) {
        counted = false;
        return file;
      }
      let inHunk = false;
      for (const line of diff.split("\n")) {
        if (line.startsWith("@@ ")) inHunk = true;
        else if (inHunk && line.startsWith("+")) plus++;
        else if (inHunk && line.startsWith("-")) minus++;
      }
    } else {
      const lines = (diff.match(/\n/gu)?.length ?? 0) + (diff && !diff.endsWith("\n") ? 1 : 0);
      if (kind.type === "add") plus = lines;
      else minus = lines;
    }
    additions += plus;
    deletions += minus;
    return { ...file, additions: plus, deletions: minus };
  });
  return { changes: files, ...(counted ? { additions, deletions } : {}) };
}

/** Turn diffs are replacement snapshots. Skip oversized or unrecognized patches. */
export function turnDiffSummary(diff: string) {
  if (!diff || diff.length > 2_000_000) return undefined;
  let files = 0,
    additions = 0,
    deletions = 0,
    inHunk = false;
  for (const [line] of diff.matchAll(/^.+$/gm)) {
    if (line.startsWith("diff --git ")) {
      files++;
      inHunk = false;
    } else if (line.startsWith("@@ ")) inHunk = true;
    else if (inHunk && line.startsWith("+")) additions++;
    else if (inHunk && line.startsWith("-")) deletions++;
  }
  return files > 0 ? { files, additions, deletions } : undefined;
}
