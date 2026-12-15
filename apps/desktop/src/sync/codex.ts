// @effect-diagnostics nodeBuiltinImport:off - shared Node client used by the standalone enrollment and recovery tools.
// @effect-diagnostics globalDate:off - rollout timestamps use the Codex ISO wire format.
// @effect-diagnostics globalTimers:off - Node timers are cancelled with the socket, process or desktop service.
import * as NodeTimers from "node:timers";
import * as NodeReadline from "node:readline";
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

export type NativeItem = {
  threadId: string;
  nativeId: string;
  createdAt: string;
  version: string;
  type: "message" | "function_call" | "function_call_output";
  role: "" | "user" | "assistant";
  text: string;
  name: string;
  callId: string;
};

export const validId = (id: string) => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);

// A rollout may include local developer instructions, encrypted reasoning and machine credentials.
// Reconstruct only text and explicitly approved tool exchanges.
export async function* readNative(
  path: string,
  threadId: string,
  nativeId: string,
  tools: boolean,
) {
  if (!validId(nativeId)) throw Error("Invalid native ID");
  const input = NodeFS.createReadStream(path);
  const lines = NodeReadline.createInterface({ input, crlfDelay: Infinity });
  let version = "";
  try {
    for await (const line of lines) {
      const row = JSON.parse(line);
      const p = row.payload;
      if (row.type === "session_meta") {
        if (p.id !== nativeId || p.model_provider !== "openai" || typeof p.cli_version !== "string")
          throw Error("Unsupported session");
        version = p.cli_version;
      }
      if (!version) throw Error("Missing session metadata");
      if (row.type === "compacted" || (row.type === "event_msg" && p.type === "thread_rolled_back"))
        throw Error("History changed");
      if (row.type !== "response_item") continue;
      const base = {
        threadId,
        nativeId,
        version,
        createdAt: new Date(row.timestamp).toISOString(),
      };
      if (p.type === "message" && (p.role === "user" || p.role === "assistant")) {
        const text = p.content
          .map((c: { type: string; text: string }) => {
            if (!["input_text", "output_text"].includes(c.type) || typeof c.text !== "string")
              throw Error("Unsupported content");
            return c.text;
          })
          .join("\n");
        yield {
          ...base,
          type: "message",
          role: p.role,
          text,
          name: "",
          callId: "",
        } satisfies NativeItem;
      } else if (p.type === "function_call" || p.type === "function_call_output") {
        if (!tools) throw Error("Tool consent required");
        const call = p.type === "function_call";
        const text = call ? p.arguments : p.output;
        if (
          typeof text !== "string" ||
          typeof p.call_id !== "string" ||
          (call && typeof p.name !== "string")
        )
          throw Error("Unsupported tool");
        yield {
          ...base,
          type: p.type,
          role: "",
          text,
          callId: p.call_id,
          name: call ? p.name : "",
        } satisfies NativeItem;
      } else if (p.type !== "reasoning" && p.type !== "message")
        throw Error("Unsupported response item");
    }
  } finally {
    lines.close();
    input.destroy();
  }
}

export async function writeRollout(home: string, cwd: string, items: NativeItem[]) {
  const first = items[0];
  if (!first || !validId(first.nativeId)) throw Error("Missing native session");
  const id = first.nativeId;
  const stamp = new Date(first.createdAt).toISOString();
  const dir = NodePath.join(home, "sessions", ...stamp.slice(0, 10).split("-"));
  await NodeFSP.mkdir(dir, { recursive: true });
  const path = NodePath.join(
    dir,
    "rollout-" + stamp.slice(0, 19).replaceAll(":", "-") + "-" + id + ".jsonl",
  );
  if (NodeFS.existsSync(path)) throw Error("Session already present");
  const rows: unknown[] = [
    {
      timestamp: stamp,
      type: "session_meta",
      payload: {
        id,
        timestamp: stamp,
        cwd,
        originator: "upcode_sync",
        cli_version: first.version,
        source: "cli",
        model_provider: "openai",
      },
    },
  ];
  const pending = new Set<string>();
  for (const item of items) {
    if (item.nativeId !== id || item.threadId !== first.threadId || item.version !== first.version)
      throw Error("Mixed sessions");
    const timestamp = new Date(item.createdAt).toISOString();
    if (item.type === "message") {
      const user = item.role === "user";
      if (!user && item.role !== "assistant") throw Error("Invalid role");
      if (user)
        rows.push({
          timestamp,
          type: "event_msg",
          payload: {
            type: "user_message",
            message: item.text,
            images: [],
            local_images: [],
            text_elements: [],
          },
        });
      rows.push({
        timestamp,
        type: "response_item",
        payload: {
          type: "message",
          role: item.role,
          content: [{ type: user ? "input_text" : "output_text", text: item.text }],
        },
      });
      if (!user)
        rows.push({
          timestamp,
          type: "event_msg",
          payload: { type: "agent_message", message: item.text },
        });
    } else if (item.type === "function_call") {
      pending.add(item.callId);
      rows.push({
        timestamp,
        type: "response_item",
        payload: { type: item.type, call_id: item.callId, name: item.name, arguments: item.text },
      });
    } else if (item.type === "function_call_output" && pending.delete(item.callId)) {
      rows.push({
        timestamp,
        type: "response_item",
        payload: { type: item.type, call_id: item.callId, output: item.text },
      });
    } else throw Error("Incomplete tool exchange");
  }
  if (pending.size) throw Error("Pending tool");
  await NodeFSP.writeFile(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  return path;
}

// Explicit user action only. Keep the executable, cwd and destination home local.
export async function resumeNative(
  binary: string,
  home: string,
  cwd: string,
  path: string,
  threadId: string,
) {
  const child = NodeChildProcess.spawn(binary, ["app-server", "--listen", "stdio://"], {
    cwd,
    env: { ...process.env, CODEX_HOME: home },
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const reader = NodeReadline.createInterface({ input: child.stdout });
  const send = (request: unknown) => child.stdin.write(JSON.stringify(request) + "\n");
  try {
    return await new Promise<{ id: string; turns: number; messages: string[] }>(
      (resolve, reject) => {
        child.once("error", reject);
        child.stdin.once("error", reject);
        child.once("exit", () => reject(Error("Codex stopped")));
        const timer = NodeTimers.setTimeout(() => child.kill(), 30000);
        child.once("exit", () => clearTimeout(timer));
        reader.on("line", (line) => {
          try {
            const r = JSON.parse(line);
            if (r.error) return reject(Error("Codex rejected resume: " + r.error.code));
            if (r.id === 1) {
              send({ method: "initialized", params: {} });
              send({
                method: "thread/resume",
                id: 2,
                params: {
                  threadId,
                  path,
                  cwd,
                  approvalPolicy: "never",
                  sandbox: "read-only",
                  excludeTurns: false,
                },
              });
            } else if (r.id === 2) {
              const t = r.result.thread;
              if (t.id !== threadId || !t.turns?.length)
                return reject(Error("Native history unavailable"));
              resolve({
                id: t.id,
                turns: t.turns.length,
                messages: t.turns.flatMap((turn: { items: { text?: string }[] }) =>
                  turn.items.map((i) => i.text).filter(Boolean),
                ),
              });
            }
          } catch {
            reject(Error("Invalid response"));
          }
        });
        send({
          id: 1,
          method: "initialize",
          params: {
            clientInfo: { name: "upcode_sync", title: "UPCode Sync", version: "1.0.0" },
            capabilities: { experimentalApi: true },
          },
        });
      },
    );
  } finally {
    reader.close();
    child.kill();
  }
}
