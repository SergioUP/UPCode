import * as NodeOS from "node:os";
import * as NodeReadlinePromises from "node:readline/promises";
import * as NodeStream from "node:stream";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import { AsyncEntry } from "@napi-rs/keyring";
import { Transport } from "./transport.ts";
import { Replica } from "./replica.ts";
import { restoreSession, fingerprint } from "./sessions.ts";

const [action, directory, ...args] = process.argv.slice(2);
if (!directory || !process.stdin.isTTY)
  throw Error("Run in a private terminal with an explicit userdata directory.");
const dir = NodePath.resolve(directory);
const file = NodePath.join(dir, "sync-profile.json");
let muted = false;
const output = new NodeStream.Writable({
  write(chunk, enc, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const rl = NodeReadlinePromises.createInterface({
  input: process.stdin,
  output,
  terminal: true,
  historySize: 0,
});
async function secret(label) {
  process.stdout.write(label + " (hidden) ");
  muted = true;
  try {
    return (await rl.question("")).trim();
  } finally {
    muted = false;
    console.log();
  }
}
const ask = async (label) => (await rl.question(label + " ")).trim();
const source = new NodeSqlite.DatabaseSync(NodePath.join(dir, "statev2.sqlite"), {
  readOnly: true,
});
const entry = (id) => new AsyncEntry("UPCode Sync", id);
try {
  if (action === "register") {
    if (NodeFS.existsSync(file)) throw Error("Already registered");
    const url = await ask("HTTPS origin without trailing slash");
    const name = await ask("Device name");
    const projects = source
      .prepare("SELECT project_id id,title FROM projection_projects WHERE deleted_at IS NULL")
      .all();
    console.table(projects);
    const ids = (
      await ask("Explicitly authorized project IDs, comma separated. Blank for download only")
    )
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    for (const id of ids) {
      if (!projects.some((p) => p.id === id)) throw Error("Unknown project");
      console.log(
        id,
        source
          .prepare(
            "SELECT count(*) threads FROM orchestration_v2_projection_threads WHERE project_id=?",
          )
          .get(id),
      );
    }
    if (
      (await ask(
        "This shares titles and final text including future messages. Check authorization and sensitive content. Type APPROVE to proceed.",
      )) !== "APPROVE"
    )
      throw Error("Cancelled");
    const deviceId = NodeCrypto.randomUUID();
    const credentials = {
      clientId: await secret("Access Client ID"),
      clientSecret: await secret("Access Client Secret"),
      token: "",
    };
    const invite = await secret("Single-use invitation");
    const network = new Transport(url, credentials);
    const folder = NodePath.join(dir, "sync-backup-" + deviceId);
    NodeFS.mkdirSync(folder, { mode: 0o700 });
    await NodeSqlite.backup(source, NodePath.join(folder, "statev2.sqlite"));
    for (const f of ["client-settings.json", "settings.json"])
      if (NodeFS.existsSync(NodePath.join(dir, f)))
        NodeFS.copyFileSync(NodePath.join(dir, f), NodePath.join(folder, f));
    const result = await network.request("devices/register", {
      deviceId,
      name,
      invite,
      protocol: 1,
      version: JSON.parse(
        NodeFS.readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
      ).version,
      os: NodeOS.type(),
    });
    const profile = {
      url,
      name,
      deviceId,
      scopeId: result.scopeId,
      projects: ids,
      enabled: false,
      font: false,
      native: false,
    };
    await entry(deviceId).setPassword(
      JSON.stringify({ ...credentials, token: result.token, url, scopeId: result.scopeId }),
    );
    NodeFS.writeFileSync(file, JSON.stringify(profile), { flag: "wx", mode: 0o600 });
    console.log("Registered. Enable UPCode Sync in Settings > Connections.");
  } else {
    const profile = JSON.parse(NodeFS.readFileSync(file, "utf8"));
    const r = new Replica(dir, profile);
    try {
      if (action === "stage") {
        const [driver, threadId, nativeId, path] = args;
        if (!profile.enabled || !profile.native) throw Error("Enable native sync first");
        if (
          await ask(
            "Review the stopped rollout locally. Type TEXT or TOOLS to approve text or also function inputs and outputs.",
          ).then(async (approval) => {
            if (!["TEXT", "TOOLS"].includes(approval)) return false;
            await r.stageNative(source, path, threadId, nativeId, approval === "TOOLS", driver);
            return true;
          })
        )
          console.log("Queued for sync");
      } else if (action === "resume") {
        const [driver, threadId, nativeId, binary, workspace, isolatedHome] = args;
        if (!profile.enabled || !profile.native || NodeFS.existsSync(isolatedHome))
          throw Error("Enable native sync and select a fresh recovery home");
        const items = r.nativeItems(driver, nativeId, threadId);
        if (!items.length || !r.threads().some((t) => t.id === items[0].threadId))
          throw Error("No available thread");
        const home = NodePath.resolve(isolatedHome),
          cwd = NodePath.resolve(workspace);
        const auth = JSON.parse(await entry(profile.deviceId).getPassword());
        if (auth.url !== profile.url || auth.scopeId !== profile.scopeId)
          throw Error("Invalid profile");
        const net = new Transport(profile.url, auth);
        const claim = { id: NodeCrypto.randomUUID(), threadId, release: false };
        await net.request("sync/recovery", claim);
        try {
          const result = await restoreSession(
            { binary: NodePath.resolve(binary), home, cwd },
            items,
          );
          r.set("restored:" + fingerprint(items), result.state);
          console.log(result.state, result.nativeId, result.path, result.args);
        } finally {
          await net.request("sync/recovery", { ...claim, release: true });
        }
      } else if (action === "sessions") {
        console.table(
          source
            .prepare(
              "SELECT driver,thread_id,json_extract(payload_json,'$.nativeThreadRef.nativeId') native FROM orchestration_v2_projection_provider_threads WHERE driver IN ('codex','claudeAgent','opencode')",
            )
            .all(),
        );
        console.table(
          r.db
            .prepare(
              "SELECT json_extract(body,'$.driver') driver,json_extract(body,'$.threadId') thread_id,json_extract(body,'$.nativeId') imported FROM heads WHERE kind='session-head'",
            )
            .all(),
        );
      } else {
        const auth = JSON.parse(await entry(profile.deviceId).getPassword());
        if (auth.url !== profile.url || auth.scopeId !== profile.scopeId)
          throw Error("Invalid profile");
        const net = new Transport(profile.url, auth);
        if (action === "rotate") {
          const updated = {
            ...auth,
            clientId: await secret("New Access Client ID"),
            clientSecret: await secret("New Access Client Secret"),
          };
          const status = await new Transport(profile.url, updated).request("sync/status");
          if (status.id !== profile.deviceId || status.scopeId !== profile.scopeId)
            throw Error("Invalid device");
          await entry(profile.deviceId).setPassword(JSON.stringify(updated));
          console.log("Access token updated. Reconnect Sync.");
        } else if (action === "devices") console.table(await net.request("devices"));
        else if (action === "revoke" && (await ask("Confirm device ID to revoke")) === args[0])
          await net.request("devices/" + encodeURIComponent(args[0]) + "/revoke", {});
        else if (action === "rename") await net.request("devices/name", { name: args[0] });
        else
          throw Error(
            "Expected register, rotate, devices, rename, revoke, sessions, stage or resume",
          );
      }
    } finally {
      r.db.close();
    }
  }
} finally {
  source.close();
  rl.close();
}
