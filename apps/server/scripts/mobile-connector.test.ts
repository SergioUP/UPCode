import { describe, expect, it } from "@effect/vitest";
import { command, endpoints, shellFrame } from "./mobile-connector.ts";

describe("native mobile connector", () => {
  it("only replaces the list for an authoritative shell, even when both frames are empty", () => {
    const snapshot = {
      schemaVersion: 2,
      snapshotSequence: 10,
      threads: [],
      archivedThreads: [],
      projects: [],
    };
    expect(shellFrame({ kind: "snapshot", snapshot })).toMatchObject({
      type: "shell",
      threads: [],
    });
    expect(
      shellFrame({ kind: "snapshot", snapshot, resolvedRepositoryIdentityRoots: ["/repo"] }),
    ).toBeUndefined();
  });
  it("uses the same server receipt identity on duplicate delivery", () => {
    const input = {
      type: "send",
      id: "request-1",
      threadId: "thread-1",
      text: "hello",
      runtimeMode: "full-access",
    };
    const first = command(input);
    expect(first).toEqual(command(input));
    expect(first).toMatchObject({
      type: "message.dispatch",
      commandId: "request-1",
      creationSource: "mobile",
      createdBy: "user",
    });
    expect(first).not.toHaveProperty("runtimeMode");
  });
  it("does not accept arbitrary methods, empty messages or unknown decisions", () => {
    const base = { id: "id", threadId: "t" };
    expect(() => command({ ...base, type: "terminal.exec" })).toThrow();
    expect(() => command({ ...base, type: "send", text: " " })).toThrow();
    expect(() =>
      command({ ...base, type: "answer", requestId: "r", decision: "allowAll" }),
    ).toThrow();
  });
  it("requires a loopback server and limits insecure relay connections to development", () => {
    const origin = "http://127.0.0.1:13773";
    expect(() => endpoints(origin, "ws://127.0.0.1:5187", "studio", false)).toThrow();
    expect(() => endpoints(origin, "ws://relay.test", "studio", true)).toThrow();
    expect(() => endpoints("http://server.test", "wss://relay.test", "studio", true)).toThrow();
    expect(endpoints(origin, "wss://relay.test", "studio", false).pathname).toBe("/v1/host/studio");
  });
});
