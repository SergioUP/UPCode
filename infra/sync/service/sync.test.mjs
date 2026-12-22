import * as NodeTest from "node:test";
import * as NodeAssert from "node:assert/strict";
import * as NodeEvents from "node:events";
import * as NodeCrypto from "node:crypto";
import { createSync } from "./server.mjs";
import { provision } from "./account.mjs";

NodeTest.test(
  "private account, two independent hosts, single-use grant and route revocation",
  async (t) => {
    const email = "test@example.invalid",
      password = NodeCrypto.randomUUID();
    const server = createSync({ email, passwordHash: await provision(password), file: ":memory:" });
    server.listen(0, "127.0.0.1");
    await NodeEvents.once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    const sockets = [];
    t.after(() => {
      for (const ws of sockets) ws.close();
      server.close();
    });
    const call = (path, body, token) =>
      fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: token ? { authorization: "Bearer " + token } : {},
        body: JSON.stringify(body),
      });
    const login = async (role, environmentId) =>
      (
        await (
          await call("/v1/login", {
            email,
            password,
            role,
            environmentId,
          })
        ).json()
      ).token;
    NodeAssert.equal((await call("/v1/environments")).status, 401);
    NodeAssert.equal(
      (await call("/v1/login", { email, password: NodeCrypto.randomUUID(), role: "client" }))
        .status,
      401,
    );
    for (const name of ["a", "b"]) {
      const token = await login("host", name);
      NodeAssert.equal((await call("/v1/environments", undefined, token)).status, 403);
      const ws = new WebSocket(base.replace("http", "ws") + "/v1/host");
      sockets.push(ws);
      await NodeEvents.once(ws, "open");
      ws.send(JSON.stringify({ token, label: name }));
      await NodeEvents.once(ws, "message");
      ws.addEventListener("message", ({ data }) => {
        const { id, type, path, body } = JSON.parse(data);
        if (type === "data") return ws.send(JSON.stringify({ id, type, body }));
        const value =
          path === "/oauth/token"
            ? { access_token: "access-" + name }
            : path === "/api/auth/websocket-ticket"
              ? { ticket: "ticket-" + name }
              : { name };
        ws.send(
          JSON.stringify({
            id,
            credential: "one-" + name,
            status: 200,
            body: Buffer.from(JSON.stringify(value)).toString("base64"),
          }),
        );
      });
    }
    const token = await login("client");
    const list = await (await call("/v1/environments", undefined, token)).json();
    NodeAssert.equal(list.environments.length, 2);
    const grant = await (await call("/v1/pair", { environmentId: "b" }, token)).json();
    const path = "/sync/" + grant.route;
    const exchange = path + "/oauth/token";
    NodeAssert.equal((await call(exchange, { subject_token: "one-a" })).status, 403);
    NodeAssert.equal((await call(exchange, { subject_token: grant.credential })).status, 200);
    NodeAssert.equal((await call(exchange, { subject_token: grant.credential })).status, 403);
    NodeAssert.equal((await call(path + "/api/projects", undefined, "access-a")).status, 401);
    NodeAssert.deepEqual(await (await call(path + "/api/projects", undefined, "access-b")).json(), {
      name: "b",
    });
    await call(path + "/api/auth/websocket-ticket", {}, "access-b");
    const ws = new WebSocket(base.replace("http", "ws") + path + "/ws?wsTicket=ticket-b");
    sockets.push(ws);
    await NodeEvents.once(ws, "open");
    ws.send("test");
    NodeAssert.equal((await NodeEvents.once(ws, "message"))[0].data, "test");
    const closed = NodeEvents.once(ws, "close");
    await call("/v1/logout", {}, token);
    await closed;
    NodeAssert.equal((await call(path + "/api/projects", undefined, "access-b")).status, 404);
    NodeAssert.equal((await call("/v1/environments", undefined, token)).status, 401);
  },
);
