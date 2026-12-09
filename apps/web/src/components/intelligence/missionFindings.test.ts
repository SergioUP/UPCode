import { MessageId, RunId, ScheduledTaskId } from "@upcode/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { readMissionFindings } from "./missionFindings";

const missionId = ScheduledTaskId.make("mission");
const previousMessageId = MessageId.make("previous-message");
const nextMessageId = MessageId.make("next-message");
const previousRunId = RunId.make("previous-run");
const nextRunId = RunId.make("next-run");
const completedAt = DateTime.makeUnsafe("2026-12-09T15:00:00Z");
const finding = { title: "Check failed", summary: "The release pipeline is blocked." };

function projection(text: string): Parameters<typeof readMissionFindings>[0] {
  return {
    messages: [
      {
        id: previousMessageId,
        role: "user",
        scheduledTaskId: missionId,
        runId: previousRunId,
        streaming: false,
        text: "",
      },
      {
        id: MessageId.make("report"),
        role: "assistant",
        runId: previousRunId,
        streaming: false,
        text,
      },
      {
        id: nextMessageId,
        role: "user",
        scheduledTaskId: missionId,
        runId: nextRunId,
        streaming: false,
        text: "",
      },
    ],
    runs: [
      { id: previousRunId, userMessageId: previousMessageId, status: "completed", completedAt },
      { id: nextRunId, userMessageId: nextMessageId, status: "running", completedAt: null },
    ],
  };
}

describe("Intelligence discoveries", () => {
  it("keeps a completed report visible while a newer run is active", () => {
    const report = projection(
      [
        "Evidence above.",
        "",
        "```intelligence-findings",
        JSON.stringify([finding]),
        "```",
        "",
      ].join("\n"),
    );
    expect(readMissionFindings(report, missionId, previousMessageId)).toEqual({
      findings: [finding],
      completedAt,
    });
    expect(readMissionFindings(report, missionId, nextMessageId)).toBeNull();
    expect(
      readMissionFindings(report, ScheduledTaskId.make("other-mission"), previousMessageId),
    ).toBeNull();
  });

  it("ignores plain conversation and malformed reports", () => {
    expect(
      readMissionFindings(projection("Nothing new."), missionId, previousMessageId),
    ).toBeNull();
    expect(
      readMissionFindings(
        projection("```intelligence-findings\n[{}]\n```"),
        missionId,
        previousMessageId,
      ),
    ).toBeNull();
  });
});
