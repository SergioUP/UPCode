import { useEffect, useState } from "react";
import type { SyncCommand, SyncStatus } from "@upcode/contracts";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

export function SyncSettings() {
  const [status, setStatus] = useState<typeof SyncStatus.Type>();
  const [thread, setThread] = useState("");
  const [error, setError] = useState(false);
  const bridge = window.desktopBridge;
  useEffect(() => {
    if (!bridge?.upcodeSync) return;
    let active = true;
    let version = 0;
    const refresh = () => {
      const n = ++version;
      void bridge
        .upcodeSync?.({ action: "history", threadId: thread })
        .then((s) => {
          if (active && n === version) {
            setStatus(s);
            setError(false);
          }
        })
        .catch(() => {
          if (active) setError(true);
        });
    };
    refresh();
    const unsubscribe = bridge.onUpcodeSync?.(refresh);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [bridge, thread]);
  const send = (action: (typeof SyncCommand.Type)["action"]) => {
    void bridge?.upcodeSync?.({ action }).catch(() => setError(true));
  };
  return (
    <SettingsSection title="UPCode Sync">
      <SettingsRow
        title="Sync this computer"
        description={
          status?.configured
            ? status.name + " · " + status.url
            : "Register this computer with the Sync setup command first. No projects are shared by default."
        }
        control={
          <Switch
            aria-label="Sync this computer"
            disabled={!status?.configured}
            checked={status?.enabled ?? false}
            onCheckedChange={(v) => send(v ? "enable" : "disable")}
          />
        }
      />
      <SettingsRow
        title="Native provider sessions"
        description="Allow approved Codex, Claude Code and OpenCode sessions. Tool exchanges require explicit approval. Turning this off keeps existing copies."
        control={
          <Switch
            aria-label="Native provider sessions"
            disabled={!status?.enabled}
            checked={status?.native ?? false}
            onCheckedChange={(v) => send(v ? "native-on" : "native-off")}
          />
        }
      />
      <SettingsRow
        title="Interface font size"
        description="Apply changes to this device’s appearance."
        control={
          <Switch
            aria-label="Sync interface font size"
            disabled={!status?.enabled}
            checked={status?.font ?? false}
            onCheckedChange={(v) => send(v ? "font-on" : "font-off")}
          />
        }
      />
      {error && <p role="alert">Sync is unavailable.</p>}
      {status?.configured && (
        <>
          <SettingsRow
            title={status.state}
            description={
              status.pending +
              " pending · " +
              status.conflicts +
              " conflicts · Cursor " +
              (status.cursor || "0") +
              (status.blocked ? " · Sensitive or oversized content skipped" : "")
            }
            control={
              <Button
                size="sm"
                variant="outline"
                disabled={!status.enabled}
                onClick={() => send("sync")}
              >
                Sync now
              </Button>
            }
          />
          {status.fontConflict !== null && (
            <SettingsRow
              title="Interface font size conflict"
              description={"The shared size is " + status.fontConflict + " px."}
              control={
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => send("font-local")}>
                    Keep local
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => send("font-shared")}>
                    Use shared
                  </Button>
                </div>
              }
            />
          )}
          {status.threads.length > 0 && (
            <div className="space-y-3 p-4 text-sm">
              <label className="flex flex-col gap-2">
                Shared conversations · Read only
                <select
                  className="rounded-md border bg-background p-2"
                  value={thread}
                  onChange={(e) => {
                    setStatus({ ...status, messages: [], sessions: [] });
                    setThread(e.target.value);
                  }}
                >
                  <option value="">Select a conversation</option>
                  {status.threads.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
              {thread && (
                <p className="text-muted-foreground">Session unavailable in this local chat.</p>
              )}
              {status.sessions.map((session) => (
                <p key={session.id}>
                  {session.driver} ?{" "}
                  {session.state === "native-resumed"
                    ? "Native resume verified in recovery workspace"
                    : session.state === "imported"
                      ? "Imported in recovery workspace"
                      : "Session available for recovery"}
                </p>
              ))}
              {status.messages.map((m) => (
                <div key={m.id} className="space-y-1 border-t pt-3">
                  <strong>{m.role}</strong>
                  <p className="whitespace-pre-wrap break-words">{m.text}</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </SettingsSection>
  );
}
