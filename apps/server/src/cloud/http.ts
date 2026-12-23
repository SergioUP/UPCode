import {
  AuthRelayWriteScope,
  EnvironmentHttpApi,
  EnvironmentHttpBadRequestError,
  EnvironmentHttpForbiddenError,
} from "@upcode/contracts";
import * as Effect from "effect/Effect";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import { requireEnvironmentScope } from "../auth/http.ts";
import { UpcodeSync } from "./UpcodeSync.ts";

// Older clients can still call the original contract. Never consume a stored
// Connect credential or start a managed tunnel in response.
const disabled = () =>
  Effect.fail(
    new EnvironmentHttpForbiddenError({
      message: "UPCode Connect is disabled. Use UPCode Sync.",
    }),
  );

export const layer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "connect",
  Effect.fnUntraced(function* (handlers) {
    const sync = yield* UpcodeSync;
    return handlers
      .handle("syncStatus", () =>
        requireEnvironmentScope(AuthRelayWriteScope).pipe(Effect.andThen(sync.status)),
      )
      .handle("syncConfigure", ({ payload }) =>
        requireEnvironmentScope(AuthRelayWriteScope).pipe(
          Effect.andThen(
            sync.configure(payload).pipe(
              Effect.mapError(
                () =>
                  new EnvironmentHttpBadRequestError({
                    message: "Check the Sync server and account.",
                  }),
              ),
            ),
          ),
        ),
      )
      .handle("linkProof", disabled)
      .handle("relayConfig", disabled)
      .handle("linkState", disabled)
      .handle("unlink", disabled)
      .handle("preferences", disabled)
      .handle("health", disabled)
      .handle("mintCredential", disabled)
      .handle("upcodeMintCredential", disabled);
  }),
);
