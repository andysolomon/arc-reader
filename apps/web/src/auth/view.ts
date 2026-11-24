/**
 * VIEW: the sign-in screen, a pure function of the Model. Markup and classes are the React
 * screen's (routes/Auth.tsx before the move), so it looks the same.
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { button } from "../view/kit";
import { Message, type Model } from "./model";

type H = HtmlBuilder<Message>;

const INPUT = "h-10 rounded-control border border-line bg-bg2 px-3.5 text-fg transition-colors focus:border-fg3 focus-visible:outline-offset-0";

const request = (model: Model, h: H): ReadonlyArray<Html> => [
  h.form([h.Class("flex flex-col gap-2.5"), h.OnSubmit(Message.SubmittedEmail())], [
    h.input([
      h.Type("email"), h.Required(true), h.Placeholder("you@example.com"), h.AriaLabel("Email"), h.Value(model.email),
      h.OnInput((email) => Message.ChangedEmail({ email })), h.Class(`${INPUT} h-[46px] text-[15px]`), h.Autocomplete("email"),
    ]),
    button(h, { type: "submit", variant: "primary", size: "lg", loading: model.phase._tag === "Sending", className: "font-semibold" }, ["Send magic link"]),
  ]),
  h.div([h.Class("flex items-center gap-3 text-[12px] text-fg2"), h.AriaHidden(true)], [
    h.span([h.Class("h-px flex-1 bg-line")], []),
    "or",
    h.span([h.Class("h-px flex-1 bg-line")], []),
  ]),
  button(h, {
    size: "lg",
    onClick: Message.ClickedGoogle(),
    leading: h.span([h.Class("grid size-5 place-items-center rounded-full border-[1.5px] border-fg text-[12px] font-bold text-fg"), h.AriaHidden(true)], ["G"]),
  }, ["Continue with Google"]),
];

/** Keyed, so it is built fresh and rises in when the link has gone. */
const sent = (model: Model, h: H): Html =>
  h.keyed("div")("sent", [h.Class("flex flex-col gap-1.5 rounded-panel border border-line bg-bg2 p-[18px] animate-rise"), h.Role("status")], [
    h.div([h.Class("text-[15px] font-semibold")], ["Check your inbox"]),
    h.div([h.Class("text-fg2")], [`We sent a sign-in link to ${model.email}. It expires in 15 minutes.`]),
    ...(model.builtInProxy ? [] : [
      h.button([h.Type("button"), h.OnClick(Message.ClickedOpenLocally()), h.Class("mt-2 self-start border-0 bg-transparent p-0 text-accent hover:text-fg")], ["Open the app (no API configured)"]),
    ]),
  ]);

/** The whole screen, as the shell embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html =>
  h.section([h.DataAttribute("screen", "auth"), h.Class("grid flex-1 place-items-center overflow-y-auto p-6 animate-fadein")], [
    h.div([h.Class("flex w-full max-w-[380px] flex-col gap-7")], [
      h.div([h.Class("flex flex-col gap-2")], [
        h.h1([h.Class("m-0 font-serif text-[28px] font-medium tracking-[-.01em]")], ["ReadAloud"]),
        h.div([h.Class("text-[15px] text-fg2")], ["Sign in. No passwords, no onboarding."]),
      ]),
      ...(model.phase._tag === "Sent" ? [sent(model, h)] : request(model, h)),
      button(h, { variant: "link", onClick: Message.ClickedContinueWithout(), className: "hit-44 self-center text-[13px]" }, ["Continue without an account"]),
    ]),
  ]));
