import * as NodeCrypto from "node:crypto";
import * as NodeHttp from "node:http";
import * as NodeFS from "node:fs";

const ttl = 5 * 60_000;
const digest = (value) => NodeCrypto.createHash("sha256").update(value).digest("hex");
const random = () => NodeCrypto.randomBytes(32).toString("hex");
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () =>
  Array.from(NodeCrypto.randomBytes(8), (b) => alphabet[b % alphabet.length]).join("");

async function input(req) {
  const parts = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 1024) throw Error("Invalid request");
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

export function readProfiles(path) {
  const profiles = JSON.parse(NodeFS.readFileSync(path, "utf8"));
  if (
    !Array.isArray(profiles) ||
    !profiles.length ||
    profiles.some(
      (p) =>
        !p ||
        ![p.id, p.clientId, p.clientSecret].every(
          (v) => typeof v === "string" && /^[A-Za-z0-9._-]{16,256}$/.test(v),
        ),
    ) ||
    new Set(profiles.map((p) => p.clientId)).size !== profiles.length
  )
    throw Error("Invalid enrollment profiles");
  return profiles;
}

// The public listener has no access to the private HTTP handler or WebSocket upgrade paths.
// A short code identifies the request. Only the requesting host knows the separate claim secret.
export function createEnrollment({
  db,
  owner,
  email,
  profiles,
  hosts,
  lifetimeDays,
  revoke,
  session,
  now = Date.now,
}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS enrolled_hosts (profile TEXT PRIMARY KEY, owner TEXT, env TEXT, label TEXT, session TEXT, created INTEGER)",
  );
  const pending = new Map(),
    attempts = new Map();
  const sweep = () => {
    const time = now();
    for (const [code, item] of pending) if (item.expires <= time) pending.delete(code);
    for (const [ip, item] of attempts) if (item.until <= time) attempts.delete(ip);
  };
  const unused = () =>
    profiles.find((p) => !db.prepare("SELECT 1 FROM enrolled_hosts WHERE profile=?").get(p.id));
  const preview = (p) => ({
    code: p.code,
    label: p.label,
    environmentId: p.environmentId,
    expires: p.expires,
    requestId: p.requestId,
  });
  function manage(path, data, client, json) {
    sweep();
    if (path === "/v1/links") {
      const devices = db
        .prepare(
          "SELECT env AS environmentId,label,created FROM enrolled_hosts WHERE owner=? AND session IN (SELECT id FROM sessions WHERE expires>?)",
        )
        .all(owner, now());
      return json(200, { devices, available: Boolean(unused()) });
    }
    if (path === "/v1/links/revoke") {
      const row = db
        .prepare(
          "SELECT session FROM enrolled_hosts WHERE owner=? AND env=? AND session IS NOT NULL",
        )
        .get(owner, data.environmentId);
      if (!row) return json(404);
      revoke(row.session);
      db.prepare("UPDATE enrolled_hosts SET session=NULL WHERE session=?").run(row.session);
      return json(200, { revoked: true });
    }
    const p = pending.get(data.code);
    if (!p || p.approvedBy) return json(404);
    if (path === "/v1/links/preview") return json(200, preview(p));
    if (data.requestId !== p.requestId) return json(409);
    if (path === "/v1/links/reject") {
      pending.delete(p.code);
      return json(200, { rejected: true });
    }
    if (path !== "/v1/links/approve") return json(404);
    if (hosts.has(p.environmentId)) return json(409);
    if (!unused()) return json(503);
    p.approvedBy = client.id;
    return json(200, { approved: true });
  }
  const server = NodeHttp.createServer(
    { requestTimeout: 10000, headersTimeout: 8000 },
    async (req, res) => {
      const json = (status, value = {}) => {
        res.writeHead(status, {
          "content-type": "application/json",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        });
        res.end(JSON.stringify(value));
      };
      try {
        if (
          req.method !== "POST" ||
          !["/enroll/start", "/enroll/claim", "/enroll/cancel"].includes(req.url)
        )
          return json(404);
        if (!req.headers["content-type"]?.startsWith("application/json") || req.headers.origin)
          return json(400);
        sweep();
        const ip = req.headers["cf-connecting-ip"] ?? req.socket.remoteAddress;
        if (!attempts.has(ip) && attempts.size >= 1024) return json(429);
        const budget = attempts.get(ip) ?? { until: now() + 60000, start: 0, total: 0 };
        attempts.set(ip, budget);
        if (++budget.total > 120 || (req.url === "/enroll/start" && ++budget.start > 6))
          return json(429);
        const data = await input(req);
        if (req.url === "/enroll/start") {
          if (pending.size >= 128) return json(429);
          const { environmentId, label } = data;
          if (
            typeof environmentId !== "string" ||
            !/^[a-zA-Z0-9_.:-]{1,160}$/.test(environmentId) ||
            typeof label !== "string" ||
            !label.trim() ||
            label.length > 80 ||
            /[\p{Cc}\p{Cf}]/u.test(label)
          )
            return json(400);
          let code = newCode();
          while (pending.has(code)) code = newCode();
          const secret = random();
          const item = {
            code,
            environmentId,
            label: label.trim(),
            requestId: random(),
            claim: digest(secret),
            expires: now() + ttl,
          };
          pending.set(code, item);
          return json(200, { code, secret, expires: item.expires });
        }
        const p = pending.get(data.code);
        if (!p || typeof data.secret !== "string" || p.claim !== digest(data.secret))
          return json(404);
        if (req.url === "/enroll/cancel") {
          pending.delete(p.code);
          return json(200, { cancelled: true });
        }
        if (!p.approvedBy) return json(200, { state: "pending" });
        if (!session(p.approvedBy) || hosts.has(p.environmentId)) {
          pending.delete(p.code);
          return json(409);
        }
        const profile = unused();
        if (!profile) return json(503);
        const token = random(),
          id = digest(token),
          expires = now() + lifetimeDays * 86400000;
        db.exec("BEGIN IMMEDIATE");
        try {
          db.prepare(
            "DELETE FROM sessions WHERE id IN (SELECT session FROM enrolled_hosts WHERE owner=? AND env=?)",
          ).run(owner, p.environmentId);
          db.prepare("UPDATE enrolled_hosts SET session=NULL WHERE owner=? AND env=?").run(
            owner,
            p.environmentId,
          );
          db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?)").run(
            id,
            owner,
            "host",
            p.environmentId,
            expires,
          );
          db.prepare("INSERT INTO enrolled_hosts VALUES (?,?,?,?,?,?)").run(
            profile.id,
            owner,
            p.environmentId,
            p.label,
            id,
            now(),
          );
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
        pending.delete(p.code);
        return json(200, {
          state: "approved",
          environmentId: p.environmentId,
          email,
          token,
          expires,
          access: { clientId: profile.clientId, clientSecret: profile.clientSecret },
        });
      } catch {
        if (!res.headersSent) json(400);
        else res.destroy();
      }
    },
  );
  server.on("upgrade", (_req, socket) => socket.destroy());
  return { server, manage };
}
