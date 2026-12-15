import { useEffect } from "react";
import {
  getClientSettings,
  persistClientSettingsPatch,
  useClientSettings,
  useClientSettingsHydrated,
} from "../../hooks/useSettings";

export function SyncPreferences() {
  const size = useClientSettings((s) => s.fontSizeInterface);
  const ready = useClientSettingsHydrated();
  useEffect(() => {
    const bridge = window.desktopBridge;
    if (!ready || !bridge?.upcodeSync) return;
    let active = true;
    const refresh = async () => {
      const result = await bridge.upcodeSync?.({ action: "font", size });
      if (
        active &&
        result?.enabled &&
        result.font &&
        result.size !== null &&
        result.size !== size &&
        getClientSettings().fontSizeInterface === size
      ) {
        await persistClientSettingsPatch({ fontSizeInterface: result.size });
      }
    };
    const update = () => {
      void refresh().catch(() => undefined);
    };
    update();
    const unsubscribe = bridge.onUpcodeSync?.(update);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [ready, size]);
  return null;
}
