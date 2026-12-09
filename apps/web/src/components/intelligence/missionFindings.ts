import {
  IntelligenceFinding,
  type MessageId,
  type OrchestrationV2ThreadProjection,
  type ScheduledTaskId,
} from "@upcode/contracts";
import * as Schema from "effect/Schema";

const decodeFindings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(IntelligenceFinding).check(Schema.isMaxLength(3))),
);

type ReportProjection = {
  readonly messages: readonly Pick<
    OrchestrationV2ThreadProjection["messages"][number],
    "id" | "role" | "scheduledTaskId" | "runId" | "streaming" | "text"
  >[];
  readonly runs: readonly Pick<
    OrchestrationV2ThreadProjection["runs"][number],
    "id" | "userMessageId" | "status" | "completedAt"
  >[];
};

export function readMissionFindings(
  projection: ReportProjection,
  missionId: ScheduledTaskId,
  messageId: MessageId,
) {
  const missionMessage = projection.messages.find((message) => message.id === messageId);
  if (missionMessage?.role !== "user" || missionMessage.scheduledTaskId !== missionId) return null;
  const run = projection.runs.find((entry) => entry.userMessageId === messageId);
  if (!run || run.status !== "completed" || !run.completedAt) return null;

  const response = projection.messages.findLast(
    (message) => message.role === "assistant" && message.runId === run.id && !message.streaming,
  );
  const block = response?.text
    .slice(-4_160)
    .trimEnd()
    .match(/(?:^|\n)```intelligence-findings[ \t]*\r?\n([\s\S]*?)\r?\n```$/u)?.[1];
  if (!block || block.length > 4_096) return null;
  const findings = decodeFindings(block);
  return findings._tag === "Some"
    ? { findings: findings.value, completedAt: run.completedAt }
    : null;
}
