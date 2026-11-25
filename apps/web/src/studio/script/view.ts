/**
 * VIEW: the passage card, as components/studio/ReadingScript.tsx drew it.
 */
import { Option } from "effect";
import type { Html } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { button } from "../../view/kit";
import { Message, type Model } from "./model";

export const view = defineView<Model, Message>((model, h): Html =>
  h.section([h.AriaLabel("Script to read"), h.Class("rounded-control bg-bg3 p-4")], [
    h.div([h.Class("flex flex-wrap items-center justify-between gap-2")], [
      h.h3([h.Class("text-sm text-fg2")], ["Read this aloud as you record"]),
      button(h, { size: "sm", variant: "ghost", loading: model.loading, onClick: Message.ClickedAnother() }, ["Another passage"]),
    ]),
    ...Option.match(model.script, {
      onNone: () => [h.p([h.Role("status"), h.Class("mt-3 text-sm text-fg2")], [model.failed ? "Couldn't load a passage from NPR. Try another, or read anything you like." : "Finding a passage from NPR…"])],
      onSome: (script) => [
        h.p([h.Class("mt-3 font-serif text-lg leading-relaxed"), h.AriaBusy(model.loading)], [script.text]),
        h.p([h.Class("mt-3 text-xs text-fg2")], ["From NPR · ", h.a([h.Class("underline"), h.Href(script.url), h.Target("_blank"), h.Rel("noreferrer")], [script.title])]),
        ...(model.failed ? [h.p([h.Role("status"), h.Class("mt-2 text-sm text-fg2")], ["Couldn't load another passage. Try again in a moment."])] : []),
      ],
    }),
  ]));
