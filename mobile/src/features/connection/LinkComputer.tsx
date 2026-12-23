import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Schema from "effect/Schema";
import { EnvironmentId } from "@t3tools/contracts";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useFinish } from "../../lib/studio";
import { parseLinkCode } from "./syncAccess";

const Device = Schema.Struct({ label: Schema.String, environmentId: EnvironmentId });
const review = Schema.decodeUnknownSync(
  Schema.Struct({
    ...Device.fields,
    code: Schema.String,
    requestId: Schema.String,
    expires: Schema.Number,
  }),
);
const directory = Schema.decodeUnknownSync(
  Schema.Struct({ devices: Schema.Array(Device), available: Schema.Boolean }),
);

export function LinkComputer({
  call,
  refresh,
  forget,
  disabled,
}: {
  call: (path: string, body: object) => Promise<unknown>;
  refresh: (id: EnvironmentId) => Promise<void>;
  forget: (id: EnvironmentId) => Promise<void>;
  disabled: boolean;
}) {
  const finish = useFinish();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<ReturnType<typeof review>>();
  const [list, setList] = useState<ReturnType<typeof directory>>();
  const [error, setError] = useState("");
  const [camera, setCamera] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const locked = disabled || busy;
  async function run(task: () => Promise<void>) {
    if (locked) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(
        e instanceof Error && e.message === "503"
          ? "No hay credenciales de equipo disponibles."
          : "No se pudo completar la vinculación. Comprueba el código, la conexión y la caducidad.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function load() {
    setList(directory(await call("links", {})));
  }
  function inspect(value: string) {
    setCamera(false);
    const id = parseLinkCode(value);
    if (!id) {
      setError("Usa el código de ocho caracteres que aparece en tu PC.");
      return;
    }
    void run(async () => {
      const next = review(await call("links/preview", { code: id }));
      if (next.code !== id || next.expires <= Date.now()) throw Error("expired");
      setPending(next);
    });
  }
  function keyButton(
    title: string,
    action: () => void,
    icon?: "plus" | "qrcode.viewfinder" | "xmark",
  ) {
    return (
      <Pressable
        key={title}
        accessibilityRole="button"
        disabled={locked}
        onPress={action}
        style={{ borderRadius: finish?.radius ?? 14, opacity: locked ? 0.55 : 1 }}
        className="min-h-14 flex-row items-center justify-center gap-2 bg-secondary px-3 py-2 active:opacity-70"
      >
        {icon ? (
          <SymbolView name={icon} size={19} tintColorClassName="accent-primary-text" />
        ) : null}
        <AppText className="shrink text-center text-base font-t3-semibold text-primary-text">
          {title}
        </AppText>
      </Pressable>
    );
  }
  return (
    <View className="mt-4 gap-3">
      {keyButton(
        open ? "Cerrar vinculación" : "Añadir equipo",
        () => {
          if (!open) void run(load);
          setOpen(!open);
          setCamera(false);
          setPending(undefined);
          setCode("");
          setError("");
        },
        open ? "xmark" : "plus",
      )}
      {open ? (
        <View className="gap-3">
          {pending ? (
            <>
              <AppText textRole="headline" className="font-t3-bold">
                {pending.label}
              </AppText>
              <AppText className="font-mono text-lg text-primary-text">
                {pending.code.slice(0, 4)} {pending.code.slice(4)}
              </AppText>
              <AppText className="text-sm text-foreground-secondary">
                Comprueba que el nombre y el código coinciden con los del ordenador que quieres
                controlar. Caduca a las {new Date(pending.expires).toLocaleTimeString()}.
              </AppText>
              {keyButton(
                "Aprobar equipo",
                () =>
                  void run(async () => {
                    await call("links/approve", {
                      code: pending.code,
                      requestId: pending.requestId,
                    });
                    setPending(undefined);
                    setCode("");
                    setOpen(false);
                    await refresh(pending.environmentId);
                  }),
              )}
              {keyButton(
                "Rechazar",
                () =>
                  void run(async () => {
                    await call("links/reject", {
                      code: pending.code,
                      requestId: pending.requestId,
                    });
                    setPending(undefined);
                    setCode("");
                  }),
              )}
            </>
          ) : (
            <>
              <AppText className="text-sm text-foreground-secondary">
                En el PC abre Ajustes → UPCode Sync → Vincular con el móvil.
              </AppText>
              {camera ? (
                <CameraView
                  style={{ height: 210 }}
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={locked ? undefined : ({ data }) => inspect(data)}
                />
              ) : null}
              {keyButton(
                camera ? "Cerrar cámara" : "Escanear QR",
                () =>
                  void run(async () => {
                    if (camera) {
                      setCamera(false);
                      return;
                    }
                    if (permission?.granted || (await requestPermission()).granted) setCamera(true);
                    else setError("Puedes escribir el código sin usar la cámara.");
                  }),
                "qrcode.viewfinder",
              )}
              <AppTextInput
                accessibilityLabel="Código de vinculación"
                placeholder="Código de 8 caracteres"
                autoCapitalize="characters"
                autoCorrect={false}
                autoComplete="off"
                maxLength={10}
                value={code}
                onChangeText={setCode}
                onSubmitEditing={() => inspect(code)}
              />
              {keyButton("Comprobar código", () => inspect(code))}
              {list && !list.available ? (
                <AppText className="text-warning-foreground">
                  No quedan credenciales disponibles.
                </AppText>
              ) : null}
              {list?.devices.map((item) => (
                <View key={item.environmentId} className="gap-2">
                  <AppText className="text-base font-t3-medium text-foreground">
                    {item.label}
                  </AppText>
                  {keyButton("Desvincular " + item.label, () =>
                    Alert.alert("Desvincular equipo", item.label, [
                      { text: "Cancelar", style: "cancel" },
                      {
                        text: "Desvincular",
                        style: "destructive",
                        onPress: () =>
                          void run(async () => {
                            await call("links/revoke", { environmentId: item.environmentId });
                            await forget(item.environmentId);
                            await load();
                          }),
                      },
                    ]),
                  )}
                </View>
              ))}
            </>
          )}
          {error ? (
            <AppText accessibilityLiveRegion="polite" className="text-sm text-foreground">
              {error}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
