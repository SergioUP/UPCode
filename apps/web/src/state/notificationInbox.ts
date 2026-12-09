import { ScopedThreadRef } from "@upcode/contracts";
import * as Schema from "effect/Schema";
import { useSyncExternalStore } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";

const NotificationEntry = Schema.Struct({
  id: Schema.String,
  source: Schema.Literals(["intelligence", "thread", "app"]),
  level: Schema.Literals(["info", "success", "warning", "error"]),
  title: Schema.String,
  description: Schema.String,
  context: Schema.optionalKey(Schema.String),
  threadRef: Schema.optionalKey(ScopedThreadRef),
  createdAt: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 8_640_000_000_000_000 })),
  read: Schema.Boolean,
});
export type NotificationEntry = typeof NotificationEntry.Type;
export type NewNotification = Omit<NotificationEntry, "read">;

const MAX_ENTRIES = 100;
const StorageSchema = Schema.Array(NotificationEntry);
const STORAGE_KEY = "upcode:notification-inbox:v1";
const EMPTY: readonly NotificationEntry[] = [];
const listeners = new Set<() => void>();
let entries: readonly NotificationEntry[] | undefined;

function readStorage() {
  try {
    return getLocalStorageItem(STORAGE_KEY, StorageSchema) ?? EMPTY;
  } catch {
    return entries ?? EMPTY;
  }
}

function snapshot() {
  return (entries ??= readStorage());
}

function emit() {
  for (const listener of listeners) listener();
}

function syncStorage(event: StorageEvent) {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  entries = readStorage();
  emit();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0 && typeof window !== "undefined") {
    window.addEventListener("storage", syncStorage);
    entries = readStorage();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", syncStorage);
    }
  };
}

function save(next: readonly NotificationEntry[]) {
  entries = next;
  try {
    setLocalStorageItem(STORAGE_KEY, next, StorageSchema);
  } catch {
    // Keep alerts available for this session if local persistence is blocked.
  }
  emit();
}

export function recordNotifications(notifications: readonly NewNotification[]) {
  if (notifications.length === 0) return;
  const current = snapshot();
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  let changed = false;
  for (const notification of notifications) {
    const title = notification.title.slice(0, 240);
    const description = notification.description.slice(0, 900);
    const context = notification.context?.slice(0, 240);
    const prior = byId.get(notification.id);
    if (prior && notification.source !== "app") continue;
    if (
      prior?.title === title &&
      prior.description === description &&
      prior.level === notification.level &&
      prior.context === context &&
      prior.threadRef?.environmentId === notification.threadRef?.environmentId &&
      prior.threadRef?.threadId === notification.threadRef?.threadId
    )
      continue;
    byId.set(notification.id, {
      ...notification,
      title,
      description,
      ...(context === undefined ? {} : { context }),
      read: false,
    });
    changed = true;
  }
  if (changed) {
    save([...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_ENTRIES));
  }
}

export function markNotificationsRead(ids: readonly string[]) {
  const unreadIds = new Set(ids);
  const current = snapshot();
  const next = current.map((entry) =>
    !entry.read && unreadIds.has(entry.id) ? { ...entry, read: true } : entry,
  );
  if (next.some((entry, index) => entry !== current[index])) save(next);
}

export function useNotificationInbox() {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
