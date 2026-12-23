import { syncConnectionId } from "@upcode/shared/remote";
import { EnvironmentNotRegisteredError } from "@upcode/client-runtime/connection";
import * as Cause from "effect/Cause";
import { EnvironmentId } from "@upcode/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { ScreenScrollView } from "../../components/ScreenScrollView";
import { AppText, AppTextInput } from "../../components/AppText";
import { environmentCatalog } from "../../connection/catalog";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { useConnectionController } from "./useConnectionController";

const key = "upcode.sync.session";
const Login = Schema.Struct({ token: Schema.String, expires: Schema.Number });
const Session = Schema.Struct({
  ...Login.fields,
  origin: Schema.String,
  email: Schema.String,
  ids: Schema.Array(EnvironmentId),
});
type Session = typeof Session.Type;
const Directory = Schema.Struct({
  environments: Schema.Array(
    Schema.Struct({
      environmentId: EnvironmentId,
      label: Schema.String,
    }),
  ),
});
const Grant = Schema.Struct({ route: Schema.String, credential: Schema.String });

const decodeSaved = Schema.decodeUnknownSync(Schema.fromJsonString(Session));
const decodeLogin = Schema.decodeUnknownSync(Login);
const decodeDirectory = Schema.decodeUnknownSync(Directory);
const decodeGrant = Schema.decodeUnknownSync(Grant);

function serverOrigin(value: string) {
  const url = new URL(value.trim());
  const local =
    __DEV__ &&
    url.protocol === "http:" &&
    ["10.0.2.2", "127.0.0.1", "localhost"].includes(url.hostname);
  if (
    (!local && url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error("Invalid origin");
  return url.origin;
}

async function request(
  origin: string,
  path: string,
  token?: string,
  body?: object,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(serverOrigin(origin) + "/v1/" + path, {
      method: body ? "POST" : "GET",
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw Error(String(response.status));
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function SyncScreen() {
  return (
    <SettingsScreen title="UPCode Sync">
      <ScreenScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="px-5 py-5">
        <SyncForm />
      </ScreenScrollView>
    </SettingsScreen>
  );
}

export function SyncForm() {
  const { connectPairingUrl, connectedEnvironments } = useConnectionController();
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  const [session, setSession] = useState<Session | null>(null);
  const [origin, setOrigin] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    void SecureStore.getItemAsync(key)
      .then((raw) => {
        if (!raw) return;
        const saved = decodeSaved(raw);
        setOrigin(saved.origin);
        setEmail(saved.email);
        setSession(saved);
      })
      .catch(() => setMessage("No se pudo leer la sesión."))
      .finally(() => setBusy(false));
  }, []);

  async function save(next: Session) {
    await SecureStore.setItemAsync(key, JSON.stringify(next));
    setSession(next);
  }
  async function sync() {
    setBusy(true);
    setMessage("");
    try {
      let active = session;
      if (!active) {
        const base = serverOrigin(origin);
        const login = decodeLogin(
          await request(base, "login", undefined, {
            email: email.trim(),
            password,
            role: "client",
          }),
        );
        active = { ...login, origin: base, email: email.trim(), ids: [] };
        await save(active);
      }
      const { environments } = decodeDirectory(
        await request(active.origin, "environments", active.token),
      );
      const connected: string[] = [];
      const failed: string[] = [];
      for (const environment of environments) {
        const { environmentId } = environment;
        const sameName = environments.filter((item) => item.label === environment.label);
        const label =
          sameName.length > 1
            ? environment.label + " (" + environmentId.slice(-6) + ")"
            : environment.label;
        if (
          active.ids.includes(environmentId) &&
          connectedEnvironments.some(
            (item) => item.environmentId === environmentId && item.connectionState === "connected",
          )
        ) {
          connected.push(label);
          continue;
        }
        try {
          const grant = decodeGrant(
            await request(active.origin, "pair", active.token, { environmentId }),
          );
          if (!/^[a-f0-9]{64}$/.test(grant.route)) throw Error("Invalid route");
          const url =
            active.origin +
            "/sync/" +
            grant.route +
            "/#token=" +
            encodeURIComponent(grant.credential);
          const result = await connectPairingUrl(url, environmentId);
          if (AsyncResult.isFailure(result)) throw Error("Pairing failed");
          if (!active.ids.includes(environmentId)) {
            active = { ...active, ids: [...active.ids, environmentId] };
            await save(active);
          }
          connected.push(label);
        } catch {
          failed.push(label);
        }
      }
      setMessage(
        [
          connected.length ? "Vinculados · " + connected.join(", ") : "",
          failed.length ? "Sin vincular · " + failed.join(", ") : "",
          environments.length ? "" : "Sin equipos en línea. Abre UPCode Sync en tu ordenador.",
        ]
          .filter(Boolean)
          .join("\n"),
      );
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === "429"
          ? "Espera un minuto antes de volver a intentarlo."
          : session
            ? "Revisa la conexión o cierra sesión para volver a entrar."
            : "Revisa la URL del servidor, el correo y la contraseña.",
      );
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  async function logout(active: Session) {
    setBusy(true);
    try {
      let offline = false;
      await request(active.origin, "logout", active.token, {}).catch(() => {
        offline = true;
      });
      for (const environmentId of active.ids) {
        const result = await removeRoute({
          environmentId,
          routeId: syncConnectionId(environmentId, active.origin),
        });
        if (
          AsyncResult.isFailure(result) &&
          !(Cause.squash(result.cause) instanceof EnvironmentNotRegisteredError)
        )
          throw Error("Remove failed");
      }
      await SecureStore.deleteItemAsync(key);
      setSession(null);
      setMessage(
        offline
          ? "Sesión borrada del móvil. No se pudo confirmar la revocación en el servidor."
          : "",
      );
    } catch {
      setMessage("No se pudo completar el cierre de sesión.");
    } finally {
      setBusy(false);
    }
  }
  const inputStyle = "rounded-xl bg-subtle px-4 py-3 text-base text-foreground";
  return (
    <View className="gap-3 rounded-[22px] bg-grouped-card p-4">
      <AppText className="font-upcode-bold text-lg text-foreground">UPCode Sync</AppText>
      {session ? (
        <AppText className="text-sm text-foreground-muted">
          {session.email}
          {"\n"}
          {session.origin}
          {"\n"}
          {session.ids.length === 1
            ? "1 equipo vinculado"
            : session.ids.length + " equipos vinculados"}
        </AppText>
      ) : (
        <>
          <AppTextInput
            accessibilityLabel="Servidor"
            placeholder="https://…"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            value={origin}
            onChangeText={setOrigin}
            className={inputStyle}
          />
          <AppTextInput
            accessibilityLabel="Correo"
            placeholder="Correo"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
            className={inputStyle}
          />
          <AppTextInput
            accessibilityLabel="Contraseña"
            placeholder="Contraseña"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            className={inputStyle}
          />
        </>
      )}
      {message ? (
        <AppText accessibilityLiveRegion="polite" className="text-sm text-foreground-muted">
          {message}
        </AppText>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={busy || (!session && !(origin && email && password))}
        onPress={() => void sync()}
        className="items-center rounded-xl bg-foreground py-3"
      >
        <AppText className="font-upcode-bold text-background">
          {busy ? "Conectando…" : session ? "Actualizar equipos" : "Iniciar sesión"}
        </AppText>
      </Pressable>
      {session ? (
        <Pressable
          disabled={busy}
          onPress={() => void logout(session)}
          accessibilityRole="button"
          className="items-center py-2"
        >
          <AppText className="text-foreground">Cerrar sesión</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
