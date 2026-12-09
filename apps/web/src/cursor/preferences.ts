import { useLocalStorage } from "../hooks/useLocalStorage";
import { CursorPreferencesSchema, DEFAULT_CURSOR_PREFERENCES } from "./styles";

export function useCursorPreferences() {
  return useLocalStorage(
    "upcode:cursor-effects:v1",
    DEFAULT_CURSOR_PREFERENCES,
    CursorPreferencesSchema,
  );
}
