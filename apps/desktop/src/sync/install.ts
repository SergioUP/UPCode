import * as Effect from "effect/Effect";
import { SyncCommand, SyncStatus } from "@upcode/contracts";
import { webContents } from "electron";
import { DesktopEnvironment } from "../app/DesktopEnvironment.ts";
import { DesktopIpc, makeIpcMethod } from "../ipc/DesktopIpc.ts";
import { UPCODE_SYNC, UPCODE_SYNC_CHANGED } from "../ipc/channels.ts";
import { SyncService } from "./service.ts";

export const installSync = Effect.fn("desktop.sync.install")(function* () {
  const env = yield* DesktopEnvironment;
  const ipc = yield* DesktopIpc;
  const listeners = new Set<number>();
  const service = new SyncService(env.stateDir, () => {
    for (const id of listeners) {
      const target = webContents.fromId(id);
      if (!target || target.isDestroyed()) listeners.delete(id);
      else target.send(UPCODE_SYNC_CHANGED);
    }
  });
  yield* Effect.addFinalizer(() => Effect.sync(() => service.close()));
  yield* ipc.handle(
    makeIpcMethod({
      channel: UPCODE_SYNC,
      payload: SyncCommand,
      result: SyncStatus,
      handler: (command, event) =>
        Effect.sync(() => {
          if (event) listeners.add(event.sender.id);
          return service.run(command);
        }),
    }),
  );
});
