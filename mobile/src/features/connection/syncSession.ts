import * as SecureStore from "expo-secure-store";
import * as Schema from "effect/Schema";
import { EnvironmentId } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

const key = "upcode.sync.session";
export const Login = Schema.Struct({ token: Schema.String, expires: Schema.Number });
const Session = Schema.Struct({
  ...Login.fields,
  origin: Schema.String,
  email: Schema.String,
  ids: Schema.Array(EnvironmentId),
  labels: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  access: Schema.optional(Schema.Struct({ clientId: Schema.String, clientSecret: Schema.String })),
});
export type Session = typeof Session.Type;

const originKey = "upcode.sync.origin";
let lastOrigin = "";
const listeners = new Set<() => void>();
let current: Session | null | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let snapshot: { session: Session | null | undefined; isSignedIn: boolean } = {
  session: undefined,
  isSignedIn: false,
};
function publish(value: Session | null) {
  if (value) lastOrigin = value.origin;
  current = value;
  clearTimeout(expiryTimer);
  const remaining = value ? value.expires - Date.now() : 0;
  snapshot = { session: value, isSignedIn: remaining > 0 };
  // A 30-day session outlasts the signed 32-bit timer interval.
  if (remaining > 0)
    expiryTimer = setTimeout(() => publish(value), Math.min(remaining, 2_147_483_647));
  for (const listener of listeners) listener();
}
const decodeSaved = Schema.decodeUnknownSync(Schema.fromJsonString(Session));
const restore = Promise.all([
  SecureStore.getItemAsync(key),
  SecureStore.getItemAsync(originKey).catch(() => null),
])
  .then(([raw, previous]) => {
    lastOrigin = previous ?? "";
    publish(raw ? decodeSaved(raw) : null);
  })
  .catch(() => publish(null));
export async function restoredSession() {
  await restore;
  return current;
}
export function currentSession() {
  return current;
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function useSyncAuth(_options?: { treatPendingAsSignedOut: boolean }) {
  const { session, isSignedIn } = useSyncExternalStore(subscribe, () => snapshot);
  return {
    lastOrigin,
    isLoaded: session !== undefined,
    isSignedIn,
    session,
  };
}
export async function saveSession(next: Session | null) {
  await restore;
  if (next) {
    await SecureStore.setItemAsync(key, JSON.stringify(next));
    await SecureStore.setItemAsync(originKey, next.origin).catch(() => undefined);
  } else await SecureStore.deleteItemAsync(key);
  publish(next);
}
