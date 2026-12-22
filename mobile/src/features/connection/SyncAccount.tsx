import { defaultSyncOrigin } from "./syncAccess";
import { LinkComputer } from "./LinkComputer";
import { useFinish, headingStyle } from "../../lib/studio";
import { syncConnectionId } from "@t3tools/shared/remote";
import { EnvironmentNotRegisteredError } from "@t3tools/client-runtime/connection";
import * as Cause from "effect/Cause";
import { EnvironmentId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import * as Schema from "effect/Schema";
import { Login, type Session, saveSession, useSyncAuth } from "./syncSession";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SyncAccent, SyncTint } from "../../components/ui/SyncTint";
import { T3Wordmark } from "../../components/T3Wordmark";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAtomValue } from "@effect/atom-react";
import { connectPairingUrl as pairingCommand } from "../../connection/onboarding";
import { Alert, Pressable, View, useWindowDimensions } from "react-native";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { environmentCatalog } from "../../connection/catalog";
import { useAtomCommand } from "../../state/use-atom-command";

import { accessHeaders, parseAccessProfile } from "./syncAccess";
import { isDocumentPickerCacheFile } from "../../lib/composerAttachmentFiles";
import { syncRouteIds } from "./syncRoutes";
import { useConnectionController } from "./useConnectionController";

const Directory = Schema.Struct({
  environments: Schema.Array(
    Schema.Struct({
      environmentId: EnvironmentId,
      label: Schema.String,
    }),
  ),
});
const Grant = Schema.Struct({ route: Schema.String, credential: Schema.String });

const decodeLogin = Schema.decodeUnknownSync(Login);
const decodeDirectory = Schema.decodeUnknownSync(Directory);
const decodeGrant = Schema.decodeUnknownSync(Grant);

