// Receive synthetic data on an independent test host. Read ephemeral lab credentials on stdin only.
import * as NodeAssert from "node:assert/strict";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { Transport } from "./transport.ts";
import { Replica } from "./replica.ts";
import { restoreSession, adapters } from "./sessions.ts";

const { profile, auth, binaries } = JSON.parse(NodeFS.readFileSync(0, "utf8"));
const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "upcode-peer-"));
const net = new Transport(profile.url, auth);
const replica = new Replica(home, profile);
let stop;
try {
  await new Promise((ok, fail) => {
    stop = net.listen(ok, () => fail(Error("Peer handshake failed")));
  });
  await net.exchange(replica);
  const thread = replica.threads()[0];
  NodeAssert.equal(thread.title, "UPCode synthetic test");
  NodeAssert.equal(replica.messages(thread.id)[0].text, "Synthetic question");
  const sessions = replica.db.prepare("SELECT body FROM heads WHERE kind='session-head'").all();
  NodeAssert.equal(sessions.length, 3);
  const results = [];
  for (const row of sessions) {
    const { driver, nativeId, threadId } = JSON.parse(row.body);
    NodeAssert.ok(Object.hasOwn(adapters, driver));
    const items = replica.nativeItems(driver, nativeId, threadId);
    NodeAssert.deepEqual(
      items.map((i) => i.text),
      ["Synthetic question", "Synthetic answer"],
    );
    const binary = binaries[driver];
    const target = NodePath.join(home, driver);
    const r = await restoreSession({ binary, home: target, cwd: home }, items);
    NodeAssert.equal(r.nativeId, nativeId);
    const reread = await Array.fromAsync(
      adapters[driver].export({ path: r.path, nativeId, threadId, tools: false }),
    );
    NodeAssert.deepEqual(
      reread.map((i) => i.text),
      items.map((i) => i.text),
    );
    if (driver === "claudeAgent") {
      const response = NodeChildProcess.execFileSync(
        binary,
        [
          "--bare",
          "--resume",
          r.path,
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
          cwd: home,
          env: {
            ...process.env,
            CLAUDE_CONFIG_DIR: target,
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
            ANTHROPIC_API_KEY: "",
            CLAUDE_CODE_OAUTH_TOKEN: "",
          },
          encoding: "utf8",
          timeout: 20000,
          input:
            JSON.stringify({
              type: "control_request",
              request_id: "r",
              request: { subtype: "initialize" },
            }) + "\n",
        },
      );
      NodeAssert.ok(
        response
          .split("\n")
          .filter(Boolean)
          .some((line) => JSON.parse(line).response?.subtype === "success"),
      );
    }
    results.push({ driver, state: r.state });
  }
  replica.observeFont(16);
  replica.observeFont(19);
  await net.exchange(replica);
  console.log(JSON.stringify(results));
} finally {
  stop?.();
  replica.db.close();
  NodeFS.rmSync(home, { recursive: true, force: true, maxRetries: 4 });
}
