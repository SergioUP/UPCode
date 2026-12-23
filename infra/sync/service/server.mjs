import * as NodeHttp from "node:http";
import * as NodeCrypto from "node:crypto";
import * as NodeSqlite from "node:sqlite";
import { WebSocketServer, WebSocket } from "ws";
import { createEnrollment, readProfiles } from "./enrollment.mjs";
import { account } from "./account.mjs";

const hash = (value) => NodeCrypto.createHash("sha256").update(value).digest("hex");
const random = () => NodeCrypto.randomBytes(32).toString("hex");
const max = 24 * 1024 * 1024;
const descriptor = "/.well-known/upcode/environment";
const send = (ws, frame) => {
  if (ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > max) return ws.terminate();
  ws.send(JSON.stringify(frame));
};

async function read(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw Error("Too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createSync({
  email,
  passwordHash,
  file,
  lifetimeDays = 30,
  enrollmentProfiles,
  enrollmentClock,
}) {
  const check = account(email, passwordHash);
  if (!(lifetimeDays > 0 && lifetimeDays <= 365)) throw Error("Invalid session lifetime");
  const db = new NodeSqlite.DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner TEXT, role TEXT, env TEXT, expires INTEGER)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS bindings (id TEXT PRIMARY KEY, parent TEXT, grantHash TEXT, bearer TEXT)",
  );
  const owner = hash(email + passwordHash);
  const hosts = new Map(),
    clients = new Map(),
    pending = new Map(),
    tickets = new Map();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: max,
    perMessageDeflate: false,
  });
  const session = (id) =>
    db
      .prepare("SELECT * FROM sessions WHERE id=? AND owner=? AND expires>?")
      .get(id, owner, Date.now());
  const route = (path) => {
    const match = /^\/sync\/([a-f0-9]{64})(\/.*)$/.exec(path);
    if (!match) return;
    const client = session(match[1]);
    if (client?.role !== "route") return;
    const binding = db
      .prepare("SELECT parent, grantHash AS grant, bearer FROM bindings WHERE id=?")
      .get(client.id);
    if (!binding || !session(binding.parent)) return;
    return { client: { ...client, ...binding }, path: match[2] };
  };
  function closeClient(id) {
    const c = clients.get(id);
    if (!c) return;
    clients.delete(id);
    send(c.host, { id, type: "close" });
    c.ws.terminate();
  }
  function revoke(id) {
    db.prepare("DELETE FROM sessions WHERE id=?").run(id);
    for (const host of hosts.values()) if (host.session === id) host.terminate();
    for (const [key, c] of clients) if (c.session === id) closeClient(key);
  }
  const enrollment = enrollmentProfiles
    ? createEnrollment({
        db,
        owner,
        email,
        profiles: enrollmentProfiles,
        hosts,
        lifetimeDays,
        revoke,
        session,
        now: enrollmentClock,
      })
    : undefined;
  function request(host, frame) {
    if (pending.size >= 128) throw Error("Busy");
    const id = NodeCrypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(), 25000);
      function finish(result) {
        clearTimeout(timer);
        pending.delete(id);
        if (result) resolve(result);
        else reject(Error("Unavailable"));
      }
      pending.set(id, { host, finish });
      send(host, { ...frame, id });
    });
  }
  function attach(ws) {
    const timeout = setTimeout(() => ws.terminate(), 8000);
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearTimeout(timeout);
      if (hosts.get(ws.env) === ws) hosts.delete(ws.env);
      for (const [id, c] of clients) if (c.host === ws) closeClient(id);
      for (const p of pending.values()) if (p.host === ws) p.finish();
    });
    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data);
        if (!ws.session) {
          const s = session(hash(msg.token));
          if (s?.role !== "host") return ws.close(4001);
          clearTimeout(timeout);
          ws.session = s.id;
          ws.env = s.env;
          ws.label =
            (enrollment &&
              db.prepare("SELECT label FROM enrolled_hosts WHERE session=?").get(s.id)?.label) ||
            String(msg.label).slice(0, 100);
          hosts.get(s.env)?.close(4002);
          hosts.set(s.env, ws);
          send(ws, { type: "ready" });
          return;
        }
        const p = pending.get(msg.id);
        if (p?.host === ws) return p.finish(msg);
        const c = clients.get(msg.id);
        if (c?.host !== ws) return;
        if (msg.type === "close" || c.ws.bufferedAmount > max) return closeClient(msg.id);
        if (msg.type === "data") c.ws.send(Buffer.from(msg.body, "base64"), { binary: msg.binary });
      } catch {
        ws.terminate();
      }
    });
  }
  const server = NodeHttp.createServer(async (req, res) => {
    res.setHeader("cache-control", "no-store");
    const json = (status, data = {}) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      if (path === "/health" && req.method === "GET") return json(200, { ok: true });
      if (path === "/v1/login" && req.method === "POST") {
        const input = JSON.parse(await read(req, 4096));
        const status = await check(input);
        if (status !== 200) return json(status);
        const env = input.role === "host" ? input.environmentId : null;
        if (
          input.role !== "client" &&
          (input.role !== "host" || typeof env !== "string" || !env || env.length > 200)
        )
          return json(400);
        const token = random(),
          expires = Date.now() + lifetimeDays * 86400000;
        db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?)").run(
          hash(token),
          owner,
          input.role,
          env,
          expires,
        );
        return json(200, { token, expires });
      }
      if (path.startsWith("/v1/")) {
        const s = session(hash(req.headers.authorization?.replace(/^Bearer /, "") ?? ""));
        if (!s) return json(401);
        if (path === "/v1/logout" && req.method === "POST") {
          revoke(s.id);
          return json(200);
        }
        if (s.role !== "client") return json(403);
        if (
          enrollment &&
          req.method === "POST" &&
          (path === "/v1/links" || path.startsWith("/v1/links/"))
        ) {
          return enrollment.manage(path, JSON.parse(await read(req, 1024)), s, json);
        }
        if (path === "/v1/environments" && req.method === "GET")
          return json(200, {
            environments: Array.from(hosts, ([environmentId, h]) => ({
              environmentId,
              label: h.label,
            })),
          });
        if (path === "/v1/pair" && req.method === "POST") {
          const { environmentId } = JSON.parse(await read(req, 1024));
          const host = hosts.get(environmentId);
          if (!host) return json(503);
          const result = await request(host, { type: "pair" });
          if (!result.credential || !session(s.id)) return json(503);
          // The path identifies the session. UPCode still verifies its own one-use grant,
          // bearer and WS ticket. Never expose the actual login token in a URL.
          const id = random();
          db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?)").run(
            id,
            owner,
            "route",
            environmentId,
            s.expires,
          );
          db.prepare("INSERT INTO bindings VALUES (?,?,?,?)").run(
            id,
            s.id,
            hash(result.credential),
            null,
          );
          return json(200, { route: id, credential: result.credential });
        }
        return json(404);
      }
      const r = route(path);
      if (!r) return json(404);
      const { client, path: local } = r;
      const host = hosts.get(client.env);
      if (!host) return json(503);
      const method = req.method;
      const authorization = req.headers.authorization ?? "";
      const exchange = local === "/oauth/token" && method === "POST";
      const metadata = local === descriptor && method === "GET";
      // UPCode issues short-lived, signed paths for image loads and attachment uploads.
      const signed =
        (method === "GET" && /^\/api\/assets\/[\w.-]+\/[^/]+$/.test(local)) ||
        (method === "POST" && /^\/api\/attachments\/upload\/[\w.-]+$/.test(local));
      if (
        !metadata &&
        !exchange &&
        !signed &&
        (!client.bearer || hash(authorization) !== client.bearer)
      )
        return json(401);
      const body = await read(req, exchange ? 16384 : 12 * 1024 * 1024);
      if (exchange) {
        const text = body.toString();
        const token = text.startsWith("{")
          ? JSON.parse(text).subject_token
          : new URLSearchParams(text).get("subject_token");
        if (!token || hash(token) !== client.grant || client.bearer) return json(403);
      }
      const result = await request(host, {
        type: "http",
        method,
        path: local + url.search,
        authorization,
        protocol: req.headers["x-upcode-orchestration-protocol"],
        contentType: req.headers["content-type"],
        body: body.toString("base64"),
      });
      const bytes = Buffer.from(result.body ?? "", "base64");
      if (exchange && result.status === 200) {
        const token = JSON.parse(bytes).access_token;
        if (!token) return json(502);
        db.prepare("UPDATE bindings SET bearer=?, grantHash=NULL WHERE id=?").run(
          hash("Bearer " + token),
          client.id,
        );
      }
      if (local === "/api/auth/websocket-ticket" && result.status === 200) {
        const ticket = JSON.parse(bytes).ticket;
        tickets.set(hash(ticket), { route: client.id, until: Date.now() + 60000 });
      }
      res.writeHead(result.status ?? 502, {
        "content-type": result.contentType || "application/octet-stream",
        "x-content-type-options": "nosniff",
      });
      res.end(bytes);
    } catch {
      if (!res.headersSent) json(502);
      else res.destroy();
    }
  });
  server.on("upgrade", (req, socket, head) => {
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/v1/host") return sockets.handleUpgrade(req, socket, head, attach);
      const r = route(url.pathname);
      const key = hash(url.searchParams.get("wsTicket") ?? "");
      const ticket = tickets.get(key);
      if (!r || r.path !== "/ws" || ticket?.route !== r.client.id || ticket.until < Date.now())
        return socket.destroy();
      tickets.delete(key);
      const host = hosts.get(r.client.env);
      if (!host) return socket.destroy();
      sockets.handleUpgrade(req, socket, head, (ws) => {
        const id = NodeCrypto.randomUUID();
        clients.set(id, { ws, host, session: r.client.parent });
        send(host, { type: "open", id, path: "/ws" + url.search });
        ws.on("message", (data, binary) =>
          send(host, { type: "data", id, binary, body: data.toString("base64") }),
        );
        ws.on("error", () => closeClient(id));
        ws.on("close", () => closeClient(id));
      });
    } catch {
      socket.destroy();
    }
  });
  const heartbeat = setInterval(() => {
    for (const [key, t] of tickets) if (t.until < Date.now()) tickets.delete(key);
    for (const ws of sockets.clients) {
      if (ws.waiting || (ws.session && !session(ws.session))) {
        ws.terminate();
        continue;
      }
      ws.waiting = true;
      ws.once("pong", () => {
        ws.waiting = false;
      });
      ws.ping();
    }
    for (const [id, c] of clients) if (!session(c.session)) closeClient(id);
    db.prepare("DELETE FROM sessions WHERE expires<=? OR owner<>?").run(Date.now(), owner);
    db.exec(
      "DELETE FROM bindings WHERE parent NOT IN (SELECT id FROM sessions) OR id NOT IN (SELECT id FROM sessions)",
    );
  }, 25000);
  server.on("close", () => {
    clearInterval(heartbeat);
    enrollment?.server.close();
    db.close();
  });
  return Object.assign(server, { enrollment: enrollment?.server });
}

if (import.meta.main) {
  const env = process.env;
  const api = createSync({
    enrollmentProfiles: env.SYNC_ENROLLMENT_FILE
      ? readProfiles(env.SYNC_ENROLLMENT_FILE)
      : undefined,
    email: env.SYNC_EMAIL,
    passwordHash: env.SYNC_PASSWORD_HASH,
    file: env.SYNC_DB ?? "/data/sync.sqlite",
    lifetimeDays: Number(env.SYNC_SESSION_DAYS ?? 30),
  });
  api.enrollment?.listen(8081, env.SYNC_BIND ?? "127.0.0.1");
  api.listen(Number(env.PORT ?? 8080), env.SYNC_BIND ?? "127.0.0.1");
}
