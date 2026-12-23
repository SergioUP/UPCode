import { describe, expect, it } from "@effect/vitest";
import * as NetAddress from "effect/net/NetAddress";
import { enrollmentOrigins } from "./UpcodeSync.ts";
import { allowedRequest, syncLocalOrigin } from "./syncTunnel.ts";

describe("UPCode Sync host forwarding", () => {
  it.each([
    ["127.0.0.2:4000", "http://127.0.0.2:4000"],
    ["192.168.1.23:4000", "http://192.168.1.23:4000"],
    ["[fd00::a]:4000", "http://[fd00::a]:4000"],
    ["0.0.0.0:4000", "http://127.0.0.1:4000"],
    ["[::]:4000", "http://[::1]:4000"],
  ])("connects back to the server bound at %s", (listen, expected) => {
    expect(syncLocalOrigin(NetAddress.inetAddressFromStringUnsafe(listen))).toBe(expected);
  });

  it.each([
    ["GET", "/.well-known/upcode/environment"],
    ["POST", "/oauth/token"],
    ["POST", "/api/auth/websocket-ticket"],
    ["GET", "/api/orchestration/shell"],
    ["GET", "/api/orchestration/threads/abc-123/history"],
    ["GET", "/api/orchestration/threads/thread%3Aproject%3Aabc%3A123/bounded"],
    ["GET", "/api/orchestration/threads/thread:project:abc.123/history"],
    ["GET", "/api/assets/grant.signature/image.png"],
    ["POST", "/api/attachments/upload/grant.signature"],
  ])("allows %s %s", (method, path) => {
    expect(allowedRequest(method, path)).toBe(true);
  });

  it.each([
    ["POST", "/api/sync"],
    ["POST", "/api/auth/pairing-token"],
    ["GET", "/api/auth/clients"],
    ["GET", "/api/connect/link-state"],
    ["POST", "/api/hooks/123/abc"],
    ["GET", "/api/assets/unsigned"],
    ["GET", "//another.host/api/projects"],
    ["POST", "/api/projects"],
    ["GET", "/api/orchestration/threads/../../auth/clients"],
    ["GET", "/api/orchestration/threads/thread%2F..%2Fauth%2Fclients"],
    ["GET", "/"],
  ])("rejects %s %s", (method, path) => {
    expect(allowedRequest(method, path)).toBe(false);
  });
});

describe("mobile enrollment origins", () => {
  it("normalizes each installation's two origins independently", () => {
    expect(enrollmentOrigins("https://My.Sync.example:443/", "https://join.example:8443")).toEqual({
      origin: "https://my.sync.example",
      linkOrigin: "https://join.example:8443",
    });
  });

  it.each([
    "https://sync.example:8443",
    "https://sync.example./",
    "http://join.example",
    "https://user@join.example",
    "https://join.example/enroll",
    "https://join.example?key=1",
    "https://relay.t3.codes",
  ])("rejects an invalid enrollment address %s", (link) => {
    expect(() => enrollmentOrigins("https://sync.example", link)).toThrow();
  });

  it("also validates the origin where the approved profile will be used", () => {
    expect(() => enrollmentOrigins("http://sync.example", "https://join.example")).toThrow();
  });
});
