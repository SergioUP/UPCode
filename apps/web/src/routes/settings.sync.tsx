import { createFileRoute } from "@tanstack/react-router";
import { makeEnvironmentHttpApiClient } from "@upcode/client-runtime/rpc";
import { AuthRelayWriteScope, type MobileSyncStatus } from "@upcode/contracts";
import * as Effect from "effect/Effect";
import { useEffect, useState } from "react";
import { SettingsPageContainer, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import * as Primary from "../environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "../environments/primary/target";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentScope } from "../state/session";

export const Route = createFileRoute("/settings/sync")({ component: SyncSettings });

type Action =
  | { action: "login"; origin: string; email: string; password: string }
  | { action: "logout" };
function request(payload?: Action) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* makeEnvironmentHttpApiClient(resolvePrimaryEnvironmentHttpUrl("/"));
      if (!payload) return yield* client.connect.syncStatus({ headers: {} });
      return yield* client.connect.syncConfigure(
        payload.action === "login"
          ? { payload, headers: {} }
          : { payload: { action: "logout" }, headers: {} },
      );
    }).pipe(Effect.provide(Primary.layer)),
  );
}

function SyncSettings() {
  const id = usePrimaryEnvironmentId();
  const allowed = useEnvironmentScope(id, AuthRelayWriteScope);
  const [status, setStatus] = useState<typeof MobileSyncStatus.Type>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const linked = status?.state === "online" || status?.state === "connecting";
  useEffect(() => {
    if (!id || !allowed || busy) return;
    let active = true;
    const update = () =>
      void request().then(
        (value) => {
          if (active) setStatus(value);
        },
        () => {
          if (active) setError("No se pudo consultar este equipo.");
        },
      );
    update();
    const timer = linked ? setInterval(update, 8000) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [allowed, busy, linked, id]);

  async function configure(action: Action) {
    setBusy(true);
    setError("");
    try {
      setStatus(await request(action));
    } catch {
      setError("No se pudo completar la operación. Revisa la URL y las credenciales.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsPageContainer>
      <SettingsSection title="UPCode Sync">
        <div id="upcode-sync" className="max-w-lg space-y-4 p-4 text-sm">
          <p>
            Conecta este equipo a tu servidor para acceder desde el móvil. Mantén UPCode abierto
            mientras lo uses en remoto.
          </p>
          {!allowed ? (
            <p>Necesitas permisos para administrar las conexiones de este equipo.</p>
          ) : linked ? (
            <>
              <p role="status">
                {status.state === "online" ? "Conectado" : "Conectando…"} · {status.email}
              </p>
              <p className="break-all text-muted-foreground">
                {status.origin} · Caduca el {new Date(status.expires).toLocaleDateString()}
              </p>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void configure({ action: "logout" })}
              >
                Desconectar este equipo
              </Button>
            </>
          ) : status ? (
            <form
              key={status.state}
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                void configure({
                  action: "login",
                  origin: String(fields.get("origin")),
                  email: String(fields.get("email")),
                  password: String(fields.get("password")),
                });
                event.currentTarget.reset();
              }}
            >
              {status.state === "expired" && <p>La sesión ha caducado. Vuelve a iniciar sesión.</p>}
              <label className="grid gap-1">
                Servidor
                <Input
                  type="url"
                  name="origin"
                  required
                  defaultValue={status.origin}
                  placeholder="https://…"
                />
              </label>
              <label className="grid gap-1">
                Correo
                <Input
                  type="email"
                  name="email"
                  autoComplete="username"
                  required
                  defaultValue={status.email}
                />
              </label>
              <label className="grid gap-1">
                Contraseña
                <Input type="password" name="password" autoComplete="current-password" required />
              </label>
              <Button type="submit" disabled={busy}>
                {busy ? "Conectando…" : "Conectar este equipo"}
              </Button>
            </form>
          ) : null}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </div>
      </SettingsSection>
    </SettingsPageContainer>
  );
}
