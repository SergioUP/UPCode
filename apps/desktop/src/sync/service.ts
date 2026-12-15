// @effect-diagnostics nodeBuiltinImport:off - shared Node client used by the standalone enrollment and recovery tools.
// @effect-diagnostics globalTimers:off - Node timers are cancelled with the socket, process or desktop service.
import * as NodeTimers from "node:timers";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import type { SyncCommand, SyncStatus } from "@upcode/contracts";
import { Replica, type Profile } from "./replica.ts";
import { Transport } from "./transport.ts";

export class SyncService {
  dir: string;
  notify: () => void;
  file: string;
  replica: Replica | undefined;
  state = "Off";
  stopHub: (() => void) | undefined;
  watcher: NodeFS.FSWatcher | undefined;
  abort: AbortController | undefined;
  wake: NodeJS.Timeout | undefined;
  retry: NodeJS.Timeout | undefined;
  reconcile: NodeJS.Timeout | undefined;
  failures = 0;
  dirty = false;
  constructor(dir: string, notify: () => void) {
    this.dir = dir;
    this.notify = notify;
    this.file = NodePath.join(dir, "sync-profile.json");
    if (!NodeFS.existsSync(this.file)) return;
    try {
      const p: Profile = JSON.parse(NodeFS.readFileSync(this.file, "utf8"));
      this.replica = new Replica(dir, p);
      if (p.enabled) this.start();
    } catch {
      this.state = "Profile unavailable";
    }
  }
  start() {
    this.state = "Pending";
    this.reconcile = NodeTimers.setInterval(() => this.schedule(), 120000);
    try {
      this.watcher = NodeFS.watch(this.dir, (_, file) => {
        if (file === "statev2.sqlite-wal" || file === "statev2.sqlite") this.schedule();
      });
      this.watcher.on("error", () => this.watcher?.close());
    } catch {
      /* Periodic reconciliation also catches missed filesystem notifications. */
    }
    this.schedule();
  }
  stop() {
    this.abort?.abort();
    this.stopHub?.();
    this.stopHub = undefined;
    this.watcher?.close();
    clearTimeout(this.wake);
    clearTimeout(this.retry);
    clearInterval(this.reconcile);
    this.wake = undefined;
    this.retry = undefined;
    this.state = "Off";
  }
  close() {
    this.stop();
    this.replica?.db.close();
    this.replica = undefined;
  }
  schedule() {
    if (!this.replica?.profile.enabled || this.wake) return;
    if (this.abort) {
      this.dirty = true;
      return;
    }
    this.wake = NodeTimers.setTimeout(() => {
      this.wake = undefined;
      void this.flush();
    }, 750);
  }
  connected() {
    return this.stopHub !== undefined;
  }
  backoff() {
    if (this.retry || !this.replica?.profile.enabled) return;
    const ms = Math.min(120000, 1000 * 2 ** Math.min(7, this.failures++));
    this.retry = NodeTimers.setTimeout(
      () => {
        this.retry = undefined;
        this.schedule();
      },
      ms * (0.6 + NodeCrypto.randomInt(400) / 1000),
    );
  }
  async flush() {
    const r = this.replica;
    if (!r?.profile.enabled) return;
    const controller = new AbortController();
    this.abort = controller;
    this.dirty = false;
    try {
      if (r.profile.projects.length) {
        const source = new NodeSqlite.DatabaseSync(NodePath.join(this.dir, "statev2.sqlite"), {
          readOnly: true,
        });
        try {
          r.capture(source);
        } finally {
          source.close();
        }
      }
      if (this.retry) return;
      this.state = "Syncing";
      const { AsyncEntry } = await import("@napi-rs/keyring");
      const credentials = await new AsyncEntry("UPCode Sync", r.profile.deviceId).getPassword();
      controller.signal.throwIfAborted();
      if (!credentials) throw Error("Credentials unavailable");
      const auth = JSON.parse(credentials);
      if (auth.url !== r.profile.url || auth.scopeId !== r.profile.scopeId)
        throw Error("Invalid profile");
      const net = new Transport(auth.url, auth);
      if (!this.stopHub) {
        const stop = net.listen(
          () => this.schedule(),
          () => {
            if (this.stopHub !== stop) return;
            this.stopHub = undefined;
            this.state = "Reconnecting";
            this.backoff();
            this.notify();
          },
        );
        this.stopHub = stop;
      }
      await net.exchange(r, controller.signal);
      if (!controller.signal.aborted) {
        this.state = this.connected() ? "Up to date" : "Reconnecting";
        if (this.connected()) this.failures = 0;
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        this.state =
          e instanceof Error && e.message === "HTTP 401"
            ? "Authentication failed"
            : "Offline or incompatible";
        this.backoff();
      }
    } finally {
      this.abort = undefined;
      if (this.dirty) this.schedule();
      if (this.replica) this.notify();
    }
  }
  run(command: typeof SyncCommand.Type): typeof SyncStatus.Type {
    const r = this.replica;
    const p = r?.profile;
    const action = command.action;
    if (p && r) {
      if (action === "font" && command.size !== undefined && p.enabled && p.font) {
        const before = r.get("font");
        r.observeFont(command.size);
        if (before !== String(command.size)) this.schedule();
      } else if (action === "font-local" || action === "font-shared") {
        r.resolveFont(action === "font-local");
        this.notify();
        this.schedule();
      } else if (action === "sync") {
        clearTimeout(this.retry);
        this.retry = undefined;
        this.schedule();
      } else if (action !== "status" && action !== "history" && action !== "font") {
        const next = { ...p };
        if (action === "enable" || action === "disable") next.enabled = action === "enable";
        if (action === "native-on" || action === "native-off") next.native = action === "native-on";
        if (action === "font-on" || action === "font-off") next.font = action === "font-on";
        NodeFS.writeFileSync(this.file + ".tmp", JSON.stringify(next), { mode: 0o600 });
        NodeFS.renameSync(this.file + ".tmp", this.file);
        this.stop();
        if (next.native && !p.native) r.set("cursor", "0");
        if (next.font !== p.font) r.set("font", "");
        Object.assign(p, next);
        if (p.enabled) this.start();
        this.notify();
      }
    }
    const counts = r?.db
      .prepare("SELECT count(*) n,sum(status='conflict') conflicts FROM pending")
      .get();
    return {
      configured: !!p,
      enabled: !!p?.enabled,
      native: !!p?.native,
      font: !!p?.font,
      name: p?.name ?? "",
      url: p?.url ?? "",
      state: p?.enabled && counts?.conflicts ? "Conflict" : this.state,
      pending: Number(counts?.n ?? 0),
      sessions:
        action === "history" && command.threadId ? (r?.sessionStates(command.threadId) ?? []) : [],
      fontConflict: p?.font ? (r?.fontConflict() ?? null) : null,
      conflicts: Number(counts?.conflicts ?? 0),
      blocked: r?.get("blocked") === "1",
      cursor: r?.get("cursor") ?? "",
      size: p?.enabled ? (r?.font() ?? null) : null,
      threads: action === "history" ? (r?.threads() ?? []) : [],
      messages:
        action === "history" && command.threadId ? (r?.messages(command.threadId) ?? []) : [],
    };
  }
}
