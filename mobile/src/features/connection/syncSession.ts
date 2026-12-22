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
});
export type Session = typeof Session.Type;

const originKey = "upcode.sync.origin";
let lastOrigin = "";
const listeners = new Set<() => void>();
let current: Session | null | undefined;
function publish(value: Session | null) {
  if (value) lastOrigin = value.origin;
  current = value;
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
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function useSyncAuth(_options?: { treatPendingAsSignedOut: boolean }) {
  const session = useSyncExternalStore(subscribe, () => current);
  return {
    lastOrigin,
    isLoaded: session !== undefined,
    isSignedIn: !!session && session.expires > Date.now(),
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
