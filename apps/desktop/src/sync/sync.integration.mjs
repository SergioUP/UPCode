// Run from the UPCode root with a sibling Debug build. No live UPCode or provider data.
import * as NodeChildProcess from "node:child_process";
import * as NodeSqlite from "node:sqlite";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeEvents from "node:events";
import * as NodeAssert from "node:assert/strict";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { layerFromPath } from "../../../server/src/persistence/Sqlite.ts";
import { testProvider } from "./providers.integration.mjs";
import { Replica } from "./replica.ts";
import { Transport } from "./transport.ts";
import { writeRollout, resumeNative } from "./codex.ts";

const dll = NodePath.resolve("../UPCode.Sync.Server/Sync/bin/Debug/net10.0/Sync.dll");
const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "upcode-test-"));
const docker = (...args) =>
  NodeChildProcess.execFileSync("docker", args, { encoding: "utf8" }).trim();
const pass = NodeCrypto.randomUUID();
const container = docker(
  "run",
  "-d",
  "-e",
  "POSTGRES_PASSWORD=" + pass,
  "-p",
  "127.0.0.1::5432",
  "postgres:17-alpine",
);
let server;
let url;
let stopHub;
const stores = [];
const scope = NodeCrypto.randomUUID();
async function shutdown() {
  if (!server || server.exitCode !== null) return;
  const exit = NodeEvents.once(server, "exit");
  server.kill();
  await exit;
}
try {
  const port = docker("port", container, "5432/tcp").split(":").at(-1);
  const env = {
    ...process.env,
    ASPNETCORE_ENVIRONMENT: "Development",
    DOTNET_ENVIRONMENT: "Development",
    LocalTest: "1",
    ConnectionStrings__Sync:
      "Host=127.0.0.1;Port=" + port + ";Username=postgres;Password=" + pass + ";Database=postgres",
  };
  function ready() {
    docker(
      "exec",
      container,
      "sh",
      "-c",
      "until pg_isready -h 127.0.0.1 -U postgres -t 1 >/dev/null; do sleep 0.2; done",
    );
  }
  async function start() {
    server = NodeChildProcess.spawn("dotnet", [dll, "--urls", url ?? "http://127.0.0.1:0"], {
      env,
      cwd: root,
      windowsHide: true,
    });
    server.stderr.on("data", (d) => process.stderr.write(d));
    url = await new Promise((ok, fail) => {
      server.once("exit", () => fail(Error("Server stopped")));
      server.stdout.on("data", (d) => {
        const match = d.toString().match(/Now listening on: (http:\/\/127.0.0.1:\d+)/);
        if (match) ok(match[1]);
        if (d.toString().includes("fail:")) console.error(d.toString().slice(0, 500));
      });
    });
  }
  ready();
  await start();
  const empty = { token: "", clientId: "", clientSecret: "" };
  NodeAssert.equal((await fetch(url + "/api/v1/sync/status")).status, 401);
  async function connect(admin = false, scopeId = scope) {
    const invite = NodeChildProcess.execFileSync(
      "dotnet",
      [dll, "invite", scopeId, ...(admin ? ["admin"] : [])],
      {
        env,
        cwd: root,
        encoding: "utf8",
      },
    )
      .trim()
      .split(/\s+/)
      .at(-1);
    const t = new Transport(url, empty, true);
    const deviceId = NodeCrypto.randomUUID();
    const data = { invite, deviceId, name: "test", os: "test", version: "1", protocol: 1 };
    await NodeAssert.rejects(t.request("devices/register", { ...data, protocol: 2 }), /400/);
    const result = await t.request("devices/register", data);
    await NodeAssert.rejects(t.request("devices/register", data), /401/);
    const dir = NodePath.join(root, deviceId);
    NodeFS.mkdirSync(dir);
    const profile = {
      scopeId,
      deviceId,
      name: "test",
      url,
      enabled: true,
      projects: ["public"],
      font: true,
      native: true,
    };
    const path = NodePath.join(dir, "statev2.sqlite");
    await Effect.runPromise(
      Effect.void.pipe(Effect.provide(layerFromPath(path).pipe(Layer.provide(NodeServices.layer)))),
    );
    const source = new NodeSqlite.DatabaseSync(path);
    const device = {
      dir,
      source,
      profile,
      r: new Replica(dir, profile),
      net: new Transport(url, { ...empty, token: result.token }, true),
    };
    stores.push(device);
    return device;
  }
  const a = await connect(true),
    b = await connect();
  NodeAssert.equal(
    (
      await fetch(url + "/api/v1/sync/status", {
        headers: {
          "Cf-Access-Jwt-Assertion": "invalid",
          Authorization: a.net.headers.Authorization,
        },
      })
    ).status,
    401,
  );
  const bad = {
    kind: "message",
    entityId: "bad",
    eventId: NodeCrypto.randomUUID(),
    baseVersion: 0,
    schemaVersion: 1,
    deleted: false,
    payload: {
      text: "test",
      threadId: "one",
      role: "user",
      createdAt: new Date().toISOString(),
      token: "private",
    },
  };
  await NodeAssert.rejects(a.net.request("sync/events", [bad]), /400/);
  await NodeAssert.rejects(a.net.request("sync/events", [{ ...bad, schemaVersion: 2 }]), /400/);
  const sync = (d) => d.net.exchange(d.r);
  const event = (id, type, payload = {}) =>
    a.source
      .prepare(`INSERT INTO orchestration_events(event_id,aggregate_kind,stream_id,stream_version,event_type,occurred_at,actor_kind,payload_json,metadata_json,application_event_version)
   VALUES(?,'thread',?,(SELECT count(*) FROM orchestration_events WHERE stream_id=?),?,?,'server',?,'{}',2)`)
      .run(
        NodeCrypto.randomUUID(),
        id,
        id,
        type,
        new Date().toISOString(),
        JSON.stringify(payload),
      );
  const create = (id, project = "public") => {
    a.source
      .prepare(
        "INSERT INTO orchestration_v2_projection_threads(thread_id,project_id,title,created_at,updated_at,default_provider,provider_instance_id,runtime_mode,interaction_mode,payload_json) VALUES(?,?,?, ?,datetime('now'),'codex','codex','default','default','{}')",
      )
      .run(id, project, "Example", new Date().toISOString());
    event(id, "thread.created");
  };
  create("one");
  create("business", "private");
  a.r.capture(a.source);
  a.r.observeFont(16);
  b.r.observeFont(16);
  let readyHub, changed;
  const connected = new Promise((ok) => (readyHub = ok)),
    notified = new Promise((ok) => (changed = ok));
  let first = true;
  stopHub = b.net.listen(
    () => {
      if (first) {
        first = false;
        readyHub();
      } else changed();
    },
    () => {},
  );
  await connected;
  await sync(a);
  await notified;
  stopHub();
  await sync(b);
  NodeAssert.deepEqual(b.r.threads(), [{ id: "one", title: "Example" }]);
  const add = (id, text) => {
    a.source
      .prepare(
        "INSERT INTO orchestration_v2_projection_messages(message_id,thread_id,role,created_at,streaming,payload_json,updated_at) VALUES(?,'one','user',?,0,?,datetime('now'))",
      )
      .run(id, new Date().toISOString(), JSON.stringify({ text, context: { token: "PRIVATE" } }));
    event("one", "message.updated", { id });
  };
  add("m1", "hello");
  add("secret", "password=PRIVATE");
  a.r.capture(a.source);
  const batch = a.r.batch();
  NodeAssert.equal(batch.length, 1);
  NodeAssert.ok(!JSON.stringify(batch).includes("PRIVATE"));
  await a.net.request("sync/events", batch);
  await sync(a);
  await sync(b);
  NodeAssert.equal(b.r.messages("one").length, 1);
  b.r.observeFont(18);
  await sync(b);
  await sync(a);
  NodeAssert.equal(a.r.font(), 18);
  a.r.observeFont(18);
  console.log("OK SignalR, projects, messages, privacy, deduplication and reverse preference");
  const claim = { threadId: "one", id: NodeCrypto.randomUUID(), release: false };
  await a.net.request("sync/recovery", claim);
  await NodeAssert.rejects(
    b.net.request("sync/recovery", { ...claim, id: NodeCrypto.randomUUID() }),
    /409/,
  );
  await a.net.request("sync/recovery", { ...claim, release: true });
  await b.net.request("sync/recovery", claim);
  await b.net.request("sync/recovery", { ...claim, release: true });
  console.log("OK exclusive conversation recovery across providers");
  const id = NodeCrypto.randomUUID();
  const base = {
    nativeId: id,
    threadId: "one",
    version: "0.177.4",
    createdAt: new Date().toISOString(),
    type: "message",
    callId: "",
    name: "",
  };
  const items = [
    { ...base, role: "user", text: "Synthetic prompt" },
    { ...base, type: "function_call", name: "read_file", role: "", text: "{}", callId: "call_1" },
    { ...base, type: "function_call_output", role: "", text: "synthetic result", callId: "call_1" },
    { ...base, role: "assistant", text: "Synthetic reply" },
  ];
  const path = await writeRollout(a.dir, a.dir, items);
  a.source
    .prepare(
      "INSERT INTO orchestration_v2_projection_provider_threads(provider_thread_id,thread_id,driver,provider,provider_instance_id,status,updated_at,payload_json) VALUES('pt','one','codex','codex','codex','idle',datetime('now'),?)",
    )
    .run(JSON.stringify({ nativeThreadRef: { nativeId: id } }));
  await NodeAssert.rejects(a.r.stageNative(a.source, path, "one", id, false, "codex"));
  await a.r.stageNative(a.source, path, "one", id, true, "codex");
  a.profile.native = false;
  NodeAssert.equal(a.r.batch().length, 0);
  a.profile.native = true;
  await sync(a);
  b.profile.native = false;
  await sync(b);
  NodeAssert.throws(() => b.r.nativeItems("codex", id, "one"));
  b.profile.native = true;
  b.r.set("cursor", "0");
  await sync(b);
  NodeAssert.deepEqual(
    b.r.nativeItems("codex", id, "one"),
    items.map((i) => ({
      ...i,
      driver: "codex",
      sourceId: "",
      completedAt: "",
      model: "",
      provider: "openai",
    })),
  );
  if (process.argv[2]) {
    const target = await writeRollout(b.dir, b.dir, b.r.nativeItems("codex", id, "one"));
    for (const [dir, file] of [
      [a.dir, path],
      [b.dir, target],
    ]) {
      const r = await resumeNative(process.argv[2], dir, dir, file, id);
      NodeAssert.equal(r.id, id);
      NodeAssert.ok(r.messages.includes("Synthetic reply"));
    }
    console.log("OK native Codex resume A and B via PostgreSQL");
  }
  if (process.argv[3]) await testProvider("claudeAgent", process.argv[3], a, b, sync);
  if (process.argv[4]) await testProvider("opencode", process.argv[4], a, b, sync);
  await shutdown();
  create("offline");
  a.r.capture(a.source);
  await NodeAssert.rejects(sync(a));
  a.r.db.close();
  a.r = new Replica(a.dir, a.profile);
  NodeAssert.equal(a.r.batch().length, 1);
  docker("restart", container);
  ready();
  env.ConnectionStrings__Sync = env.ConnectionStrings__Sync.replace(
    "Port=" + port + ";",
    "Port=" + docker("port", container, "5432/tcp").split(":").at(-1) + ";",
  );
  await start();
  let reconnected;
  const again = new Promise((resolve) => {
    reconnected = resolve;
  });
  stopHub = b.net.listen(reconnected, () => {});
  await again;
  await sync(a);
  await sync(b);
  stopHub();
  NodeAssert.equal(b.r.threads().length, 2);
  const c = await connect();
  const all = await c.net.request("sync/events?after=0");
  NodeAssert.throws(() => c.r.receive([all[1]]));
  NodeAssert.equal(c.r.get("cursor"), "");
  await sync(c);
  NodeAssert.equal(c.r.threads().length, 2);
  const other = await connect(false, NodeCrypto.randomUUID());
  await sync(other);
  NodeAssert.equal(other.r.threads().length, 0);
  a.r.observeFont(15);
  b.r.observeFont(17);
  await Promise.all([sync(a), sync(b)]);
  NodeAssert.equal(
    [a, b].reduce(
      (n, d) =>
        n +
        Number(d.r.db.prepare("SELECT count(*) n FROM pending WHERE status='conflict'").get().n),
      0,
    ),
    1,
  );
  const conflicted = [a, b].find((d) => d.r.fontConflict() !== null);
  NodeAssert.ok(conflicted);
  conflicted.r.resolveFont(true);
  await sync(conflicted);
  await sync(a);
  await sync(b);
  NodeAssert.equal(a.r.font(), b.r.font());
  NodeAssert.equal(a.r.font(), conflicted === a ? 15 : 17);
  a.source.exec(
    "UPDATE orchestration_v2_projection_threads SET deleted_at='now' WHERE thread_id='one'",
  );
  event("one", "thread.deleted");
  a.r.capture(a.source);
  await sync(a);
  await sync(b);
  NodeAssert.equal(b.r.messages("one").length, 0);
  c.r.queue("thread", "one", {
    title: "stale",
    projectId: "public",
    createdAt: new Date().toISOString(),
    archived: "0",
  });
  await sync(c);
  NodeAssert.equal(c.r.threads().length, 1);
  NodeAssert.equal((await b.net.request("devices")).length, 1);
  await NodeAssert.rejects(b.net.request("devices/" + a.profile.deviceId + "/revoke", {}), /403/);
  await a.net.request("devices/" + b.profile.deviceId + "/revoke", {});
  await NodeAssert.rejects(sync(b), /401/);
  console.log(
    "OK offline reopen, server and PostgreSQL restart, conflict, cursor, tombstone, enrollment, scopes and revocation",
  );
} finally {
  stopHub?.();
  await shutdown();
  for (const d of stores) {
    d.r.db.close();
    d.source.close();
  }
  docker("rm", "-fv", container);
  NodeFS.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
