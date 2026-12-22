import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Socket from "effect/socket/Socket";
import { currentSession, restoredSession } from "./syncSession";
import { accessHeaders, routeAccess } from "./syncAccess";

export function syncAssetHeaders(url: string) {
  return accessHeaders(routeAccess(url, currentSession()));
}

export const syncFetch: typeof fetch = async (input, init) => {
  const url = typeof input === "string" ? input : "url" in input ? input.url : input.toString();
  const access = routeAccess(url, await restoredSession());
  if (!access) return fetch(input, init);
  const headers = new Headers(
    init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : undefined),
  );
  for (const [name, value] of Object.entries(accessHeaders(access))) headers.set(name, value);
  return fetch(input, { ...init, headers, redirect: "error", credentials: "omit" });
};

// The optimized iOS socket does not accept headers. Use RN's native constructor only for Access.
export const syncSockets = Layer.effect(
  Socket.WebSocketConstructor,
  Effect.map(Socket.WebSocketConstructor, (original) => (url, options) => {
    const access = routeAccess(url, currentSession());
    if (!access) return original(url, options);
    const custom =
      options && typeof options !== "string" && !Array.isArray(options) ? options : undefined;
    const protocols =
      typeof options === "string" || Array.isArray(options) ? options : custom?.protocols;
    // React Native accepts handshake options in a third argument absent from DOM typings.
    const NativeSocket: new (
      url: string,
      protocols: string | string[] | undefined,
      options: { headers: Record<string, string> },
    ) => WebSocket = WebSocket;
    return new NativeSocket(url, protocols, {
      headers: { ...custom?.headers, ...accessHeaders(access) },
    });
  }),
);
