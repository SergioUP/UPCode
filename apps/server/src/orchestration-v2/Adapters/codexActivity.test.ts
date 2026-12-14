import { assert, describe, it } from "@effect/vitest";
import { commandActivity, patchDetails, plainTail, webSources } from "./codexActivity.ts";
import { testReport } from "@upcode/shared/testReport";

describe("Codex activity", () => {
  it("uses only safe, distinct search links and limits opaque snippets", () => {
    const [result, ...others] = webSources([
      { url: "javascript:alert(1)" },
      { url: "https://a:b@example.com/" },
      null,
      { url: "https://example.com", title: "A", snippet: "x".repeat(900) },
      { url: "https://example.com/" },
    ]);
    assert.deepEqual(result, { url: "https://example.com/", title: "A", snippet: "x".repeat(320) });
    assert.isEmpty(others);
  });
  it("counts applied changes and retains both paths on a rename", () => {
    const input = [
      {
        path: "a",
        kind: { type: "update" as const, move_path: "b" },
        diff: "--- a\n+++ b\n@@ -1 +1 @@\n-old\n+new\n",
      },
      { path: "c", kind: { type: "add" as const }, diff: "one\ntwo" },
      { path: "d", kind: { type: "delete" as const }, diff: "last\n" },
    ];
    const stats = patchDetails(input, true);
    assert.equal(stats.additions, 3);
    assert.equal(stats.deletions, 2);
    assert.include(stats.changes[0], { oldPath: "a", path: "b" });
    assert.isUndefined(patchDetails(input, false).additions);
    assert.isUndefined(patchDetails([{ ...input[0]!, diff: "not a diff" }], true).deletions);
  });
  it("keeps actions distinct without repeating the command", () => {
    const activity = commandActivity({
      type: "commandExecution",
      id: "x",
      status: "completed",
      command: "rg version",
      durationMs: 0,
      cwd: "/app",
      commandActions: [{ type: "search", command: "rg version", query: "version", path: "src" }],
    });
    assert.deepEqual(activity.actions, [{ type: "search", path: "src", query: "version" }]);
    assert.equal(activity.durationMs, 0);
    assert.equal(plainTail("x".repeat(5000)).length, 2048);
    assert.equal(plainTail("\u001b[31mred\u001b[0m"), "red");
  });
  it("only reports explicit runner counts", () => {
    assert.deepEqual(
      testReport("vp test run", "\u001b[32mTests\u001b[0m  2 passed | 1 failed (3)"),
      { passed: 2, failed: 1, total: 3 },
    );
    assert.deepEqual(testReport("npx jest", "Tests: 1 skipped, 4 passed, 5 total"), {
      passed: 4,
      skipped: 1,
      total: 5,
    });
    assert.deepEqual(testReport("pytest -q", "==== 2 passed, 1 skipped in 0.21s ===="), {
      passed: 2,
      skipped: 1,
    });
    assert.deepEqual(
      testReport("cargo test", "test result: ok. 8 passed; 0 failed; 1 ignored; 0 measured"),
      { passed: 8, failed: 0, skipped: 1 },
    );
    assert.deepEqual(
      testReport("dotnet test", "Passed!  - Failed: 0, Passed: 12, Skipped: 0, Total: 12"),
      { passed: 12, failed: 0, skipped: 0, total: 12 },
    );
    assert.isUndefined(testReport("vp test", "Tests 1 passed\nTests 2 passed"));
    assert.isUndefined(testReport("vp test", "Tests are starting"));
    assert.isUndefined(testReport("cat log", "Tests 6 passed"));
  });
});
