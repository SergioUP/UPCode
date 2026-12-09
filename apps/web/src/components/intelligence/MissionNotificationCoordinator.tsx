import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, RunId, ScheduledTask } from "@upcode/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { useEffect, useState } from "react";

import { useThreadShell } from "../../state/entities";
import { recentMissionDispatchesAtom } from "../../state/intelligenceActivity";
import { recordNotifications } from "../../state/notificationInbox";
import { useEnvironmentThread } from "../../state/threads";
import { readMissionFindings } from "./missionFindings";

export function MissionNotificationCoordinator() {
  const dispatches = useAtomValue(recentMissionDispatchesAtom);
  return dispatches.map((entry) => (
    <MissionDispatchNotification
      key={`${entry.environmentId}:${entry.dispatch.messageId}`}
      {...entry}
    />
  ));
}

function MissionDispatchNotification({
  environmentId,
  mission,
  dispatch,
}: {
  readonly environmentId: EnvironmentId;
  readonly mission: ScheduledTask;
  readonly dispatch: NonNullable<ScheduledTask["missionDispatches"]>[number];
}) {
  const [checkedRun, setCheckedRun] = useState<RunId | "collected" | null>(null);
  const { threadId, messageId, dispatchedAt } = dispatch;
  const shell = useThreadShell(checkedRun === "collected" ? null : { environmentId, threadId });
  const latestRun = shell?.latestRun;
  const candidateRun =
    latestRun?.completedAt != null &&
    latestRun.runId !== checkedRun &&
    Date.parse(latestRun.completedAt) >= Date.parse(dispatchedAt)
      ? latestRun.runId
      : null;
  // Open the bounded detail stream only after a run ends, and release it after
  // reading its result. Watching a mission needn't stream its running transcript.
  const detail = useEnvironmentThread(
    candidateRun ? environmentId : null,
    candidateRun ? threadId : null,
  );

  useEffect(() => {
    if (candidateRun === null || detail.status !== "live" || Option.isNone(detail.data)) return;
    const projection = detail.data.value;
    const run = projection.runs.find((entry) => entry.userMessageId === messageId);
    if (run && !run.completedAt) return;
    if (!run && !projection.runs.some((entry) => entry.id === candidateRun && entry.completedAt))
      return;
    const report = readMissionFindings(projection, mission.id, messageId);
    if (report) {
      const { completedAt } = report;
      recordNotifications(
        report.findings.map((finding, index) => ({
          id: `mission:${environmentId}:${messageId}:${index}`,
          source: "intelligence",
          level: "info",
          title: finding.title,
          description: finding.summary,
          context: mission.title,
          threadRef: { environmentId, threadId },
          createdAt: DateTime.toEpochMillis(completedAt),
        })),
      );
    }
    // oxlint-disable-next-line react/set-state-in-effect -- Release the detail stream after reading its terminal snapshot.
    setCheckedRun(run ? "collected" : candidateRun);
  }, [candidateRun, detail, environmentId, messageId, mission.id, mission.title, threadId]);

  return null;
}
