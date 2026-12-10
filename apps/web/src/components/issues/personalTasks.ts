import type { AzureDevOpsWorkItemStateOption, EnvironmentId } from "@upcode/contracts";
import * as Schema from "effect/Schema";
import { useEffect, useState } from "react";

import {
  getLocalStorageItem,
  removeLocalStorageItem,
  setLocalStorageItem,
} from "../../hooks/useLocalStorage";
import { labelTint } from "./issueVisuals";

export const personalTaskColors = {
  violet: { name: "Violeta", hex: "#a78bfa" },
  blue: { name: "Azul", hex: "#38bdf8" },
  mint: { name: "Menta", hex: "#2dd4bf" },
  amber: { name: "Ámbar", hex: "#f5b54c" },
  coral: { name: "Coral", hex: "#fb7185" },
  pink: { name: "Rosa", hex: "#e879f9" },
} as const;

export type PersonalTaskColor = keyof typeof personalTaskColors;
export const personalTaskColorIds = Object.keys(personalTaskColors) as PersonalTaskColor[];
const PersonalTaskColor = Schema.Literals(personalTaskColorIds);
const PersonalTaskPriority = Schema.Literals(["low", "normal", "high", "urgent"]);
export type PersonalTaskPriority = typeof PersonalTaskPriority.Type;

const PersonalTaskStep = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  done: Schema.Boolean,
});
export type PersonalTaskStep = typeof PersonalTaskStep.Type;

const PersonalTaskNote = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  createdAt: Schema.Finite,
});
export type PersonalTaskNote = typeof PersonalTaskNote.Type;

const PersonalTask = Schema.Struct({
  id: Schema.String,
  project: Schema.String,
  title: Schema.String,
  description: Schema.String,
  state: Schema.NullOr(Schema.String),
  label: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.NullOr(PersonalTaskColor)),
  priority: Schema.optionalKey(Schema.NullOr(PersonalTaskPriority)),
  dueDate: Schema.optionalKey(Schema.NullOr(Schema.String)),
  checklist: Schema.optionalKey(Schema.Array(PersonalTaskStep)),
  notes: Schema.optionalKey(Schema.Array(PersonalTaskNote)),
  createdAt: Schema.optionalKey(Schema.Finite),
  updatedAt: Schema.optionalKey(Schema.Finite),
});

export type PersonalTask = typeof PersonalTask.Type;
export type PersonalTaskFields = Omit<PersonalTask, "id" | "createdAt" | "updatedAt">;

export const personalTaskAccent = ({
  color,
  label,
  project,
}: Pick<PersonalTask, "color" | "label" | "project">) =>
  color ? personalTaskColors[color].hex : labelTint(label?.trim() || project || "Personal");

const taskPrefix = (environmentId: EnvironmentId) =>
  `upcode:issues:personal:v1:${encodeURIComponent(environmentId)}:task:`;

export function readPersonalTasks(environmentId: EnvironmentId): PersonalTask[] {
  const prefix = taskPrefix(environmentId);
  const storage = window.localStorage;
  const tasks: PersonalTask[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    try {
      const task = getLocalStorageItem(key, PersonalTask);
      if (task && key === prefix + task.id) tasks.push(task);
    } catch (error) {
      console.error("Could not read personal task", error);
    }
  }
  return tasks;
}

// Store cards independently so simultaneous edits to different cards do not overwrite each other.
export function savePersonalTask(environmentId: EnvironmentId, task: PersonalTask): void {
  setLocalStorageItem(taskPrefix(environmentId) + task.id, task, PersonalTask);
}

export function updatePersonalTask(
  environmentId: EnvironmentId,
  id: string,
  changes: Partial<PersonalTaskFields>,
): void {
  const task = getLocalStorageItem(taskPrefix(environmentId) + id, PersonalTask);
  if (!task) throw new Error("Personal task was removed");
  savePersonalTask(environmentId, { ...task, ...changes, updatedAt: Date.now() });
}

export function removePersonalTask(environmentId: EnvironmentId, id: string): void {
  removeLocalStorageItem(taskPrefix(environmentId) + id);
}

function readSnapshot(environmentId: EnvironmentId) {
  try {
    return { tasks: readPersonalTasks(environmentId), unavailable: false };
  } catch {
    return { tasks: [], unavailable: true };
  }
}

export function usePersonalTasks(environmentId: EnvironmentId) {
  const [snapshot, setSnapshot] = useState(() => readSnapshot(environmentId));

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(taskPrefix(environmentId))) {
        setSnapshot(readSnapshot(environmentId));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [environmentId]);

  return {
    ...snapshot,
    save: (task: PersonalTask) => {
      savePersonalTask(environmentId, task);
      setSnapshot(readSnapshot(environmentId));
    },
    update: (id: string, changes: Partial<PersonalTaskFields>) => {
      updatePersonalTask(environmentId, id, changes);
      setSnapshot(readSnapshot(environmentId));
    },
    remove: (id: string) => {
      removePersonalTask(environmentId, id);
      setSnapshot(readSnapshot(environmentId));
    },
  };
}

export const personalStateOptions = (
  states: readonly AzureDevOpsWorkItemStateOption[],
  project: string,
) => states.filter((state) => state.projects?.includes(project));

export function groupPersonalTasksByColumn(
  tasks: readonly PersonalTask[],
  states: readonly AzureDevOpsWorkItemStateOption[],
) {
  const projectsByState = new Map(states.map((state) => [state.name, state.projects]));
  const groups = new Map<string | null, PersonalTask[]>();
  for (const task of tasks) {
    const column =
      task.state && projectsByState.get(task.state)?.includes(task.project) ? task.state : null;
    const group = groups.get(column);
    if (group) group.push(task);
    else groups.set(column, [task]);
  }
  return groups;
}

export function filterPersonalTasks(
  tasks: readonly PersonalTask[],
  project: string,
  search: string,
) {
  const query = search.trim().toLocaleLowerCase();
  return tasks.filter(
    (task) =>
      (!project || task.project === project) &&
      (!query ||
        task.title.toLocaleLowerCase().includes(query) ||
        task.description.toLocaleLowerCase().includes(query) ||
        task.label?.toLocaleLowerCase().includes(query)),
  );
}
