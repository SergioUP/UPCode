import { AsyncResult, Atom } from "effect/reactivity";

import { environmentPresentations } from "./presentation";
import { serverEnvironment } from "./server";

export const intelligenceMissionsAtom = Atom.make((get) =>
  [...get(environmentPresentations.presentationsAtom)].flatMap(([environmentId, environment]) => {
    if (
      environment.connection.phase !== "connected" ||
      environment.serverConfig?.environment.capabilities.intelligenceMissions !== true
    )
      return [];
    const result = AsyncResult.value(
      get(serverEnvironment.scheduledTasksLive({ environmentId, input: {} })),
    );
    return result._tag === "Some"
      ? result.value.tasks
          .filter((mission) => mission.intelligenceMission)
          .map((mission) => ({ environmentId, mission }))
      : [];
  }),
);

export const recentMissionDispatchesAtom = Atom.make((get) =>
  get(intelligenceMissionsAtom)
    .flatMap(({ environmentId, mission }) =>
      (mission.missionDispatches ?? []).map((dispatch) => ({ environmentId, mission, dispatch })),
    )
    .sort((left, right) => right.dispatch.dispatchedAt.localeCompare(left.dispatch.dispatchedAt))
    .slice(0, 12),
);
