import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const storage = new Map<string, string>();

beforeEach(() => {
  storage.clear();
  vi.resetModules();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

function savedEntries(): unknown {
  return JSON.parse(storage.values().next().value ?? "[]");
}

describe("notification inbox", () => {
  it("preserves read state when a client reconnects and redelivers the same discovery", async () => {
    const inbox = await import("./notificationInbox");
    const finding = {
      id: "mission:env-a:message-1:0",
      source: "intelligence",
      level: "info",
      title: "Dependency release",
      description: "Details ".repeat(150),
      createdAt: 1,
    } as const;
    inbox.recordNotifications([finding]);
    inbox.markNotificationsRead([finding.id]);

    vi.resetModules();
    const reloaded = await import("./notificationInbox");
    reloaded.recordNotifications([{ ...finding, createdAt: 2 }]);

    expect(savedEntries()).toEqual([
      expect.objectContaining({ id: finding.id, createdAt: 1, read: true }),
    ]);
  });

  it("keeps the newest notices and flags a changed notice as unread", async () => {
    const inbox = await import("./notificationInbox");
    const toast = {
      id: "toast:import",
      source: "app",
      level: "success",
      title: "Import finished",
      description: "Imported 10 projects",
      createdAt: 101,
    } as const;
    inbox.recordNotifications(
      Array.from({ length: 102 }, (_, index) => ({
        ...toast,
        id: `toast:${index}`,
        createdAt: index,
      })),
    );
    inbox.recordNotifications([toast]);
    inbox.markNotificationsRead([toast.id]);
    inbox.recordNotifications([
      { ...toast, level: "error", description: "Import rolled back", createdAt: 102 },
    ]);

    const entries = savedEntries();
    expect(entries).toHaveLength(100);
    expect(entries).not.toContainEqual(expect.objectContaining({ id: "toast:2" }));
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: toast.id, level: "error", read: false }),
      ]),
    );
  });
});
