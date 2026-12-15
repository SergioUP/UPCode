import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeOS from "node:os";
import * as NodeCrypto from "node:crypto";
import * as NodeAssert from "node:assert/strict";
import { readNative, writeRollout, resumeNative } from "./codex.ts";
const root = await NodeFSP.mkdtemp(NodePath.join(NodeOS.tmpdir(), "upcode-native-"));
const id = NodeCrypto.randomUUID();
const base = {
  nativeId: id,
  threadId: NodeCrypto.randomUUID(),
  version: "0.177.4",
  createdAt: new Date().toISOString(),
  type: "message",
  callId: "",
  name: "",
};
const items = [
  { ...base, role: "user", text: "Synthetic prompt" },
  { ...base, role: "assistant", text: "Synthetic reply" },
];
for (const machine of ["a", "b"]) {
  const home = NodePath.join(root, machine);
  const cwd = NodePath.join(home, "repo");
  await NodeFSP.mkdir(cwd, { recursive: true });
  const path = await writeRollout(home, cwd, items);
  const result = await resumeNative(process.argv[2], home, cwd, path, id);
  NodeAssert.equal(result.id, id);
  NodeAssert.ok(result.messages.includes("Synthetic reply"));
  console.log(machine, result.id, result.turns);
  if (machine === "a") {
    const restored = await Array.fromAsync(readNative(path, base.threadId, id, false));
    NodeAssert.deepEqual(restored, items);
    items.splice(0, items.length, ...restored);
  }
}
