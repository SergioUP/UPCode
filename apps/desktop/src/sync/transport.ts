// @effect-diagnostics nodeBuiltinImport:off - shared Node client used by the standalone enrollment and recovery tools.
// @effect-diagnostics globalTimers:off - Node timers are cancelled with the socket, process or desktop service.
import * as NodeTimers from "node:timers";
import WebSocket from "ws";
import type { Replica } from "./replica.ts";
export type Auth = { clientId: string; clientSecret: string; token: string };
export class Transport {
  origin: string;
  headers: Record<string, string>;
  constructor(url: string, auth: Auth, localTest = false) {
    const u = new URL(url);
    if (
      u.origin !== url ||
      !(
        u.protocol === "https:" ||
        (localTest && u.hostname === "127.0.0.1" && u.protocol === "http:")
      )
    )
      throw Error("Invalid origin");
    this.origin = url;
    this.headers = localTest
      ? { "X-Sync-Test": "development" }
      : { "CF-Access-Client-Id": auth.clientId, "CF-Access-Client-Secret": auth.clientSecret };
    if (auth.token) this.headers.Authorization = "Bearer " + auth.token;
  }
  async request(path: string, body?: unknown, signal?: AbortSignal) {
    // @effect-diagnostics-next-line globalFetch:off - Node-only HTTP adapter also used by the standalone CLI.
    const res = await fetch(this.origin + "/api/v1/" + path, {
      headers: { ...this.headers, "Content-Type": "application/json" },
      redirect: "error",
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
      signal: AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) throw Error("HTTP " + res.status);
    return res.json();
  }
  async exchange(replica: Replica, signal?: AbortSignal) {
    const d = await this.request("sync/status", undefined, signal);
    if (
      d.protocol !== 1 ||
      d.scopeId !== replica.profile.scopeId ||
      d.id !== replica.profile.deviceId
    )
      throw Error("Incompatible profile");
    for (;;) {
      const batch = replica.batch();
      if (!batch.length) break;
      const acks = await this.request("sync/events", batch, signal);
      signal?.throwIfAborted();
      replica.ack(batch, acks);
    }
    for (;;) {
      const rows = await this.request(
        "sync/events?after=" + Number(replica.get("cursor")) + "&native=" + replica.profile.native,
        undefined,
        signal,
      );
      signal?.throwIfAborted();
      replica.receive(rows);
      if (rows.length < 16) break;
    }
  }
  // SignalR JSON hub protocol with WebSockets-only transport (skipNegotiation).
  listen(changed: () => void, disconnected: () => void) {
    const ws = new WebSocket(this.origin.replace(/^http/, "ws") + "/hubs/sync", {
      headers: this.headers,
      followRedirects: false,
      handshakeTimeout: 12000,
      maxPayload: 8192,
    });
    const rs = "\x1e";
    let last = performance.now();
    const timer = NodeTimers.setInterval(() => {
      if (performance.now() - last > 45000) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.send('{"type":6}' + rs);
    }, 12000);
    ws.on("open", () => ws.send('{"protocol":"json","version":1}' + rs));
    ws.on("message", (raw) => {
      last = performance.now();
      try {
        for (const frame of raw.toString().split(rs).filter(Boolean)) {
          const msg = JSON.parse(frame);
          if (msg.error || msg.type === 7) ws.close();
          else if (msg.type === undefined || msg.target === "Changed") changed();
        }
      } catch {
        ws.close();
      }
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearInterval(timer);
      disconnected();
    });
    return () => ws.close();
  }
}
