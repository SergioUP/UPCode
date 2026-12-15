// @effect-diagnostics nodeBuiltinImport:off - shared Node client used by the standalone enrollment and recovery tools.

import * as NodeSqlite from "node:sqlite";
import * as NodeCrypto from "node:crypto";
import * as NodePath from "node:path";
import { validId } from "./codex.ts";
import { adapters, sessionKey, fingerprint, type Driver, type SessionItem } from "./sessions.ts";

export type Kind = "thread" | "message" | "font" | "session-item" | "session-head";
type Payload = Record<string, string>;
export type Proposal = {
  eventId: string;
  schemaVersion: 1;
  kind: Kind;
  entityId: string;
  baseVersion: number;
  deleted: boolean;
  payload: Payload;
};
type Change =
  | { kind: "skip"; scopeId: string; sequence: number }
  | (Omit<Proposal, "baseVersion" | "payload"> & {
      scopeId: string;
      sequence: number;
      version: number;
      body: string;
      deviceId: string;
    });
type Ack = { eventId: string; version: number; conflict: boolean };
export type Profile = {
  scopeId: string;
  deviceId: string;
  url: string;
  name: string;
  projects: string[];
  enabled: boolean;
  native: boolean;
  font: boolean;
};
const sensitive =
  /-----BEGIN |\bBearer\s+|\b(?:sk-|ghp_|github_pat_|AKIA)[a-z0-9_-]{8,}|(?:password|secret|token|api[_-]?key|authorization)["']?\s*[:=]|:\/\/[^\s/]+@/i;
const identifier = /^[a-zA-Z0-9_.:-]{1,100}$/;

export class Replica {
  db: NodeSqlite.DatabaseSync;
  profile: Profile;
  constructor(dir: string, profile: Profile) {
    if (!validId(profile.scopeId) || !validId(profile.deviceId)) throw Error("Invalid profile");
    this.profile = profile;
    this.db = new NodeSqlite.DatabaseSync(
      NodePath.join(dir, "sync-" + profile.scopeId + "-" + profile.deviceId + ".sqlite"),
    );
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS heads(kind TEXT,id TEXT,version INTEGER,body TEXT,deleted INTEGER,PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS pending(event TEXT PRIMARY KEY,kind TEXT,id TEXT,proposal TEXT,status TEXT);
      CREATE INDEX IF NOT EXISTS by_entity ON pending(kind,id);
      CREATE TABLE IF NOT EXISTS observed(kind TEXT,id TEXT,body TEXT,PRIMARY KEY(kind,id));
    `);
  }
  get(key: string) {
    return String(this.db.prepare("SELECT value FROM meta WHERE key=?").get(key)?.value ?? "");
  }
  set(key: string, value: string) {
    this.db.prepare("INSERT OR REPLACE INTO meta VALUES (?,?)").run(key, value);
  }
  transaction(fn: () => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  queue(kind: Kind, id: string, payload: Payload, deleted = false) {
    if (
      (kind.startsWith("session-") && !this.profile.native) ||
      (kind === "font" && !this.profile.font)
    )
      return;
    const body = JSON.stringify(payload);
    const previous = this.db
      .prepare("SELECT body FROM observed WHERE kind=? AND id=?")
      .get(kind, id);
    if (previous?.body === body) return;
    if (
      (kind === "thread" &&
        !deleted &&
        (String(payload.title).length > 1024 || !identifier.test(String(payload.projectId)))) ||
      !identifier.test(id) ||
      Buffer.byteLength(body) > 160000 ||
      Object.values(payload).some((x) => typeof x !== "string" || sensitive.test(x))
    ) {
      this.set("blocked", "1");
      return;
    }
    const head = this.db
      .prepare("SELECT version,body,deleted FROM heads WHERE kind=? AND id=?")
      .get(kind, id);
    const count = Number(
      this.db.prepare("SELECT count(*) n FROM pending WHERE kind=? AND id=?").get(kind, id)?.n,
    );
    this.db.prepare("INSERT OR REPLACE INTO observed VALUES(?,?,?)").run(kind, id, body);
    if (!count && head?.body === body) return;
    const change: Proposal = {
      eventId: NodeCrypto.randomUUID(),
      schemaVersion: 1,
      kind,
      entityId: id,
      baseVersion: Number(head?.version ?? 0) + count,
      deleted,
      payload,
    };
    this.db
      .prepare("INSERT INTO pending VALUES(?,?,?,?,?)")
      .run(change.eventId, kind, id, JSON.stringify(change), head?.deleted ? "conflict" : "queued");
  }
  batch(): Proposal[] {
    return this.db
      .prepare(`SELECT proposal FROM pending p WHERE status='queued'
      AND (kind NOT LIKE 'session-%' OR ?) AND (kind!='font' OR ?)
      AND NOT EXISTS(SELECT 1 FROM pending q WHERE q.kind=p.kind AND q.id=p.id AND q.rowid<p.rowid)
      ORDER BY rowid LIMIT 5`)
      .all(+this.profile.native, +this.profile.font)
      .map((r) => JSON.parse(String(r.proposal)));
  }
  ack(batch: Proposal[], acks: Ack[]) {
    this.transaction(() => {
      if (acks.length !== batch.length) throw Error("Incomplete receipt");
      batch.forEach((p, i) => {
        const a = acks[i];
        if (!a || a.eventId !== p.eventId || typeof a.conflict !== "boolean")
          throw Error("Wrong receipt");
        if (a.conflict)
          this.db.prepare("UPDATE pending SET status='conflict' WHERE event=?").run(p.eventId);
        else {
          if (a.version !== p.baseVersion + 1) throw Error("Invalid version");
          this.save(p.kind, p.entityId, a.version, JSON.stringify(p.payload), p.deleted);
          this.db.prepare("DELETE FROM pending WHERE event=?").run(p.eventId);
        }
      });
    });
  }
  save(kind: Kind, id: string, version: number, body: string, deleted: boolean) {
    this.db
      .prepare(`INSERT INTO heads VALUES(?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET
      version=excluded.version, body=excluded.body, deleted=excluded.deleted WHERE excluded.version>heads.version AND heads.deleted=0`)
      .run(kind, id, version, body, +deleted);
  }
  receive(rows: Change[]) {
    this.transaction(() => {
      let cursor = Number(this.get("cursor"));
      for (const row of rows) {
        if (row.scopeId !== this.profile.scopeId || !Number.isSafeInteger(row.sequence))
          throw Error("Wrong scope");
        if (row.sequence <= cursor) continue;
        if (row.kind === "skip") {
          if (this.profile.native || row.sequence !== cursor + 1) throw Error("Unexpected skip");
          cursor = row.sequence;
          continue;
        }
        if (
          row.sequence !== cursor + 1 ||
          !["thread", "message", "font", "session-head", "session-item"].includes(row.kind)
        )
          throw Error("Incompatible sequence");
        const body = JSON.parse(row.body);
        if (
          row.kind === "font" &&
          row.entityId === "fontSizeInterface" &&
          !/^(1[2-9]|20)$/.test(body.value)
        )
          throw Error("Invalid font");
        if (!row.kind.startsWith("session-") || this.profile.native)
          this.save(row.kind, row.entityId, row.version, row.body, row.deleted);
        cursor = row.sequence;
      }
      this.set("cursor", String(cursor));
    });
  }
  capture(source: NodeSqlite.DatabaseSync) {
    if (!this.profile.projects.length) return;
    const after = Number(this.get("local"));
    const high = Number(
      source.prepare("SELECT max(sequence) n FROM orchestration_events").get()?.n ?? 0,
    );
    if (high === after) return;
    if (high < after) throw Error("Local restore detected");
    const ids = this.profile.projects.map(() => "?").join(",");
    const threads = source
      .prepare(`SELECT thread_id id,project_id projectId,title,created_at createdAt,archived_at,deleted_at
      FROM orchestration_v2_projection_threads WHERE project_id IN (${ids}) AND
      (?=0 OR thread_id IN (SELECT stream_id FROM orchestration_events WHERE aggregate_kind='thread' AND sequence>? AND sequence<=?))`)
      .all(...this.profile.projects, after, after, high);
    const messages =
      source.prepare(`SELECT message_id id,role,created_at createdAt,json_extract(payload_json,'$.text') text
      FROM orchestration_v2_projection_messages WHERE thread_id=? AND streaming=0 AND role IN ('user','assistant')
      AND json_extract(payload_json,'$.notification') IS NULL AND json_extract(payload_json,'$.senderThreadId') IS NULL
      ${after === 0 ? "" : "AND message_id IN (SELECT json_extract(payload_json,'$.id') FROM orchestration_events WHERE aggregate_kind='thread' AND stream_id=? AND sequence>? AND sequence<=? AND event_type='message.updated')"}
      ORDER BY created_at,message_id`);
    this.transaction(() => {
      for (const t of threads) {
        const id = String(t.id);
        if (t.deleted_at) {
          this.queue("thread", id, {}, true);
          continue;
        }
        this.queue("thread", id, {
          projectId: String(t.projectId),
          title: String(t.title),
          createdAt: String(t.createdAt),
          archived: t.archived_at ? "1" : "0",
        });
        for (const m of messages.iterate(id, ...(after === 0 ? [] : [id, after, high]))) {
          if (typeof m.text === "string")
            this.queue("message", String(m.id), {
              threadId: id,
              role: String(m.role),
              text: m.text,
              createdAt: String(m.createdAt),
            });
        }
      }
      this.set("local", String(high));
    });
  }
  async stageNative(
    source: NodeSqlite.DatabaseSync,
    path: string,
    threadId: string,
    nativeId: string,
    tools: boolean,
    driver: Driver,
  ) {
    if (!Object.hasOwn(adapters, driver) || !adapters[driver].identify(nativeId))
      throw Error("Unsupported session");
    if (!this.profile.native) throw Error("Native sync disabled");
    const row = source
      .prepare(`SELECT t.project_id project FROM orchestration_v2_projection_threads t
      JOIN orchestration_v2_projection_provider_threads p ON t.thread_id=p.thread_id
      WHERE t.thread_id=? AND p.driver=? AND json_extract(p.payload_json,'$.nativeThreadRef.nativeId')=?
      AND t.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM orchestration_v2_projection_runs r WHERE r.thread_id=t.thread_id AND completed_at IS NULL)`)
      .get(threadId, driver, nativeId);
    if (!row || !this.profile.projects.includes(String(row.project)))
      throw Error("Unauthorized or running");
    const items: SessionItem[] = [];
    for await (const item of adapters[driver].export({ path, threadId, nativeId, tools })) {
      if (
        Object.values(item).some((s) => sensitive.test(s)) ||
        Buffer.byteLength(JSON.stringify(item)) > 160000
      )
        throw Error("Sensitive or large item");
      items.push(item);
    }
    this.transaction(() => {
      if (!this.profile.native) throw Error("Disabled");
      if (!items.length) throw Error("Empty session");
      const key = sessionKey(driver, nativeId, threadId);
      items.forEach((item, i) => this.queue("session-item", key + ":" + i, item));
      this.queue("session-head", key, {
        driver,
        nativeId,
        threadId,
        count: String(items.length),
        digest: fingerprint(items),
      });
    });
  }
  nativeItems(driver: Driver, nativeId: string, threadId: string) {
    if (!this.profile.native) throw Error("Native sync disabled");
    const key = sessionKey(driver, nativeId, threadId);
    const head = this.db
      .prepare("SELECT body FROM heads WHERE kind='session-head' AND id=?")
      .get(key);
    if (!head) throw Error("Session not available");
    const manifest = JSON.parse(String(head.body));
    const items = this.db
      .prepare(
        "SELECT id,body FROM heads WHERE kind='session-item' AND id LIKE ? ORDER BY cast(substr(id,66) AS INTEGER)",
      )
      .all(key + ":%")
      .map((r, i) => {
        if (r.id !== key + ":" + i) throw Error("Missing history");
        return JSON.parse(String(r.body)) as SessionItem;
      });
    if (
      items.length !== Number(manifest.count) ||
      fingerprint(items) !== manifest.digest ||
      items.some(
        (item) =>
          item.threadId !== threadId || item.driver !== driver || item.nativeId !== nativeId,
      )
    )
      throw Error("Incomplete session");
    return items;
  }
  threads() {
    return this.db
      .prepare(
        "SELECT id,json_extract(body,'$.title') title FROM heads WHERE kind='thread' AND deleted=0 ORDER BY json_extract(body,'$.createdAt') DESC",
      )
      .all()
      .map((r) => ({ id: String(r.id), title: String(r.title) }));
  }
  messages(id: string) {
    return this.db
      .prepare(`SELECT id,body FROM heads WHERE kind='message' AND json_extract(body,'$.threadId')=?
    AND EXISTS(SELECT 1 FROM heads WHERE kind='thread' AND id=? AND deleted=0) ORDER BY json_extract(body,'$.createdAt'),id`)
      .all(id, id)
      .map((r) => {
        const m = JSON.parse(String(r.body));
        return { id: String(r.id), role: String(m.role), text: String(m.text) };
      });
  }
  font() {
    if (!this.profile.font || this.db.prepare("SELECT 1 FROM pending WHERE kind='font'").get())
      return null;
    const v = this.db
      .prepare(
        "SELECT json_extract(body,'$.value') value FROM heads WHERE kind='font' AND id='fontSizeInterface'",
      )
      .get()?.value;
    return v ? Number(v) : null;
  }
  fontConflict() {
    const row = this.db
      .prepare(
        "SELECT json_extract(h.body,'$.value') value FROM heads h JOIN pending p ON p.kind=h.kind AND p.id=h.id WHERE h.kind='font' AND p.status='conflict'",
      )
      .get();
    return row ? Number(row.value) : null;
  }
  resolveFont(keepLocal: boolean) {
    this.transaction(() => {
      if (!this.profile.font || !this.fontConflict()) return;
      const value = this.get("font");
      this.db.prepare("DELETE FROM pending WHERE kind='font'").run();
      this.db.prepare("DELETE FROM observed WHERE kind='font'").run();
      if (keepLocal) this.queue("font", "fontSizeInterface", { value });
    });
  }
  sessionStates(threadId: string) {
    if (!this.profile.native) return [];
    return this.db
      .prepare(
        "SELECT id,body FROM heads WHERE kind='session-head' AND json_extract(body,'$.threadId')=? AND EXISTS(SELECT 1 FROM heads WHERE kind='thread' AND id=? AND deleted=0)",
      )
      .all(threadId, threadId)
      .map((row) => {
        const manifest = JSON.parse(String(row.body));
        const result = this.get("restored:" + manifest.digest);
        return {
          id: String(row.id),
          driver: String(manifest.driver),
          state: result || "available",
        };
      });
  }
  observeFont(size: number) {
    if (!this.profile.font) return;
    const value = String(size);
    if (this.get("font") && this.get("font") !== value && this.font() !== size)
      this.queue("font", "fontSizeInterface", { value });
    if (this.font() === size)
      this.db
        .prepare("INSERT OR REPLACE INTO observed VALUES('font','fontSizeInterface',?)")
        .run(JSON.stringify({ value }));
    if (this.get("font") !== value) this.set("font", value);
  }
}
