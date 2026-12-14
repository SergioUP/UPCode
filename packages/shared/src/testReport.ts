import type { OrchestrationV2TurnItem } from "@upcode/contracts";
type Activity = NonNullable<OrchestrationV2TurnItem["activity"]>;

/** Only accept a runner's summary line, never infer test outcomes from exit status. */
export function testReport(command: string, output: string): Activity["tests"] {
  if (!/\b(?:vitest|jest|pytest|test|node --test)\b/u.test(command)) return;
  // oxlint-disable-next-line no-control-regex -- Test reporters wrap counts in ANSI colors.
  const text = output.slice(-32768).replace(/\u001b\[[\d;]*m/gu, "");
  const summaries = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) =>
      /^Tests(?:\s*:|\s+\d)|^test result: (?:ok|FAILED)\.|^(?:Passed!|Failed!)\s+-\s+Failed:|^=*\s*\d+ (?:failed|passed|skipped|errors?)\b.* in [\d.]+s/u.test(
        line,
      ),
    );
  // A workspace or cargo invocation can print unrelated suite summaries.
  if (summaries.length !== 1) return;
  const summary = summaries[0]!;
  const counts: Record<string, number> = {};
  for (const match of summary.matchAll(
    /(\d+)\s+(passed|failed|skipped|ignored|total)\b|\b(Passed|Failed|Skipped|Total):\s*(\d+)/giu,
  )) {
    const count = Number(match[1] ?? match[4]);
    if (!Number.isSafeInteger(count)) return;
    const label = (match[2] ?? match[3])!.toLowerCase();
    counts[label === "ignored" ? "skipped" : label] = count;
  }
  const total = summary.match(/\((\d+)\)\s*$/u)?.[1];
  if (total && Number.isSafeInteger(Number(total))) counts.total = Number(total);
  if (counts.passed === undefined && counts.failed === undefined && counts.skipped === undefined)
    return;
  const failure = counts.failed
    ? text.match(/^\s*(?:FAIL(?:ED)?\s+|[×✗❯●]\s+)[^\n]{1,200}/mu)?.[0]?.trim()
    : undefined;
  return { ...counts, ...(failure ? { failure } : {}) };
}
