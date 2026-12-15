// Opt-in sidecar. Every phone gets a separate UPCode RPC client and its own server permissions.
import { setTimeout as delay } from "node:timers/promises";
import { Effect, Fiber, Layer, Queue, Schedule, Schema, Stream } from "effect";
import { Socket } from "effect/socket";
import { RpcClient, RpcSerialization } from "effect/rpc";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  ORCHESTRATION_PROTOCOL_HEADER,
  WsRpcGroup,
  OrchestrationV2Command,
  OrchestrationV2ThreadLaunchInput,
  OrchestrationV2ThreadHistoryPage,
  ThreadId,
  type OrchestrationV2ShellStreamItem,
  type OrchestrationV2ThreadShell,
  type OrchestrationV2TurnItem,
} from "@upcode/contracts";

type Input = Record<string, unknown>;
type Send = (body: object) => void;

function required(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 32000)
    throw Error("Invalid input");
  return value;
}

export function command(r: Input) {
  const common = { commandId: required(r.id), threadId: required(r.threadId) };
  const parse = Schema.decodeUnknownSync(OrchestrationV2Command);
  switch (r.type) {
    case "send":
      return parse({
        ...common,
        type: "message.dispatch",
        messageId: common.commandId,
        createdBy: "user",
        creationSource: "mobile",
        text: required(r.text),
        attachments: [],
        dispatchMode: { type: "start_immediately" },
      });
    case "stop":
      return parse({ ...common, type: "run.interrupt", runId: required(r.runId) });
    case "answer":
      return parse({
        ...common,
        type: "runtime-request.respond",
        requestId: required(r.requestId),
        ...(r.decision ? { decision: required(r.decision) } : { answers: r.answers ?? null }),
      });
    case "pin":
    case "unpin":
    case "archive":
    case "unarchive":
      return parse({ ...common, type: "thread." + r.type });
    default:
      throw Error("Unsupported operation");
  }
}

function thread(t: OrchestrationV2ThreadShell) {
  return {
    id: t.id,
    title: t.title,
    projectId: t.projectId,
    model: t.modelSelection.model,
    provider: t.providerInstanceId,
    status: t.status,
    run: t.activeRunId,
    pending: t.pendingRuntimeRequest,
    branch: t.branch,
    worktree: t.worktreePath,
    updated: t.updatedAt,
    pinned: !!t.pinnedAt,
    archived: !!t.archivedAt,
    pr: t.linkedPullRequest?.url ?? t.branchPullRequest?.url,
    preview: t.latestVisibleMessage?.text.slice(0, 180),
  };
}
export function shellFrame(item: Extract<OrchestrationV2ShellStreamItem, { kind: "snapshot" }>) {
  // Identity enrichment only lists resolved roots. It never replaces threads.
  if (item.resolvedRepositoryIdentityRoots !== undefined) return;
  return {
    type: "shell",
    projects: item.snapshot.projects.map(({ id, title }) => ({ id, title })),
    threads: item.snapshot.threads.map(thread),
  };
}

function row(item: OrchestrationV2TurnItem) {
  const base = { id: item.id, type: item.type, ordinal: item.ordinal };
  switch (item.type) {
    case "user_message":
    case "assistant_message":
      return {
        ...base,
        text: item.text,
        streaming: item.type === "assistant_message" && item.streaming,
      };
    case "approval_request":
      return {
        ...base,
        requestId: item.requestId,
        text: item.prompt,
        kind: item.requestKind,
        options: item.options,
      };
    case "user_input_request":
      return { ...base, requestId: item.requestId, questions: item.questions };
    case "file_change":
      return { ...base, text: item.fileName, detail: item.diffStr?.slice(0, 24000) };
    case "command_execution":
      return { ...base, text: item.input, detail: item.output?.slice(-12000), exit: item.exitCode };
    case "todo_list":
      return { ...base, steps: item.steps };
    case "proposed_plan":
      return { ...base, text: item.markdown };
    case "error":
      return { ...base, text: item.failure.message };
    case "system_notice":
      return { ...base, text: item.message };
    case "checkpoint":
      return item.files.length
        ? {
            ...base,
            text: "Cambios",
            detail: item.files
              .map((f) => f.path + "  +" + f.additions + " −" + f.deletions)
              .join("\n"),
          }
        : null;
    default:
      return null;
  }
}

