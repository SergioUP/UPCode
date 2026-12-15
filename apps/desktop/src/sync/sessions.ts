// @effect-diagnostics nodeBuiltinImport:off - Node-only adapters also run in the enrollment CLI.
// @effect-diagnostics globalDate:off - convert provider epoch and ISO timestamps.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import { readNative, resumeNative, validId, writeRollout, type NativeItem } from "./codex.ts";

export type Driver = "codex" | "claudeAgent" | "opencode";
export type SessionItem = NativeItem & {
  driver: Driver;
  sourceId: string;
  completedAt: string;
  model: string;
  provider: string;
};
type Source = { threadId: string; nativeId: string; path: string; tools: boolean };
type Destination = { binary: string; home: string; cwd: string };
export type Continuity = "native-resumed" | "imported" | "context-restored" | "unavailable";
type Result = { state: Continuity; nativeId: string; path: string; args: string[] };
interface SessionAdapter {
  identify: (id: string) => boolean;
  export: (source: Source) => AsyncIterable<SessionItem>;
  restore: (dest: Destination, items: SessionItem[]) => Promise<Result>;
}
const run = NodeUtil.promisify(NodeChildProcess.execFile);
const digest = (s: string) => NodeCrypto.createHash("sha256").update(s).digest("hex");
export const sessionKey = (driver: Driver, nativeId: string, threadId: string) =>
  digest(JSON.stringify([threadId, driver, nativeId]));
export const fingerprint = (items: SessionItem[]) => digest(JSON.stringify(items));
function label(value: unknown) {
  if (typeof value !== "string" || !/^[-a-zA-Z0-9._:/]{1,120}$/.test(value))
    throw Error("Invalid model or provider");
  return value;
}
const codex: SessionAdapter = {
  identify: validId,
  async *export(s) {
    for await (const item of readNative(s.path, s.threadId, s.nativeId, s.tools)) {
      yield {
        ...item,
        driver: "codex",
        sourceId: "",
        completedAt: "",
        model: "",
        provider: "openai",
      };
    }
  },
  async restore(d, items) {
    const first = items[0]!;
    const version = await run(d.binary, ["--version"], { windowsHide: true, timeout: 10000 });
    if (!version.stdout.trim().endsWith(" " + first.version)) throw Error("Codex version mismatch");
    const path = await writeRollout(d.home, d.cwd, items);
    const result = await resumeNative(d.binary, d.home, d.cwd, path, first.nativeId);
    return { state: "native-resumed", nativeId: result.id, path, args: ["resume", result.id] };
  },
};

