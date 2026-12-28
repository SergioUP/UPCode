import { EnvironmentId } from "@upcode/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { resolveIssueBoardState } from "./issueVisuals";

import {
  filterPersonalTasks,
  groupPersonalTasksByColumn,
  personalStateOptions,
  personalTaskAccent,
  readPersonalTasks,
  removePersonalTask,
  savePersonalTask,
  updatePersonalTask,
  type PersonalTask,
} from "./personalTasks";

const task = {
  id: "one",
  project: "Shop",
  title: "Revisar el catálogo",
  description: "Idiomas",
  state: "Active",
} satisfies PersonalTask;
const states = [
  { name: "Active", projects: ["Shop"], color: "", category: "" },
  { name: "Ready", projects: ["Internal"], color: "", category: "" },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("board task resolution", () => {
  it("uses the work item's own resolved state and keeps terminal cards out of the action", () => {
    const workflows = [
      { name: "Resuelta", category: "Resolved", projects: ["Shop"], color: "" },
      {
        name: "Verified",
        category: "InProgress",
        categoryOverrides: { Internal: "Resolved" },
        projects: ["Shop", "Internal"],
        color: "",
      },
      { name: "Closed", category: "Completed", projects: ["Shop", "Internal"], color: "" },
    ];
    expect(resolveIssueBoardState(workflows, "Shop", "Active")).toBe("Resuelta");
    expect(resolveIssueBoardState(workflows, "Internal", "Active")).toBe("Verified");
    expect(resolveIssueBoardState(workflows, "Unknown", "Active")).toBeUndefined();
    expect(resolveIssueBoardState(workflows, "Shop", "Closed")).toBeUndefined();
    expect(resolveIssueBoardState(workflows, "Internal", "Verified")).toBeUndefined();
  });
});

describe("personal board tasks", () => {
  it("persists edits and moves independently across reads and isolates environments", () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        get length() {
          return stored.size;
        },
        key: (index: number) => [...stored.keys()][index] ?? null,
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });
    const first = EnvironmentId.make("local-one");
    const second = EnvironmentId.make("local-two");
    const other = { ...task, id: "two", project: "Internal", state: "Ready" };
    const updatedAt = 1_798_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(updatedAt);

    savePersonalTask(first, task);
    savePersonalTask(first, other);
    savePersonalTask(second, task);
    expect(readPersonalTasks(first)).toEqual([task, other]);
    const details = {
      label: "Seguimiento",
      color: "mint",
      priority: "high",
      dueDate: "2026-12-28",
      checklist: [{ id: "one-step", title: "Revisar traducciones", done: true }],
      notes: [{ id: "one-note", text: "Catálogo revisado", createdAt: updatedAt }],
    } as const;
    updatePersonalTask(first, task.id, details);
    const moved = { ...task, ...details, updatedAt, title: "Review catalog", state: "Done" };
    updatePersonalTask(first, task.id, { title: moved.title, state: moved.state });
    expect(readPersonalTasks(first)).toEqual([moved, other]);
    expect(readPersonalTasks(second)).toEqual([task]);
    expect(personalTaskAccent(moved)).toBe("#2dd4bf");
    updatePersonalTask(first, task.id, { label: "", color: null });
    expect(readPersonalTasks(first)[0]).toEqual({ ...moved, label: "", color: null });
    expect(personalTaskAccent({ ...moved, label: "", color: null })).toBe(personalTaskAccent(task));
    removePersonalTask(first, task.id);
    expect(() => updatePersonalTask(first, task.id, { state: "Ready" })).toThrow();
    expect(readPersonalTasks(first)).toEqual([other]);
    expect(readPersonalTasks(second)).toEqual([task]);
  });

  it("filters across projects and keeps cards accessible when their own column disappears", () => {
    const other = { ...task, id: "two", project: "Internal" };
    expect(filterPersonalTasks([task, other], "Shop", " CATÁLOGO ")).toEqual([task]);
    expect(filterPersonalTasks([task, other], "", "idiomas")).toEqual([task, other]);
    const tagged = { ...other, label: "Seguimiento" };
    expect(filterPersonalTasks([task, tagged], "", " SEGUIMIENTO ")).toEqual([tagged]);
    expect(personalStateOptions(states, "Internal").map(({ name }) => name)).toEqual(["Ready"]);
    const groups = groupPersonalTasksByColumn([task, other], states);
    expect(groups.get("Active")).toEqual([task]);
    expect(groups.get(null)).toEqual([other]);
    expect(groupPersonalTasksByColumn([task, other], []).get(null)).toEqual([task, other]);
  });
});
