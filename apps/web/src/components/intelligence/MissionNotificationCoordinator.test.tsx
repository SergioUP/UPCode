import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { act } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  completedAt: null as string | null,
  projection: null as unknown,
  record: vi.fn(),
}));

vi.mock("../../state/intelligenceActivity", () => ({ recentMissionDispatchesAtom: {} }));
vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => [
    {
      environmentId: "env-a",
      mission: { id: "mission-a", title: "DevOps radar" },
      dispatch: {
        threadId: "thread-a",
        messageId: "prompt-a",
        dispatchedAt: "2026-12-09T15:00:00Z",
      },
    },
  ],
}));
vi.mock("../../state/entities", () => ({
  useThreadShell: (ref: unknown) =>
    ref
      ? {
          latestRun: { runId: "run-a", completedAt: state.completedAt },
        }
      : null,
}));
vi.mock("../../state/threads", () => ({
  useEnvironmentThread: (_environmentId: string | null, threadId: string | null) => ({
    status: "live",
    data: threadId ? Option.fromNullishOr(state.projection) : Option.none(),
  }),
}));
vi.mock("../../state/notificationInbox", () => ({ recordNotifications: state.record }));

import { MissionNotificationCoordinator } from "./MissionNotificationCoordinator";

let renderer: ReactTestRenderer | undefined;

async function render() {
  await act(() => {
    if (renderer) renderer.update(<MissionNotificationCoordinator />);
    else renderer = create(<MissionNotificationCoordinator />);
  });
}

beforeEach(() => {
  state.completedAt = null;
  state.projection = null;
  state.record.mockClear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
  await act(() => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe("mission notifications", () => {
  it.each([true, false])(
    "waits for the completed detail and only announces a finding (report=%s)",
    async (hasFinding) => {
      const finding = { title: "PR merged", summary: "The checkout update is in main." };
      const projection = {
        messages: [
          { id: "prompt-a", role: "user", scheduledTaskId: "mission-a" },
          {
            role: "assistant",
            runId: "run-a",
            streaming: false,
            text: hasFinding
              ? `\`\`\`intelligence-findings\n${JSON.stringify([finding])}\n\`\`\``
              : "Nothing to report.",
          },
        ],
        runs: [{ id: "run-a", userMessageId: "prompt-a", status: "running", completedAt: null }],
      };
      state.projection = projection;
      await render();

      state.completedAt = "2026-12-09T15:01:00Z";
      await render();
      expect(state.record).not.toHaveBeenCalled();

      state.projection = {
        ...projection,
        runs: [
          {
            ...projection.runs[0],
            status: "completed",
            completedAt: DateTime.makeUnsafe(state.completedAt),
          },
        ],
      };
      await render();
      await render();

      expect(state.record).toHaveBeenCalledTimes(hasFinding ? 1 : 0);
      if (hasFinding)
        expect(state.record).toHaveBeenCalledWith([
          expect.objectContaining({
            source: "intelligence",
            title: finding.title,
            description: finding.summary,
            context: "DevOps radar",
            threadRef: { environmentId: "env-a", threadId: "thread-a" },
          }),
        ]);
    },
  );
});