async function openSession(origin: string, auth: string) {
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(origin + path, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error(String(response.status));
    return (await response.json()) as Input;
  };
  const env = await request("/.well-known/upcode/environment");
  if (env.orchestrationProtocolVersion !== ORCHESTRATION_PROTOCOL_VERSION) throw Error("protocol");
  const pair = auth.startsWith("Pair ");
  const token = pair
    ? required(
        (
          await request("/oauth/token", {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
              subject_token: auth.slice(5),
              subject_token_type: "urn:upcode:params:oauth:token-type:environment-bootstrap",
              requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
            }),
          })
        ).access_token,
      )
    : required(auth.slice(7));
  const headers = {
    Authorization: "Bearer " + token,
    [ORCHESTRATION_PROTOCOL_HEADER]: String(ORCHESTRATION_PROTOCOL_VERSION),
  };
  const { ticket } = await request("/api/auth/websocket-ticket", { method: "POST", headers });
  const session = await request("/api/auth/session", { headers });
  const ws = new URL("/ws", origin);
  ws.protocol = "ws:";
  ws.searchParams.set("orchestrationProtocol", String(ORCHESTRATION_PROTOCOL_VERSION));
  ws.searchParams.set("wsTicket", required(ticket));
  const history = async (threadId: string, cursor: string) => {
    if (!/^[a-zA-Z0-9._:-]+$/.test(threadId) || threadId === "." || threadId === "..")
      throw Error("Invalid thread");
    const data = await request(
      "/api/orchestration/threads/" +
        encodeURIComponent(threadId) +
        "/history?" +
        new URLSearchParams({ cursor }),
      { headers },
    );
    return Schema.decodeUnknownSync(Schema.toCodecJson(OrchestrationV2ThreadHistoryPage))(data);
  };
  return {
    url: ws.href,
    history,
    ready: {
      type: "ready",
      version: 1,
      environment: env.environmentId,
      label: env.label,
      server: env.serverVersion,
      permissions: session.permissions ?? session.scopes,
      token: pair ? token : undefined,
    },
  };
}

