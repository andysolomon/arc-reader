/**
 * VIEW: Studio's model terms, a pure function of the Model. Markup and classes are the React
 * notice's (components/studio/ModelTerms.tsx before the move). Nothing shows while the terms are
 * loading or once every model's terms are accepted.
 */
import { Option } from "effect";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { button } from "../../view/kit";
import { Message, type Model, type Terms } from "./model";

type H = HtmlBuilder<Message>;

const model_ = (model: Model, h: H, terms: Terms): Html => {
  const reviewed = model.checked.includes(terms.repo);
  return h.keyed("div")(terms.repo, [h.Class("flex flex-col gap-3 rounded-control border border-line p-4")], [
    h.h3([h.Class("break-all font-semibold")], [terms.repo]),
    h.p([], [`${terms.license} · ${terms.category}`]),
    h.p([h.Class("text-fg2")], [terms.notes]),
    ...(terms.evidenceUrl.startsWith("https://")
      ? [h.a([h.Class("underline"), h.Href(terms.evidenceUrl), h.Target("_blank"), h.Rel("noreferrer")], ["Read model terms and evidence"])]
      : []),
    h.label([h.Class("flex items-start gap-2")], [
      h.input([h.Class("mt-1"), h.Type("checkbox"), h.Checked(reviewed), h.OnClick(Message.ToggledReviewed({ repo: terms.repo, checked: !reviewed }))]),
      h.span([], [`I have reviewed these terms and have the rights required for my use of ${terms.repo}.`]),
    ]),
    button(h, { className: "self-start", disabled: !reviewed || Option.isSome(model.accepting), onClick: Message.ClickedAccept({ repo: terms.repo }) }, ["Accept terms for this model"]),
  ]);
};

/** The notice, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html | null => {
  const { loading } = model;
  if (loading._tag === "Loading") return null;
  const loadError = loading._tag === "Failed" ? loading.error : "";
  const pending = loading._tag === "Loaded" ? loading.models.filter((terms) => !terms.accepted) : [];
  if (!pending.length && !loadError) return null;
  const error = model.error || loadError;
  return h.div([h.Class("rounded-control border border-line bg-bg2 p-4 text-sm")], [
    h.div([h.Class("flex flex-wrap items-center justify-between gap-3")], [
      h.p([], [loadError ? "Could not check voice model terms." : "Voice generation needs model license acceptance."]),
      button(h, { onClick: Message.ClickedToggleTerms() }, [model.open ? "Hide model terms" : "Review model terms"]),
    ]),
    ...(model.open ? [h.div([h.Class("mt-4 flex flex-col gap-4")], [
      h.p([h.Class("text-fg2")], ["These disclosures come from VoiceStudio. Review the linked terms before confirming that your use is permitted."]),
      ...pending.map((terms) => model_(model, h, terms)),
      ...(error ? [h.p([h.Role("alert"), h.Class("rounded-control border border-line bg-bg3 p-3 text-sm text-danger")], [error])] : []),
    ])] : []),
  ]);
});
