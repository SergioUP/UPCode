import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { HttpClient, HttpClientRequest, FetchHttpClient } from "effect/http";
import * as Schema from "effect/Schema";
import * as NetAddress from "effect/net/NetAddress";

const Frame = Schema.Struct({
  id: Schema.String,
  type: Schema.Literals(["open", "data", "close", "pair", "http"]),
  path: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  binary: Schema.optional(Schema.Boolean),
  method: Schema.optional(Schema.Literals(["GET", "POST"])),
  protocol: Schema.optional(Schema.String),
  authorization: Schema.optional(Schema.String),
  contentType: Schema.optional(Schema.String),
});
const decode = Schema.decodeUnknownSync(Frame);
const limit = 24 * 1024 * 1024;

// Even an authenticated relay cannot choose a destination or reach host administration.
export function allowedRequest(method: string, path: string) {
  if (method === "GET")
    return /^\/(?:\.well-known\/upcode\/environment|api\/(?:auth\/session|projects|orchestration\/(?:shell|threads\/(?:[\w.:-]|%3[Aa])+(?:\/(?:history|bounded))?))|api\/assets\/[\w.-]+\/[^/]+)$/.test(
      path,
    );
  return (
    method === "POST" &&
    (/^\/api\/attachments\/upload\/[\w.-]+$/.test(path) ||
      [
        "/oauth/token",
        "/api/auth/websocket-ticket",
        "/api/projects/mutate",
        "/api/pull-requests/diff",
      ].includes(path))
  );
}

/** Forward to the listening socket. Only wildcard binds need a loopback address. */
export function syncLocalOrigin(address: NetAddress.InetAddress) {
  if (!NetAddress.isUnspecified(address.address)) return NetAddress.formatUrlUnsafe(address);
  const loopback = NetAddress.isInetAddressV6(address)
    ? NetAddress.ipv6Loopback
    : NetAddress.ipv4Loopback;
  return new URL(`http://${NetAddress.formatUrlHost(loopback)}:${address.port}`).origin;
}

export function startTunnel(options: {
  origin: string;
  token: string;
  headers?: Record<string, string>;
  label: string;
  local: string;
  pair: () => Promise<string>;
  state: (state: "online" | "connecting" | "expired") => void;
}) {
  let stopped = false;
  let delay = 1000;
  const later = (ms: number, task: () => void) =>
    Effect.runFork(Effect.sleep(ms).pipe(Effect.andThen(Effect.sync(task))));
  let retry: Fiber.Fiber<void> | undefined;
  let active: WebSocket | undefined;
  function connect() {
    if (stopped) return;
    options.state("connecting");
    const endpoint = options.origin.replace(/^http/, "ws") + "/v1/host";
    const upstream =
      options.headers && Object.keys(options.headers).length
        ? new WebSocket(endpoint, { headers: options.headers })
        : new WebSocket(endpoint);
    active = upstream;
    const sockets = new Map<string, WebSocket>();
    const controller = new AbortController();
    const timeout = later(15000, () => upstream.close());
    let ready = false;
    function send(frame: object) {
      if (upstream.readyState !== WebSocket.OPEN) return;
      if (upstream.bufferedAmount > limit) return upstream.close();
      upstream.send(JSON.stringify(frame));
    }
    upstream.addEventListener("open", () => send({ token: options.token, label: options.label }));
    upstream.addEventListener("close", ({ code }) => {
      Effect.runFork(Fiber.interrupt(timeout));
      controller.abort();
      for (const local of sockets.values()) local.close();
      if (stopped) return;
      if (code === 4001 || code === 4002) return options.state("expired");
      options.state("connecting");
      retry = later(delay, connect);
      delay = Math.min(delay * 2, 30000);
    });
    upstream.addEventListener("message", ({ data }) => {
      try {
        const raw = JSON.parse(String(data));
        if (!ready && raw.type === "ready") {
          Effect.runFork(Fiber.interrupt(timeout));
          delay = 1000;
          ready = true;
          options.state("online");
          return;
        }
        if (!ready) return upstream.close();
        const frame = decode(raw);
        void handle(frame).catch(() => send({ id: frame.id, type: "close", status: 502 }));
      } catch {
        upstream.close();
      }
    });
    async function handle(frame: typeof Frame.Type) {
      const { id, type, path, method, body } = frame;
      if (type === "pair") return send({ id, credential: await options.pair() });
      if (type === "close") return sockets.get(id)?.close();
      if (type === "data") {
        const socket = sockets.get(id);
        if (!socket || !body || socket.bufferedAmount > limit) return socket?.close();
        const bytes = Buffer.from(body, "base64");
        const write = () => {
          if (socket.readyState === WebSocket.OPEN)
            socket.send(frame.binary ? bytes : bytes.toString());
        };
        if (socket.readyState === WebSocket.CONNECTING)
          socket.addEventListener("open", write, { once: true });
        else write();
        return;
      }
      if (!path || !/^\/[^/\\]/.test(path)) throw Error("Invalid route");
      const target = new URL(path, options.local);
      if (target.origin !== options.local || target.hash) throw Error("Invalid origin");
      if (type === "http") {
        if (!method || !allowedRequest(method, target.pathname)) return send({ id, status: 403 });
        const req = HttpClientRequest.make(method)(target.toString()).pipe(
          HttpClientRequest.setHeaders({
            ...(frame.protocol ? { "x-upcode-orchestration-protocol": frame.protocol } : {}),
            ...(frame.contentType ? { "content-type": frame.contentType } : {}),
            ...(frame.authorization ? { authorization: frame.authorization } : {}),
          }),
        );
        const { bytes, response } = await Effect.runPromise(
          Effect.gen(function* () {
            const client = yield* HttpClient.HttpClient;
            const response = yield* client.execute(
              method === "POST" && body
                ? HttpClientRequest.bodyUint8Array(
                    req,
                    Buffer.from(body, "base64"),
                    frame.contentType,
                  )
                : req,
            );
            const bytes = Buffer.from(yield* response.arrayBuffer);
            return { response, bytes };
          }).pipe(
            Effect.timeout("24 seconds"),
            Effect.provide(FetchHttpClient.layer),
            Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
          ),
          { signal: controller.signal },
        );
        if (bytes.length > limit * 0.73) return send({ id, status: 413 });
        return send({
          id,
          status: response.status,
          contentType: response.headers["content-type"],
          body: bytes.toString("base64"),
        });
      }
      if (target.pathname !== "/ws" || !target.searchParams.get("wsTicket") || sockets.has(id))
        throw Error("Invalid socket");
      target.protocol = "ws:";
      const socket = new WebSocket(target);
      sockets.set(id, socket);
      socket.binaryType = "arraybuffer";
      socket.addEventListener("message", (event) => {
        const binary = typeof event.data !== "string";
        const bytes = binary
          ? Buffer.from(event.data as ArrayBuffer)
          : Buffer.from(String(event.data));
        send({ type: "data", id, binary, body: bytes.toString("base64") });
      });
      socket.addEventListener("close", () => {
        sockets.delete(id);
        send({ type: "close", id });
      });
    }
  }
  connect();
  return () => {
    stopped = true;
    if (retry) Effect.runFork(Fiber.interrupt(retry));
    active?.close();
  };
}
