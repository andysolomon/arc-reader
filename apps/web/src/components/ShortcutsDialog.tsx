import { Kbd } from "@readaloud/ui";
import { SHORTCUTS } from "../data/shortcuts";

/** Every shortcut, for the Settings page. The keyboard sheet itself is the shell's (src/shell/view.ts). */
export function ShortcutsGrid() {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-8 gap-y-1">
      {SHORTCUTS.map(([what, key]) => (
        <div key={what} className="flex items-center justify-between border-b border-line py-2">
          <span className="text-fg2">{what}</span>
          <Kbd>{key}</Kbd>
        </div>
      ))}
    </div>
  );
}
