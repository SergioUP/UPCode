import { afterEach, expect, it, vi } from "vite-plus/test";

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => storage.set(key, value),
  deleteItemAsync: async (key: string) => storage.delete(key),
}));

afterEach(() => {
  vi.useRealTimers();
  storage.clear();
  vi.resetModules();
});

it("restores Access with the private session and retains only the server on logout", async () => {
  vi.useFakeTimers();
  const first = await import("./syncSession");
  const session = {
    origin: "https://sync.example",
    email: "private@example.invalid",
    expires: Date.now() + 30 * 86_400_000,
    token: "session-fixture",
    ids: [],
    access: { clientId: "test-device", clientSecret: "test-value" },
  };
  await first.saveSession(session);
  vi.resetModules();
  const reopened = await import("./syncSession");
  expect(await reopened.restoredSession()).toEqual(session);
  await reopened.saveSession(null);
  expect(reopened.currentSession()).toBeNull();
  expect([...storage.values()]).toEqual([session.origin]);
});
