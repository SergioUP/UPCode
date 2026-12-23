import { createFileRoute } from "@tanstack/react-router";
import { makeEnvironmentHttpApiClient } from "@upcode/client-runtime/rpc";
import {
  AuthRelayWriteScope,
  type MobileSyncAction,
  type MobileSyncStatus,
} from "@upcode/contracts";
import * as Effect from "effect/Effect";
import { useEffect, useState } from "react";
import { SettingsPageContainer, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { QRCodeSvg } from "../components/ui/qr-code";
import { Input } from "../components/ui/input";
import * as Primary from "../environments/primary/httpLayer";
import { resolvePrimaryEnvironmentHttpUrl } from "../environments/primary/target";
import { usePrimaryEnvironmentId } from "../state/environments";
import { useEnvironmentScope } from "../state/session";

export const Route = createFileRoute("/settings/sync")({ component: SyncSettings });

type Action = typeof MobileSyncAction.Type;
function request(payload?: Action) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const client = yield* makeEnvironmentHttpApiClient(resolvePrimaryEnvironmentHttpUrl("/"));
      if (!payload) return yield* client.connect.syncStatus({ headers: {} });
      switch (payload.action) {
        case "enroll":
          return yield* client.connect.syncConfigure({ payload, headers: {} });
        case "claim":
          return yield* client.connect.syncConfigure({ payload, headers: {} });
        case "cancel":
          return yield* client.connect.syncConfigure({ payload, headers: {} });
        case "logout":
          return yield* client.connect.syncConfigure({ payload, headers: {} });
        case "login":
          return yield* client.connect.syncConfigure({ payload, headers: {} });
      }
    }).pipe(Effect.provide(Primary.layer)),
  );
}

function SyncSettings() {
  const id = usePrimaryEnvironmentId();
  const allowed = useEnvironmentScope(id, AuthRelayWriteScope);
  const [status, setStatus] = useState<typeof MobileSyncStatus.Type>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const code = status?.state === "pairing" ? status.code : undefined;
  const linked = status?.state === "online" || status?.state === "connecting";
  useEffect(() => {
    if (!id || !allowed || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function update() {
      try {
        const value = await request(code ? { action: "claim", code } : undefined);
        if (!active) return;
        setStatus(value);
        setError("");
      } catch {
        if (active) setError("No se pudo consultar la conexión. Comprueba el servidor.");
      }
      if (active && (linked || code)) timer = setTimeout(update, code ? 3000 : 8000);
    }
    void update();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [allowed, busy, linked, code, id]);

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
          ) : status && code ? (
            <div className="space-y-4">
              <h3 className="text-base font-semibold">{status.label}</h3>
              <p>
                Comprueba que el móvil usa {status.origin}. Abre UPCode Sync → Añadir equipo.
                Escanea el QR o escribe el código y confirma el nombre.
              </p>
              <QRCodeSvg
                value={"upcode-link:v1:" + code}
                title="Vincular equipo"
                size={182}
                marginSize={4}
                foregroundColor="#111318"
                backgroundColor="#ffffff"
              />
              <p className="font-mono text-2xl tracking-widest">
                {code.slice(0, 4)} {code.slice(4)}
              </p>
              <p role="status">
                Esperando aprobación hasta las {new Date(status.expires).toLocaleTimeString()}.
              </p>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void configure({ action: "cancel", code })}
              >
                Cancelar
              </Button>
            </div>
          ) : status ? (
            <>
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  void configure({
                    action: "enroll",
                    label: String(fields.get("label") ?? ""),
                    origin: String(fields.get("origin") ?? ""),
                    linkOrigin: String(fields.get("linkOrigin") ?? ""),
                  });
                }}
              >
                <label className="grid gap-1">
                  Servidor de Sync
                  <Input
                    name="origin"
                    type="url"
                    required
                    defaultValue={status.origin}
                    placeholder="https://…"
                  />
                </label>
                <label className="grid gap-1">
                  Servidor de vinculación
                  <Input name="linkOrigin" type="url" required placeholder="https://…" />
                </label>
                <p className="text-muted-foreground">
                  Usa el mismo servidor de Sync que en el móvil y el dominio de alta de tu
                  instalación. Si no tienes un segundo dominio, inicia sesión manualmente.
                </p>
                <label className="grid gap-1">
                  Nombre del equipo
                  <Input
                    name="label"
                    placeholder="Usar el nombre de este ordenador"
                    autoComplete="off"
                    maxLength={80}
                  />
                </label>
                <Button type="submit" disabled={busy}>
                  Vincular con el móvil
                </Button>
              </form>
              <details>
                <summary>Iniciar sesión o usar otro servidor</summary>
                <form
                  key={status.state}
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    const clientId = String(fields.get("clientId") ?? "").trim();
                    const clientSecret = String(fields.get("clientSecret") ?? "").trim();
                    if (Boolean(clientId) !== Boolean(clientSecret)) {
                      setError("Completa ambos campos de Cloudflare Access.");
                      return;
                    }
                    void configure({
                      action: "login",
                      origin: String(fields.get("origin")),
                      email: String(fields.get("email")),
                      password: String(fields.get("password")),
                      ...(clientId ? { access: { clientId, clientSecret } } : {}),
                    });
                    event.currentTarget.reset();
                  }}
                >
                  {status.state === "expired" && (
                    <p>La sesión ha caducado. Vuelve a iniciar sesión.</p>
                  )}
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
                    <Input
                      type="password"
                      name="password"
                      autoComplete="current-password"
                      required
                    />
                  </label>
                  <details>
                    <summary>Cloudflare Access (opcional)</summary>
                    <div className="mt-3 grid gap-3">
                      <label className="grid gap-1">
                        Client ID de este equipo
                        <Input name="clientId" autoComplete="off" />
                      </label>
                      <label className="grid gap-1">
                        Client Secret
                        <Input name="clientSecret" type="password" autoComplete="off" />
                      </label>
                    </div>
                  </details>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Conectando…" : "Conectar este equipo"}
                  </Button>
                </form>
              </details>
            </>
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
