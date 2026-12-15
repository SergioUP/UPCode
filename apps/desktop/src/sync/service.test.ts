// @effect-diagnostics nodeBuiltinImport:off - isolated, temporary desktop profiles.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeCrypto from "node:crypto";
import { expect, it } from "@effect/vitest";
import { SyncService } from "./service.ts";

it("keeps an unregistered installation offline and never creates an export profile", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "upcode-off-"));
  const service = new SyncService(dir, () => {});
  try {
    expect(service.run({ action: "enable" })).toMatchObject({
      configured: false,
      enabled: false,
      native: false,
    });
    expect(service.wake).toBeUndefined();
  } finally {
    service.close();
    NodeFS.rmSync(dir, { recursive: true });
  }
});

it("persists separate opt-ins, pauses work and retains the unsent outbox", () => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "upcode-toggle-"));
  NodeFS.writeFileSync(
    NodePath.join(dir, "sync-profile.json"),
    JSON.stringify({
      deviceId: NodeCrypto.randomUUID(),
      scopeId: NodeCrypto.randomUUID(),
      name: "test",
      url: "https://example.invalid",
      enabled: false,
      native: false,
      font: false,
      projects: [],
    }),
  );
  let service = new SyncService(dir, () => {});
  try {
    expect(service.run({ action: "enable" })).toMatchObject({ enabled: true, native: false });
    service.run({ action: "native-on" });
    service.run({ action: "font-on" });
    service.run({ action: "font", size: 16 });
    service.run({ action: "font", size: 18 });
    expect(service.run({ action: "native-off" })).toMatchObject({
      enabled: true,
      native: false,
      pending: 1,
    });
    service.run({ action: "disable" });
    expect(service.wake).toBeUndefined();
    service.close();
    service = new SyncService(dir, () => {});
    expect(service.run({ action: "status" })).toMatchObject({
      enabled: false,
      native: false,
      font: true,
      pending: 1,
    });
    expect(service.wake).toBeUndefined();
  } finally {
    service.close();
    NodeFS.rmSync(dir, { recursive: true });
  }
});