function serverOrigin(value: string) {
  const url = new URL(value.trim());
  if (/(^|\.)t3\.codes\.?$/i.test(url.hostname)) throw Error("Private server required");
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
  access?: Session["access"],
): Promise<unknown> {
  if (access && !origin.startsWith("https://")) throw Error("HTTPS required");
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
        ...accessHeaders(access),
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

async function pairingFor(session: Session, environmentId: EnvironmentId) {
  const grant = decodeGrant(
    await request(session.origin, "pair", session.token, { environmentId }, session.access),
  );
  if (!/^[a-f0-9]{64}$/.test(grant.route)) throw Error("Invalid route");
  return {
    pairingUrl:
      session.origin + "/sync/" + grant.route + "/#token=" + encodeURIComponent(grant.credential),
    expectedEnvironmentId: environmentId,
  };
}

let restoring = Promise.resolve();

// Older installations can retain the account in SecureStore but have no entries in the new catalog.
// Restore its known machines once. Never replace a manually configured route on startup.
export function RestoreSyncCatalog() {
  const { session, isLoaded, isSignedIn } = useSyncAuth();
  const attempted = useRef(false);
  const empty = useAtomValue(environmentCatalog.catalogValueAtom, (catalog) =>
    catalog.isReady ? catalog.entries.size === 0 : undefined,
  );
  const connect = useAtomCommand(pairingCommand, { reportFailure: false });
  useEffect(() => {
    if (attempted.current || !isLoaded || empty === undefined) return;
    attempted.current = true;
    if (!session || !isSignedIn || !empty || !session.ids.length) return;
    restoring = (async () => {
      const { environments } = decodeDirectory(
        await request(session.origin, "environments", session.token, undefined, session.access),
      );
      for (const { environmentId } of environments) {
        if (!session.ids.includes(environmentId)) continue;
        try {
          await connect(await pairingFor(session, environmentId));
        } catch {
          // A host can disconnect while listing. Refresh in Sync retries just the missing routes.
        }
      }
    })().catch(() => undefined);
  }, [connect, empty, isLoaded, isSignedIn, session]);
  return null;
}

export function SyncAccount({ onClose }: { readonly onClose: () => void }) {
  const { session, isLoaded, isSignedIn, lastOrigin } = useSyncAuth();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const finish = useFinish();
  const [editServer, setEditServer] = useState(false);
  const [origin, setOrigin] = useState(lastOrigin || defaultSyncOrigin);
  const [email, setEmail] = useState(session?.email ?? "");
  const [password, setPassword] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { connectPairingUrl, connectedEnvironments } = useConnectionController();
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const routes = useMemo(
    () => syncRouteIds(catalog.entries, session?.origin ?? ""),
    [catalog.entries, session?.origin],
  );
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, { reportFailure: false });
  async function importProfile() {
    setBusy(true);
    setMessage("");
    try {
      const { getDocumentAsync } = await import("expo-document-picker");
      const { File, Paths } = await import("expo-file-system");
      const result = await getDocumentAsync({
        type: "text/plain",
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const uri = result.assets[0]?.uri;
      if (!uri) throw Error("Missing file");
      const file = new File(uri);
      try {
        if (file.size > 4096) throw Error("Unexpected size");
        const profile = parseAccessProfile(await file.text());
        const base = serverOrigin(profile.origin);
        setOrigin(base);
        setEditServer(false);
        setClientId(profile.clientId);
        setClientSecret(profile.clientSecret);
        setMessage(
          "Comprueba el servidor e inicia sesión para guardar el acceso en el almacén seguro del móvil.",
        );
      } finally {
        if (isDocumentPickerCacheFile(uri, Paths.cache.uri) && file.exists) file.delete();
      }
    } catch {
      setClientSecret("");
      setMessage("No se pudo importar el archivo de Cloudflare Access.");
    } finally {
      setBusy(false);
    }
  }

  async function sync(expected?: EnvironmentId) {
    setBusy(true);
    setMessage("");
    let active = session;
    try {
      await restoring;
      if (!active) {
        const base = serverOrigin(origin);
        if (Boolean(clientId.trim()) !== Boolean(clientSecret.trim())) {
          setMessage("Completa ambos campos de Cloudflare Access.");
          return;
        }
        const access = clientId.trim()
          ? { clientId: clientId.trim(), clientSecret: clientSecret.trim() }
          : undefined;
        const login = decodeLogin(
          await request(
            base,
            "login",
            undefined,
            {
              email: email.trim(),
              password,
              role: "client",
            },
            access,
          ),
        );
        active = { ...login, origin: base, email: email.trim(), ids: [], access };
        // A registered route must always have a persisted account that can sign out.
        try {
          await saveSession(active);
        } catch {
          await request(base, "logout", login.token, {}, access).catch(() => undefined);
          setMessage("No se pudo guardar la sesión en este dispositivo.");
          return;
        }
      }
      const current = active;
      const load = async () =>
        decodeDirectory(
          await request(current.origin, "environments", current.token, undefined, current.access),
        ).environments;
      let environments = await load();
      if (expected) {
        setMessage("Aprobado. Esperando la conexión del ordenador…");
        for (
          let attempt = 0;
          attempt < 6 && !environments.some((e) => e.environmentId === expected);
          attempt++
        ) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          environments = await load();
        }
        if (!environments.some((e) => e.environmentId === expected)) {
          setMessage(
            "El PC está aprobado. Mantén abierta la vinculación en el PC y pulsa Actualizar equipos cuando se conecte.",
          );
          return;
        }
      }
      const known = new Set([...active.ids, ...routes]);
      let connected = 0;
      const failed: string[] = [];
      for (const environment of environments) {
        const { environmentId } = environment;
        const sameName = environments.filter((item) => item.label === environment.label);
        const label =
          sameName.length > 1
            ? environment.label + " (" + environmentId.slice(-6) + ")"
            : environment.label;
        if (
          routes.has(environmentId) &&
          connectedEnvironments.some(
            (item) => item.environmentId === environmentId && item.connectionState === "connected",
          )
        ) {
          connected += 1;
          continue;
        }
        try {
          const { pairingUrl } = await pairingFor(active, environmentId);
          const result = await connectPairingUrl(pairingUrl, environmentId);
          if (AsyncResult.isFailure(result)) throw Error("Pairing failed");
          known.add(environmentId);
          connected += 1;
        } catch {
          failed.push(label);
        }
      }
      const labels = { ...active.labels };
      const changed = environments.some(
        ({ environmentId, label }) => known.has(environmentId) && labels[environmentId] !== label,
      );
      for (const { environmentId, label } of environments)
        if (known.has(environmentId)) labels[environmentId] = label;
      if (known.size !== active.ids.length || changed) {
        try {
          await saveSession({ ...active, ids: [...known], labels });
        } catch {
          setMessage("No se pudo guardar la lista de equipos. Vuelve a actualizarla.");
          return;
        }
      }
      if (!session && connected && !failed.length) onClose();
      setMessage(
        [
          connected && !failed.length ? "Equipos actualizados" : "",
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
          : active
            ? "Revisa la conexión o cierra sesión para volver a entrar."
            : "Revisa el servidor, la cuenta y las credenciales de Cloudflare Access.",
      );
    } finally {
      setPassword("");
      setClientSecret("");
      setBusy(false);
    }
  }
  async function logout(active: Session) {
    setBusy(true);
    try {
      await restoring;
      let offline = false;
      await request(active.origin, "logout", active.token, {}, active.access).catch(() => {
        offline = true;
      });
      for (const environmentId of new Set([...active.ids, ...routes])) {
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
      await saveSession(null);
      setClientId("");
      if (offline)
        Alert.alert(
          "UPCode Sync",
          "Sesión borrada del móvil. No se pudo confirmar la revocación en el servidor.",
        );
      onClose();
    } catch {
      setMessage("No se pudo completar el cierre de sesión.");
    } finally {
      setBusy(false);
    }
  }
  async function forget(environmentId: EnvironmentId) {
    if (!session) return;
    if (routes.has(environmentId)) {
      const result = await removeRoute({
        environmentId,
        routeId: syncConnectionId(environmentId, session.origin),
      });
      if (AsyncResult.isFailure(result)) throw Error("Remove failed");
    }
    const labels = { ...session.labels };
    delete labels[environmentId];
    await saveSession({
      ...session,
      labels,
      ids: session.ids.filter((id) => id !== environmentId),
    });
  }
  const displayName = (item: (typeof connectedEnvironments)[number]) =>
    session?.labels?.[item.environmentId] ?? item.environmentLabel;
  const submitting = busy || !isLoaded || !catalog.isReady;
  const disabled =
    submitting ||
    (!!session && !isSignedIn) ||
    (!session && !(origin.trim() && email.trim() && password));
  const field = "min-h-12 flex-1 border-0 bg-transparent p-0 text-base text-foreground";
  return (
    <View className="flex-1 bg-sheet" style={finish ? { backgroundColor: finish.deep } : undefined}>
      <SyncTint height={finish ? 185 : 310} />
      <ScreenScrollView
        style={{ marginTop: insets.top }}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: Math.max(0, 12 - insets.top),
          paddingBottom: Math.max(insets.bottom, 24),
          paddingHorizontal: width < 390 ? 16 : width < 430 ? 20 : 24,
        }}
      >
        <View className="mx-auto w-full max-w-lg">
          <View className="flex-row items-center justify-between py-3">
            <T3Wordmark height={23} />
            <Pressable
              hitSlop={10}
              accessibilityRole="button"
              onPress={onClose}
              className="min-h-11 justify-center px-1"
            >
              <AppText className="text-base font-t3-medium text-foreground">Cerrar</AppText>
            </Pressable>
          </View>
          <AppText
            accessibilityRole="header"
            className="mt-7 font-t3-bold text-foreground"
            style={{
              fontSize: 28,
              lineHeight: 34,
              letterSpacing: -0.4,
              ...(finish ? headingStyle(finish) : {}),
            }}
          >
            UPCode Sync
          </AppText>
          <AppText className="mt-2 mb-7 text-base leading-6 text-foreground-secondary">
            {session
              ? session.email
              : "Accede a las conversaciones de tus equipos con tu cuenta privada."}
          </AppText>
          {session ? (
            <View
              className="gap-3 rounded-[22px] bg-grouped-card p-5"
              style={{ borderRadius: finish?.panel ?? 22 }}
            >
              <AppText className="font-t3-bold text-base text-foreground">
                {routes.size === 1 ? "1 equipo vinculado" : routes.size + " equipos vinculados"}
              </AppText>
              <AppText className="text-sm text-foreground-secondary">{session.origin}</AppText>
              {connectedEnvironments
                .filter((item) => routes.has(item.environmentId))
                .map((item) => (
                  <View key={item.environmentId} className="flex-row items-center gap-3 pt-2">
                    <View
                      className="size-2 rounded-full"
                      style={{
                        backgroundColor:
                          item.connectionState === "connected" ? "#13a88c" : "#9499aa",
                      }}
                    />
                    <AppText className="flex-1 text-base text-foreground" numberOfLines={2}>
                      {displayName(item)}
                      {connectedEnvironments.some(
                        (other) =>
                          other.environmentId !== item.environmentId &&
                          displayName(other) === displayName(item),
                      )
                        ? " · " + item.environmentId.slice(-6)
                        : ""}
                    </AppText>
                    <AppText className="text-sm text-foreground-muted">
                      {item.connectionState === "connected" ? "En línea" : "Sin conexión"}
                    </AppText>
                  </View>
                ))}
            </View>
          ) : (
            <View className="gap-4">
              <View className="rounded-[20px] bg-grouped-card px-4 py-1">
                <View className={fontScale > 1.3 ? "gap-1 py-2" : "flex-row items-center gap-3"}>
                  <AppText
                    className={
                      fontScale > 1.3
                        ? "text-sm text-foreground-muted"
                        : "w-32 text-base text-foreground-muted"
                    }
                  >
                    Correo
                  </AppText>
                  <AppTextInput
                    accessibilityLabel="Correo"
                    keyboardType="email-address"
                    autoComplete="email"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={email}
                    onChangeText={setEmail}
                    className={field}
                  />
                </View>
                <View className="h-px bg-foreground/10" />
                <View className={fontScale > 1.3 ? "gap-1 py-2" : "flex-row items-center gap-3"}>
                  <AppText
                    className={
                      fontScale > 1.3
                        ? "text-sm text-foreground-muted"
                        : "w-32 text-base text-foreground-muted"
                    }
                  >
                    Contraseña
                  </AppText>
                  <AppTextInput
                    accessibilityLabel="Contraseña"
                    secureTextEntry
                    autoComplete="current-password"
                    value={password}
                    onChangeText={setPassword}
                    className={field}
                    onSubmitEditing={() => {
                      if (!disabled) void sync();
                    }}
                  />
                </View>
              </View>
              <View className="rounded-[20px] bg-grouped-card px-4 py-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: editServer }}
                  onPress={() => setEditServer(!editServer)}
                  className="min-h-12 flex-row items-center gap-3"
                >
                  <AppText className="text-base text-foreground">Servidor</AppText>
                  <AppText
                    className="flex-1 text-right text-sm text-foreground-muted"
                    numberOfLines={1}
                  >
                    {editServer ? "Ocultar" : origin || "Configurar"}
                  </AppText>
                </Pressable>
                {editServer ? (
                  <AppTextInput
                    accessibilityLabel="Servidor"
                    placeholder="https://…"
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={origin}
                    onChangeText={(value) => {
                      setOrigin(value);
                      setClientId("");
                      setClientSecret("");
                    }}
                    className="min-h-12 border-0 bg-transparent p-0 text-base text-foreground"
                  />
                ) : null}
              </View>
              <View
                className="rounded-[20px] bg-grouped-card px-4 py-2"
                style={{ borderRadius: finish?.panel ?? 20 }}
              >
                <AppText className="text-sm text-foreground-muted">
                  Cloudflare Access · opcional
                </AppText>
                <Pressable
                  disabled={submitting}
                  accessibilityRole="button"
                  className="min-h-12 justify-center"
                  onPress={() => void importProfile()}
                >
                  <AppText className="font-t3-medium text-base text-foreground">
                    Importar archivo de Access (.txt)
                  </AppText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setAdvanced(!advanced)}
                  className="min-h-14 justify-center"
                >
                  <AppText className="text-sm text-foreground-secondary">
                    {advanced ? "Ocultar credenciales" : "Introducir credenciales a mano"}
                  </AppText>
                </Pressable>
                {advanced ? (
                  <>
                    <AppTextInput
                      accessibilityLabel="Cloudflare Client ID"
                      secureTextEntry
                      placeholder="Client ID de este móvil"
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="off"
                      value={clientId}
                      onChangeText={setClientId}
                      className="min-h-12 border-0 bg-transparent text-base text-foreground"
                    />
                    <AppTextInput
                      accessibilityLabel="Cloudflare Client Secret"
                      placeholder="Client Secret"
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="off"
                      value={clientSecret}
                      onChangeText={setClientSecret}
                      className="min-h-12 border-0 bg-transparent text-base text-foreground"
                    />
                  </>
                ) : null}
              </View>
            </View>
          )}
          {session && !isSignedIn ? (
            <AppText className="mt-4 text-foreground">
              La sesión ha caducado. Cierra sesión para volver a entrar.
            </AppText>
          ) : null}
          {message ? (
            <AppText
              accessibilityLiveRegion="polite"
              className="mt-5 text-sm leading-5 text-foreground-muted"
            >
              {message}
            </AppText>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled, busy: submitting }}
            disabled={disabled}
            onPress={() => void sync()}
            style={{ borderRadius: finish?.radius ?? 18, opacity: disabled ? 0.65 : 1 }}
            className="mt-6 min-h-[54px] items-center justify-center overflow-hidden rounded-[18px] px-4 py-3 active:opacity-80"
          >
            <SyncAccent />
            <AppText
              className="font-t3-bold"
              style={{ color: finish?.ink ?? "#ffffff", fontSize: 16 }}
            >
              {submitting ? "Conectando…" : session ? "Actualizar equipos" : "Iniciar sesión"}
            </AppText>
          </Pressable>
          {session && isSignedIn && session.origin === defaultSyncOrigin ? (
            <LinkComputer
              disabled={submitting}
              call={(path, body) =>
                request(session.origin, path, session.token, body, session.access)
              }
              refresh={sync}
              forget={forget}
            />
          ) : null}
          {session ? (
            <Pressable
              disabled={submitting}
              onPress={() => void logout(session)}
              accessibilityRole="button"
              className="mt-3 min-h-12 items-center justify-center"
            >
              <AppText className="text-base text-foreground">Cerrar sesión</AppText>
            </Pressable>
          ) : null}
        </View>
      </ScreenScrollView>
    </View>
  );
}
