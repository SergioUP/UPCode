import { describe, expect, it } from "vite-plus/test";
import { parseLinkCode, accessHeaders, routeAccess, parseAccessProfile } from "./syncAccess";

const session = {
  origin: "https://sync.example",
  token: "test",
  expires: Date.now() + 60_000,
  email: "private@example.invalid",
  ids: [],
  access: { clientId: "test-client", clientSecret: "test-value" },
};
const path = "/sync/" + "a".repeat(64) + "/";

describe("Access credentials", () => {
  it.each([
    "https://sync.example" + path + "api/projects",
    "wss://sync.example" + path + "ws?wsTicket=test",
  ])("sends the service token to %s", (url) => {
    expect(accessHeaders(routeAccess(url, session))).toEqual({
      "CF-Access-Client-Id": "test-client",
      "CF-Access-Client-Secret": "test-value",
    });
  });
  it.each([
    "https://sync.example/",
    "https://sync.example.evil.test" + path,
    "http://sync.example" + path,
    "ws://sync.example" + path,
    "https://sync.example:8443" + path,
    "https://sync.example/sync/not-a-route/ws",
    "file:///picture.jpg",
  ])("never forwards Access to %s", (url) => {
    expect(routeAccess(url, session)).toBeUndefined();
  });
  it("drops credentials after expiry or sign-out", () => {
    expect(routeAccess(session.origin + path, { ...session, expires: 0 })).toBeUndefined();
    expect(routeAccess(session.origin + path, null)).toBeUndefined();
  });
});

describe("Access file import", () => {
  const fields = [
    "CF-Access-Client-Id: example-device.access",
    "CF-Access-Client-Secret: example-test-value",
  ];
  it("reads a Windows text file with blank lines", () => {
    expect(parseAccessProfile([session.origin, "", ...fields, ""].join("\r\n"))).toEqual({
      origin: session.origin,
      clientId: "example-device.access",
      clientSecret: "example-test-value",
    });
  });
  it.each(["http://sync.example", "https://sync.example/private", "https://user@sync.example"])(
    "rejects %s",
    (url) => {
      expect(() => parseAccessProfile([url, ...fields].join("\n"))).toThrow();
    },
  );
  it("does not accept incomplete or duplicate credentials", () => {
    expect(() => parseAccessProfile([session.origin, fields[0], fields[0]].join("\n"))).toThrow();
  });
});

it("accepts only a displayed linking code or its dedicated QR", () => {
  expect(parseLinkCode("ABCD 23EF")).toBe("ABCD23EF");
  expect(parseLinkCode("upcode-link:v1:abcd23ef")).toBe("ABCD23EF");
  expect(parseLinkCode("https://example.test/ABCD23EF")).toBeNull();
  expect(parseLinkCode("ABCD01EF")).toBeNull();
});