function rpc(
  url: string,
  queue: Queue.Queue<Input>,
  send: Send,
  history: Awaited<ReturnType<typeof openSession>>["history"],
) {
  // Match client-runtime. An expired one-shot ticket must never be retried.
  const layer = RpcClient.layerProtocolSocket({
    pingTimeout: "15 seconds",
    retryPolicy: Schedule.recurs(0),
  }).pipe(
    Layer.provide(
      Socket.layerWebSocket(url).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    ),
    Layer.provide(RpcSerialization.layerJson),
  );
  return Effect.gen(function* () {
    const client = yield* RpcClient.make(WsRpcGroup);
    const shell = client["orchestration.subscribeShell"]({}).pipe(
      Stream.runForEach((item) =>
        Effect.sync(() => {
          switch (item.kind) {
            case "snapshot": {
              const frame = shellFrame(item);
              if (frame) send(frame);
              break;
            }
            case "thread.updated":
              send({ type: "thread", thread: thread(item.thread) });
              break;
            case "thread.removed":
              send({ type: "removed", id: item.threadId, location: item.location });
              break;
            case "project.updated":
              send({ type: "project", id: item.project.id, title: item.project.title });
              break;
            case "project.removed":
              send({ type: "projectRemoved", id: item.projectId });
              break;
          }
        }),
      ),
    );
    yield* client["server.getConfig"]({}).pipe(
      Effect.tap((config) =>
        Effect.sync(() =>
          send({
            type: "models",
            models: config.providers
              .filter((p) => p.enabled && p.installed && p.status !== "error")
              .flatMap((p) =>
                p.models.map((m) => ({ provider: p.instanceId, model: m.slug, name: m.name })),
              ),
          }),
        ),
      ),
      Effect.ignore,
      Effect.forkChild,
    );
    yield* client["orchestration.subscribeArchivedShell"]({}).pipe(
      Stream.runForEach((item) =>
        Effect.sync(() => {
          if (item.kind === "snapshot")
            send({ type: "archives", threads: item.snapshot.threads.map(thread) });
          else if (item.kind === "thread.updated")
            send({ type: "thread", thread: thread(item.thread) });
          else if (item.kind === "thread.removed")
            send({ type: "removed", id: item.threadId, location: "archive" });
        }),
      ),
      Effect.ignore,
      Effect.forkChild,
    );
    let watch: Fiber.Fiber<void, unknown> | undefined;
    let activeThread = "",
      cursor: string | null = null,
      turnCount = 0;
    const processRequest = (r: Input) =>
      Effect.gen(function* () {
        const id = required(r.id);
        if (r.type === "watch" && r.older === true) {
          if (!cursor || activeThread !== r.threadId) throw Error("No history");
          const page = yield* Effect.promise(() => history(activeThread, required(cursor)));
          cursor = page.nextCursor;
          send({
            type: "older",
            id,
            threadId: activeThread,
            rows: page.items.map((x) => row(x.item)).filter(Boolean),
            more: page.hasMoreHistory,
          });
          return;
        }
        if (r.type === "diff") {
          if (!turnCount || activeThread !== r.threadId) throw Error("No checkpoint");
          const result = yield* client["orchestration.getFullThreadDiff"]({
            threadId: ThreadId.make(activeThread),
            toTurnCount: turnCount,
          });
          send({
            type: "diff",
            id,
            threadId: activeThread,
            text: result.diff.slice(0, 120000),
            truncated: result.diff.length > 120000,
          });
          return;
        }
        if (r.type === "watch" || r.type === "unwatch") {
          if (watch) yield* Fiber.interrupt(watch);
          activeThread = "";
          cursor = null;
          turnCount = 0;
          if (r.type === "unwatch") return;
          const threadId = ThreadId.make(required(r.threadId));
          activeThread = threadId;
          const emit = (data: object) => send({ id, threadId, ...data });
          watch = yield* client["orchestration.subscribeThread"]({
            threadId,
            acceptBoundedSnapshot: true,
          }).pipe(
            Stream.runForEach((item) =>
              Effect.sync(() => {
                if (item.kind === "snapshot") {
                  const p = item.projection;
                  cursor = item.historyCursor ?? null;
                  turnCount = p.checkpoints.reduce((n, c) => Math.max(n, c.appRunOrdinal ?? 0), 0);
                  emit({
                    type: "history",
                    more: item.hasMoreHistory,
                    requests: p.runtimeRequests.map((q) => ({
                      id: q.id,
                      status: q.status,
                      resumable: q.responseCapability.type !== "not_resumable",
                    })),
                    rows: p.visibleTurnItems.map((x) => row(x.item)).filter(Boolean),
                  });
                } else if (item.kind === "event") {
                  const e = item.event;
                  if (e.type === "checkpoint.captured")
                    turnCount = Math.max(turnCount, e.payload.appRunOrdinal ?? 0);
                  if (e.type === "turn-item.updated") {
                    const value = row(e.payload);
                    if (value) emit({ type: "row", row: value, sequence: item.sequence });
                  }
                  if (e.type === "runtime-request.updated")
                    emit({
                      type: "request",
                      requestId: e.payload.id,
                      status: e.payload.status,
                      resumable: e.payload.responseCapability.type !== "not_resumable",
                    });
                }
              }),
            ),
            Effect.catchCause(() => Effect.sync(() => emit({ type: "error", operation: "watch" }))),
            Effect.forkScoped,
          );
          return;
        }
        if (r.type === "tasks") {
          const { tasks } = yield* client["scheduledTasks.list"]({});
          send({
            type: "tasks",
            id,
            tasks: tasks.map((t) => ({
              title: t.title,
              mission: t.intelligenceMission,
              status: t.lastRunStatus,
              enabled: t.enabled,
              threadId: t.lastDispatchThreadId ?? t.threadId,
            })),
          });
          return;
        }
        if (r.type === "launch") {
          const input = Schema.decodeUnknownSync(OrchestrationV2ThreadLaunchInput)({
            commandId: id,
            creationSource: "mobile",
            projectId: r.projectId,
            title: required(r.title),
            modelSelection: { instanceId: r.provider, model: r.model },
            runtimeMode: "approval-required",
            interactionMode: "default",
            workspaceStrategy: { type: "root" },
          });
          const result = yield* client["orchestration.launchThread"](input);
          send({ id, type: "launched", threadId: result.threadId });
          return;
        }
        yield* client["orchestration.dispatchCommand"](command(r));
        send({ id, type: "ok" });
      });
    const commands = Effect.forever(
      Effect.gen(function* () {
        const r = yield* Queue.take(queue);
        yield* processRequest(r).pipe(
          Effect.timeout("20 seconds"),
          Effect.catchCause(() =>
            Effect.sync(() => send({ type: "error", operation: r.type, id: r.id })),
          ),
        );
      }),
    );
    yield* Effect.raceFirst(shell, commands);
  }).pipe(Effect.scoped, Effect.provide(layer));
}

