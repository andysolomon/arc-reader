import { THEMES } from "@readaloud/tokens";
import { useSettings, useThemeId } from "../state/settings";

/** Step to the next theme in the list, as the shell's theme button does. */
export function useCycleTheme() {
  const theme = useThemeId();
  const set = useSettings((s) => s.set);
  return () => {
    const i = THEMES.findIndex((t) => t.id === theme);
    set("theme", THEMES[(i + 1) % THEMES.length].id);
  };
}
