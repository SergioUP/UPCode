import { afterEach, assert, it, vi } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ServerSettings from "./serverSettings.ts";
import * as Tracker from "./tracker.ts";

afterEach(() => vi.unstubAllGlobals());

it.effect("keeps Jira as the default but routes Azure board reads and writes to Azure", () =>
  Effect.gen(function* () {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (resource) => {
      const { hostname, pathname } = new URL(String(resource));
      if (hostname === "example.atlassian.net")
        return Response.json({ displayName: "Jira account" });
      if (pathname.endsWith("/states")) {
        return Response.json({
          value: pathname.includes("/First/")
            ? [{ name: "Active", color: "#112233" }]
            : [{ name: "Active", color: "#445566" }, { name: "Ready" }],
        });
      }
      if (pathname.endsWith("/workitems/42")) {
        return Response.json({ id: 42, fields: { "System.State": "Active" } });
      }
      return Response.json({ value: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    const tracker = yield* Tracker.make;
    assert.strictEqual((yield* tracker.config()).organization, "Jira account");
    assert.deepStrictEqual(yield* tracker.config("azure"), {
      organization: "upango",
      connected: true,
      provider: "azure",
    });
    assert.deepStrictEqual(
      yield* tracker.listWorkItemStates(["First", "Second"], "Sub Tarea", "azure"),
      [
        { name: "Active", color: "112233", category: "", projects: ["First", "Second"] },
        { name: "Ready", color: "", category: "", projects: ["Second"] },
      ],
    );
    yield* tracker.updateWorkItem({ provider: "azure", project: "First", id: 42, state: "Active" });
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    assert.strictEqual(new URL(String(patch?.[0])).hostname, "dev.azure.com");
    assert.deepStrictEqual(JSON.parse(String(patch?.[1]?.body)), [
      { op: "add", path: "/fields/System.State", value: "Active" },
    ]);
    assert.strictEqual((yield* tracker.config()).organization, "Jira account");
  }).pipe(
    Effect.provide(
      ServerSettings.layerTest({
        trackerProvider: "jira",
        jira: { site: "example.atlassian.net", email: "test@example.com", apiToken: "fixture" },
        sourceControlHosts: {
          "azure-devops": { organization: "upango", personalAccessToken: "fixture" },
        },
      }),
    ),
  ),
);