export function endpoints(origin: string, relay: string, alias: string, development: boolean) {
  const host = new URL(origin),
    remote = new URL(relay);
  if (
    host.origin !== origin ||
    host.protocol !== "http:" ||
    host.hostname !== "127.0.0.1" ||
    remote.username ||
    remote.password ||
    remote.search ||
    remote.hash ||
    remote.pathname !== "/" ||
    !(
      remote.protocol === "wss:" ||
      (development && remote.protocol === "ws:" && remote.hostname === "127.0.0.1")
    ) ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(alias)
  )
    throw Error("Invalid connector configuration");
  return new URL("/v1/host/" + alias, remote);
}

async function connect(origin: string, url: URL, key: string) {
  const channels = new Map<string, { cancel: AbortController; queue: Queue.Queue<Input> }>();
  // Node's native Undici WebSocket also accepts WebSocketInit with headers.
  const ws = new WebSocket(url, {
    headers: { Authorization: "Bearer " + key },
  } as unknown as string[]);
  const close = (id: string) => {
    channels.get(id)?.cancel.abort();
    channels.delete(id);
  };
  const finished = new Promise<void>((resolve) => {
    ws.onclose = () => resolve();
    ws.onerror = () => resolve();
  });
  ws.onopen = () => console.info("Connector online");
  ws.onmessage = ({ data }) => {
    try {
      const frame = JSON.parse(String(data)) as Input;
      const channel = required(frame.channel);
      const send = (body: object) => {
        if (ws.readyState !== WebSocket.OPEN || !channels.has(channel)) return;
        const message = JSON.stringify({ channel, body });
        if (Buffer.byteLength(message) > 2000000) {
          ws.send(JSON.stringify({ channel, body: { type: "error", operation: "size" } }));
          return;
        }
        if (ws.bufferedAmount > 4000000) {
          ws.close();
          return;
        }
        ws.send(message);
      };
      if (frame.type === "close") return close(channel);
      if (frame.type === "request") {
        const active = channels.get(channel);
        if (active && !Queue.offerUnsafe(active.queue, frame.body as Input))
          send({ type: "error", operation: "busy" });
        return;
      }
      if (frame.type !== "open" || channels.has(channel)) return;
      const cancel = new AbortController(),
        queue = Effect.runSync(Queue.bounded<Input>(32));
      channels.set(channel, { cancel, queue });
      void openSession(origin, required(frame.auth))
        .then(async ({ url, ready, history }) => {
          if (cancel.signal.aborted) return;
          send(ready);
          await Effect.runPromiseExit(rpc(url, queue, send, history), { signal: cancel.signal });
          send({ type: "closed" });
        })
        .catch((error: unknown) =>
          send({
            type:
              error instanceof Error && error.message === "protocol" ? "incompatible" : "denied",
          }),
        )
        .finally(() => close(channel));
    } catch {
      ws.close();
    }
  };
  await finished;
  for (const id of channels.keys()) close(id);
}

if (import.meta.main) {
  const env = process.env;
  const origin = required(env.UPCODE_LOCAL_ORIGIN),
    key = required(env.UPCODE_CONNECT_KEY);
  const remote = endpoints(
    origin,
    required(env.UPCODE_CONNECT_URL),
    required(env.UPCODE_CONNECT_ID),
    env.NODE_ENV === "development",
  );
  if (key.length < 32) throw Error("Invalid connector key");
  let backoff = 1000;
  for (;;) {
    const start = Date.now();
    try {
      await connect(origin, remote, key);
    } catch {
      console.warn("Connector unavailable");
    }
    if (Date.now() - start > 30000) backoff = 1000;
    await delay(backoff + Math.random() * 400);
    backoff = Math.min(backoff * 2, 30000);
  }
}
