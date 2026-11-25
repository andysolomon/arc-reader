/** Studio's tools, and which one a Studio page shows. Pure, so `update`, the view and React share it. */

export const TOOLS: ReadonlyArray<readonly [string, string]> = [
  ["gallery", "Voice gallery"], ["clone", "Clone"], ["design", "Design"], ["dub", "Dub video"], ["dictate", "Dictate"], ["transcribe", "Transcribe"],
];

/** The tool a Studio page shows: the one it names, or the gallery. */
export const toolOf = (pathname: string) => {
  const named = pathname.replace(/\/$/, "").split("/")[2] ?? "gallery";
  return TOOLS.some(([id]) => id === named) ? named : "gallery";
};

/** The tools drawn by the Foldkit frame; the rest are still React. */
export const isFoldkitTool = (tool: string) => tool === "transcribe" || tool === "dictate" || tool === "clone" || tool === "design";

export const isTranscribeTool = (tool: string) => tool === "transcribe" || tool === "dictate";

/** The saved voice a Studio page re-records: Voices links Clone here with `?voice=<id>`. */
export const rerecordingOf = (tool: string, search: string): string | null =>
  tool === "clone" ? new URLSearchParams(search).get("voice") || null : null;
