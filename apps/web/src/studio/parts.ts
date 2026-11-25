/**
 * View helpers Studio's Foldkit tools share, generic in the tool's Message: the panel, a labelled
 * field, the error notice and the microphone's button, as components/studio/shared.tsx drew them.
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { button } from "../view/kit";

export const FIELD = "w-full rounded-control border border-line bg-bg px-3 py-2.5 text-fg";
export const PANEL = "rounded-panel border border-line bg-bg2 p-5 sm:p-6";

export const field = <M>(h: HtmlBuilder<M>, label: string, control: Html): Html =>
  h.label([h.Class("flex min-w-0 flex-col gap-2 text-sm")], [h.span([h.Class("text-fg2")], [label]), control]);

export const errorNotice = <M>(h: HtmlBuilder<M>, error: string): ReadonlyArray<Html> =>
  error ? [h.p([h.Role("alert"), h.Class("rounded-control border border-line bg-bg3 p-3 text-sm text-danger")], [error])] : [];

/** Where a recording is: not started, waiting for the microphone, recording, or being closed into a file. */
export type MicState = { readonly _tag: "Idle" } | { readonly _tag: "Starting"; readonly take: number } | { readonly _tag: "Recording"; readonly take: number; readonly seconds: number } | { readonly _tag: "Finishing"; readonly take: number };

/** The microphone's button and its seconds, as Studio's Recorder drew them. */
export function recorder<M>(h: HtmlBuilder<M>, { mic, disabled, error, onRecord, onStop }: { mic: MicState; disabled: boolean; error: string; onRecord: M; onStop: M }): Html {
  const recording = mic._tag === "Recording";
  return h.div([h.Class("flex flex-col gap-2")], [
    h.div([h.Class("flex flex-wrap items-center gap-3")], [
      button(h, { disabled: disabled && !recording, loading: mic._tag === "Starting" || mic._tag === "Finishing", onClick: recording ? onStop : onRecord }, [recording ? "Stop recording" : "Record microphone"]),
      ...(recording ? [h.span([h.Role("status"), h.Class("text-sm text-fg2")], [`Recording · ${mic.seconds}s`])] : []),
    ]),
    ...errorNotice(h, error),
  ]);
}