const claude: SessionAdapter = {
  identify: validId,
  async *export(s) {
    let previous: string | null = null;
    for (const line of (await NodeFSP.readFile(s.path, "utf8")).split(/\r?\n/).filter(Boolean)) {
      const row = JSON.parse(line);
      if (row.type !== "user" && row.type !== "assistant") {
        if (row.type === "system" && row.subtype === "compact_boundary")
          throw Error("Compacted Claude session");
        continue;
      }
      if (
        row.sessionId !== s.nativeId ||
        row.isSidechain ||
        row.isMeta ||
        !validId(row.uuid) ||
        row.parentUuid !== previous
      )
        throw Error("Unsupported Claude lineage");
      previous = row.uuid;
      const content = row.message.content;
      const text =
        typeof content === "string"
          ? content
          : content
              .map((v: { type: string; text: string }) => {
                if (v.type !== "text" || typeof v.text !== "string")
                  throw Error("Only Claude text transcripts are supported");
                return v.text;
              })
              .join("\n");
      yield {
        threadId: s.threadId,
        nativeId: s.nativeId,
        version: label(row.version),
        driver: "claudeAgent",
        sourceId: row.uuid,
        completedAt: "",
        role: row.type,
        createdAt: new Date(row.timestamp).toISOString(),
        text,
        type: "message",
        callId: "",
        name: "",
        model: row.type === "assistant" ? label(row.message.model) : "",
        provider: "anthropic",
      };
    }
  },
  async restore(d, items) {
    const first = items[0]!;
    const version = await run(d.binary, ["--version"], { windowsHide: true, timeout: 10000 });
    if (!version.stdout.startsWith(first.version + " ")) throw Error("Claude version mismatch");
    const path = NodePath.join(d.home, first.nativeId + ".jsonl");
    const rows = items.map((i, n) => {
      if (!validId(i.sourceId) || i.type !== "message") throw Error("Invalid Claude transcript");
      return JSON.stringify({
        sessionId: i.nativeId,
        uuid: i.sourceId,
        parentUuid: items[n - 1]?.sourceId ?? null,
        cwd: d.cwd,
        isSidechain: false,
        userType: "external",
        version: i.version,
        timestamp: i.createdAt,
        type: i.role,
        message:
          i.role === "user"
            ? { role: "user", content: i.text }
            : {
                role: "assistant",
                type: "message",
                id: "msg_" + i.sourceId.replaceAll("-", ""),
                model: label(i.model),
                content: [{ type: "text", text: i.text }],
                stop_reason: "end_turn",
              },
      });
    });
    await NodeFSP.writeFile(path, rows.join("\n") + "\n", { flag: "wx", mode: 0o600 });
    return { state: "imported", nativeId: first.nativeId, path, args: ["--resume", path] };
  },
};
export function openCodeEnv(home: string) {
  return {
    ...process.env,
    XDG_DATA_HOME: home,
    XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: home,
    XDG_STATE_HOME: home,
    OPENCODE_TEST_HOME: home,
    HOME: home,
    USERPROFILE: home,
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
    OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
  };
}
const openCode: SessionAdapter = {
  identify: (id) => /^ses_[A-Za-z0-9]{1,80}$/.test(id),
  async *export(s) {
    const data = JSON.parse(await NodeFSP.readFile(s.path, "utf8"));
    if (data.info.id !== s.nativeId || data.info.parentID) throw Error("Invalid OpenCode session");
    for (const m of data.messages) {
      if (m.type === "idle") continue;
      if (
        !/^msg_[a-zA-Z0-9]+$/.test(m.id) ||
        !["assistant", "user"].includes(m.type) ||
        m.files?.length ||
        m.agents?.length ||
        m.skills?.length
      )
        throw Error("Unsupported OpenCode record");
      const assistant = m.type === "assistant";
      if (assistant && (!m.time.completed || m.finish !== "stop"))
        throw Error("Only completed OpenCode messages can be restored");
      const text = assistant
        ? m.content
            .map((c: { type: string; text: string }) => {
              if (c.type !== "text" || typeof c.text !== "string")
                throw Error("Only OpenCode text transcripts are supported");
              return c.text;
            })
            .join("\n")
        : m.text;
      yield {
        threadId: s.threadId,
        nativeId: s.nativeId,
        version: "2",
        driver: "opencode",
        sourceId: m.id,
        completedAt: assistant ? new Date(m.time.completed).toISOString() : "",
        role: m.type,
        createdAt: new Date(m.time.created).toISOString(),
        text,
        type: "message",
        callId: "",
        name: assistant ? label(m.agent) : "",
        model: assistant ? label(m.model.id) : "",
        provider: assistant ? label(m.model.providerID) : "",
      };
    }
  },
  async restore(d, items) {
    const first = items[0]!;
    const path = NodePath.join(d.home, "session.json");
    const options = {
      env: openCodeEnv(d.home),
      cwd: d.cwd,
      windowsHide: true,
      timeout: 30000,
      maxBuffer: 16000000,
    };
    const version = await run(d.binary, ["--version"], options);
    if (!/\bv?2\./.test(version.stdout)) throw Error("OpenCode 2 required");
    const messages = items.map((i) => {
      if (!/^msg_[a-zA-Z0-9]+$/.test(i.sourceId) || i.type !== "message")
        throw Error("Invalid OpenCode message");
      const base = { id: i.sourceId, type: i.role, time: { created: Date.parse(i.createdAt) } };
      return i.role === "user"
        ? { ...base, text: i.text }
        : {
            ...base,
            time: { ...base.time, completed: Date.parse(i.completedAt) },
            finish: "stop",
            model: { id: label(i.model), providerID: label(i.provider) },
            agent: label(i.name),
            content: [{ type: "text", text: i.text }],
          };
    });
    const info = {
      id: first.nativeId,
      projectID: digest(d.cwd).slice(0, 40),
      location: { directory: d.cwd },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: Date.parse(first.createdAt), updated: Date.parse(items.at(-1)!.createdAt) },
    };
    await NodeFSP.writeFile(path, JSON.stringify({ info, messages }), { flag: "wx", mode: 0o600 });
    await run(d.binary, ["session", "import", "--standalone", path, "--directory", d.cwd], options);
    const exported = await run(
      d.binary,
      ["session", "export", "--standalone", first.nativeId],
      options,
    );
    const check = JSON.parse(exported.stdout);
    if (
      check.info.id !== first.nativeId ||
      check.messages.length !== items.length ||
      items.some(
        (i, n) =>
          i.sourceId !== check.messages[n].id ||
          (check.messages[n].text ?? check.messages[n].content?.[0]?.text) !== i.text,
      )
    )
      throw Error("OpenCode verification failed");
    return {
      state: "imported",
      nativeId: first.nativeId,
      path,
      args: ["--standalone", "--session", first.nativeId],
    };
  },
};
export const adapters: Record<Driver, SessionAdapter> = {
  codex,
  claudeAgent: claude,
  opencode: openCode,
};
export async function restoreSession(d: Destination, items: SessionItem[]) {
  const first = items[0];
  if (
    !first ||
    !Object.hasOwn(adapters, first.driver) ||
    !adapters[first.driver].identify(first.nativeId)
  )
    throw Error("Unsupported driver");
  if (
    items.some(
      (i) =>
        i.driver !== first.driver ||
        i.nativeId !== first.nativeId ||
        i.threadId !== first.threadId ||
        i.version !== first.version ||
        !["user", "assistant", ""].includes(i.role),
    )
  )
    throw Error("Mixed sessions");
  // Exclusive creation prevents collisions with any existing provider store.
  await NodeFSP.mkdir(d.home, { mode: 0o700 });
  return adapters[first.driver].restore(d, items);
}
export function continuation(items: SessionItem[], driver: Driver, model: string) {
  const last = items.at(-1);
  if (!last || !Object.hasOwn(adapters, driver)) throw Error("Missing session");
  const same = last.driver === driver;
  return {
    driver,
    model: label(model),
    threadId: last.threadId,
    nativeId: same ? last.nativeId : null,
    mode: same ? "native-candidate" : "context-restored",
    context: same
      ? []
      : items.filter((i) => i.type === "message").map((i) => ({ role: i.role, text: i.text })),
  } as const;
}
