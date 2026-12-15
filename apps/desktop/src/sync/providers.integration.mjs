import * as NodeAssert from "node:assert/strict";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import { continuation, restoreSession, adapters } from "./sessions.ts";

export async function testProvider(driver, binary, a, b, sync) {
  const claude = driver === "claudeAgent";
  const id = claude
    ? NodeCrypto.randomUUID()
    : "ses_" + NodeCrypto.randomUUID().replaceAll("-", "").slice(0, 26);
  const mid = () =>
    claude
      ? NodeCrypto.randomUUID()
      : "msg_" + NodeCrypto.randomUUID().replaceAll("-", "").slice(0, 26);
  const now = Date.now();
  const version = claude
    ? NodeChildProcess.execFileSync(binary, ["--version"], { encoding: "utf8" }).split(" ")[0]
    : "2";
  const data = ["user", "assistant"].map((role, i) => ({
    threadId: "one",
    driver,
    nativeId: id,
    sourceId: mid(),
    completedAt: !claude && i ? new Date(now + 2).toISOString() : "",
    version,
    createdAt: new Date(now + i).toISOString(),
    type: "message",
    role,
    text: i ? "Synthetic answer" : "Synthetic question",
    callId: "",
    name: !claude && i ? "build" : "",
    model: i ? "claude-sonnet-4-6" : "",
    provider: claude || i ? "anthropic" : "",
  }));
  const src = await restoreSession(
    { binary, cwd: a.dir, home: NodePath.join(a.dir, driver) },
    data,
  );
  a.source
    .prepare(
      "INSERT INTO orchestration_v2_projection_provider_threads(provider_thread_id,thread_id,driver,provider,provider_instance_id,status,updated_at,payload_json) VALUES(?,'one',?,?,?,'idle',datetime('now'),?)",
    )
    .run(driver, driver, driver, driver, JSON.stringify({ nativeThreadRef: { nativeId: id } }));
  await a.r.stageNative(a.source, src.path, "one", id, false, driver);
  await sync(a);
  await sync(b);
  const records = b.r.nativeItems(driver, id, "one");
  NodeAssert.deepEqual(records, data);
  NodeAssert.throws(() => b.r.nativeItems(driver, id, "another"));
  await a.r.stageNative(a.source, src.path, "one", id, false, driver);
  NodeAssert.equal(a.r.batch().length, 0);
  NodeAssert.equal(continuation(records, "codex", "local").nativeId, null);
  const home = NodePath.join(b.dir, driver);
  const dest = await restoreSession({ binary, home, cwd: b.dir }, records);
  const recovered = await Array.fromAsync(
    adapters[driver].export({ path: dest.path, threadId: "one", nativeId: id, tools: false }),
  );
  NodeAssert.deepEqual(recovered, data);
  NodeAssert.ok(
    !NodeFS.readFileSync(dest.path, "utf8").includes(JSON.stringify(a.dir).slice(1, -1)),
  );
  await NodeAssert.rejects(restoreSession({ binary, home, cwd: b.dir }, records));
  if (claude) {
    const env = {
      ...process.env,
      CLAUDE_CONFIG_DIR: home,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      ANTHROPIC_API_KEY: "",
      CLAUDE_CODE_OAUTH_TOKEN: "",
    };
    const project = NodePath.join(home, "projects", "synthetic");
    NodeFS.mkdirSync(project, { recursive: true });
    NodeFS.copyFileSync(dest.path, NodePath.join(project, id + ".jsonl"));
    const messages = NodeChildProcess.execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        'import {getSessionMessages} from "@anthropic-ai/claude-agent-sdk"; console.log(JSON.stringify((await getSessionMessages(process.argv[1])).map(m=>m.uuid)))',
        id,
      ],
      { cwd: NodePath.resolve("apps/server"), env, encoding: "utf8" },
    );
    NodeAssert.deepEqual(
      JSON.parse(messages),
      data.map((m) => m.sourceId),
    );
    const reply = NodeChildProcess.execFileSync(
      binary,
      [
        "--bare",
        "--resume",
        dest.path,
        "--print",
        "--output-format",
        "stream-json",
        "--input-format",
        "stream-json",
        "--verbose",
        "--strict-mcp-config",
        "--tools",
        "",
      ],
      {
        env,
        encoding: "utf8",
        timeout: 20000,
        cwd: b.dir,
        input:
          JSON.stringify({
            type: "control_request",
            request_id: "r",
            request: { subtype: "initialize" },
          }) + "\n",
      },
    );
    NodeAssert.ok(
      reply
        .split("\n")
        .filter(Boolean)
        .some((line) => JSON.parse(line).response?.subtype === "success"),
    );
  }
  console.log("OK", driver, "export, transfer, restore, readback and context fallback");
}
