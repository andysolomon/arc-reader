import { Option } from "effect";
import type { Html } from "foldkit/html";
import { Check, Plus } from "lucide";
import { BANDS } from "@readaloud/practice/bands";
import { NAME_MAX, currentStreak, readerList } from "@readaloud/practice/progress";
import { Message, type Model, type Sheet } from "../model";
import { plural, tap } from "../text";
import { closeButton, icon, sheet, when, type H } from "./ui";

/** Switch, add, rename or remove the readers sharing this device. */
export function readersSheet(model: Model, state: Extract<Sheet, { _tag: "Readers" }>, h: H): Html {
  const { progress, today } = model;
  const renaming = Option.getOrNull(state.renaming);
  const confirming = Option.getOrNull(state.confirming);

  return sheet(h, "Readers", [
    h.div([h.Class("sheet-head")], [h.h1([h.Class("sheet-title")], ["Readers"]), closeButton(h, Message.ClickedCloseSheet())]),
    h.p([h.Class("sheet-text")], ["Each reader keeps their own level, streak, points and words on this device."]),
    h.div([h.Role("radiogroup"), h.AriaLabel("Reader"), h.Class("readers")], readerList(progress).map((r) => {
      const current = r.id === progress.readerId;
      const days = currentStreak({ streak: r.streak }, today);
      return h.keyed("div")(r.id, [h.Class("reader")], [
        h.button([h.Type("button"), h.Role("radio"), h.AriaChecked(current), h.Class("reader-pick"), h.OnClick(Message.PickedReader({ id: r.id }))], [
          h.span([h.Class("radio")], when(current, icon(h, Check, 13))),
          h.span([h.Class("list-main")], [
            h.span([h.Class("reader-name")], [r.name]),
            h.span([h.Class("list-sub")], [`${days ? `${days}-day streak · ` : ""}${plural(r.points, "point")}`]),
          ]),
        ]),
        current
          ? h.button([h.Type("button"), h.Class("reader-action"), h.OnClick(Message.ClickedRename())], ["Rename"])
          : h.button([h.Type("button"), h.Class(confirming === r.id ? "reader-action danger" : "reader-action"), h.OnClick(Message.ClickedRemoveReader({ id: r.id }))], [confirming === r.id ? "Remove?" : "Remove"]),
      ]);
    })),
    ...when(confirming, h.p([h.Role("status"), h.Class("small")], [`Removing a reader deletes their progress on this device. ${tap(model.coarsePointer)} “Remove?” to confirm.`])),
    ...when(renaming !== null, h.form([h.Class("field-row"), h.OnSubmit(Message.SubmittedRename())], [
      h.label([h.Class("sr-only"), h.For("reader-rename")], ["Reader's name"]),
      h.input([h.Id("reader-rename"), h.Class("field"), h.Type("text"), h.Maxlength(NAME_MAX), h.Value(renaming ?? ""), h.OnInput((name) => Message.ChangedRename({ name }))]),
      h.button([h.Type("submit"), h.Class("btn btn-soft"), h.Disabled(!renaming?.trim())], ["Save"]),
    ])),
    h.form([h.Class("field-row"), h.OnSubmit(Message.SubmittedNewReader())], [
      h.label([h.Class("sr-only"), h.For("reader-add")], ["New reader's name"]),
      h.input([h.Id("reader-add"), h.Class("field"), h.Type("text"), h.Placeholder("Add a reader"), h.Maxlength(NAME_MAX), h.Value(state.adding), h.OnInput((name) => Message.ChangedNewReader({ name }))]),
      h.button([h.Type("submit"), h.Class("btn btn-soft"), h.Disabled(!state.adding.trim() || Option.isNone(state.newId))], [icon(h, Plus, 18), h.span([], ["Add"])]),
    ]),
  ]);
}

/** Choosing a level from the reading screen. */
export const levelSheet = (model: Model, h: H): Html =>
  sheet(h, "Level", [
    h.div([h.Class("sheet-head")], [h.h1([h.Class("sheet-title")], ["Level"]), closeButton(h, Message.ClickedCloseSheet())]),
    h.p([h.Class("sheet-text")], ["Choosing a level brings a new passage at that level."]),
    h.div([h.Role("radiogroup"), h.AriaLabel("Level"), h.Class("readers")], BANDS.map((b) =>
      h.keyed("div")(b.id, [h.Class("reader")], [
        h.button([h.Type("button"), h.Role("radio"), h.AriaChecked(b.id === model.progress.band), h.Class("reader-pick"), h.OnClick(Message.PickedBand({ band: b.id }))], [
          h.span([h.Class("radio")], when(b.id === model.progress.band, icon(h, Check, 13))),
          h.span([h.Class("list-main")], [h.span([h.Class("reader-name")], [b.title]), h.span([h.Class("list-sub")], [`${b.min}–${b.max} words`])]),
        ]),
      ]))),
  ]);
