/**
 * VIEW: the Settings page, a pure function of the Model. Markup and classes are the React page's
 * (routes/Settings.tsx, components/LlmKeyField.tsx and packages/ui's controls before the move).
 * Storage and API usage are still React: the page lends them a slot each.
 */
import { Effect, Option, Schema } from "effect";
import { Mount } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { Check, ChevronRight, Copy } from "lucide";
import { THEMES, voiceSourceForEngine } from "@readaloud/tokens";
import { SHORTCUTS } from "../data/shortcuts";
import { DEFAULT_ENGINE, OPENAI_STANDARD_MODEL, OPENAI_STEADY_MODEL } from "../engine/providers";
import { LOCAL_ENGINE } from "../engine/types";
import { CATEGORIES } from "../lib/category";
import { DOC_LINKS, DOCS_SECTION, docUrl } from "../lib/docs";
import { SUMMARY_MODELS } from "../lib/summary";
import { lend } from "../shell/islands";
import { button, cn, icon } from "../view/kit";
import { voiceAvatar } from "../view/voicePortrait";
import { voiceSourceBadge } from "../view/voices";
import { PROVIDER_NAMES } from "./commands";
import { Message, type Model, type Provider, type SettingKey, type Stores } from "./model";

type H = HtmlBuilder<Message>;

/** Lend a slot to React for as long as the page shows it. */
export const SettingsSlot = Mount.define("SettingsSlot", {
  args: { slot: Schema.Literals(["settings-storage", "settings-usage"]) },
  messages: [Message.MountedSlot],
  execute: ({ element, slot }) =>
    Effect.gen(function* () {
      yield* Effect.acquireRelease(Effect.sync(() => lend(slot, element as HTMLElement)), (giveBack) => Effect.sync(giveBack));
      return Message.MountedSlot();
    }),
});

const set = (key: SettingKey, value: string | number | boolean) => Message.ChangedSetting({ key, value });

// packages/ui's controls ---------------------------------------------------------------------------

const sectionLabel = (h: H, text: string): Html => h.div([h.Class("text-[12px] uppercase tracking-[.08em] text-fg2")], [text]);

const section = (h: H, title: string, children: ReadonlyArray<Html>, id?: string): Html =>
  h.keyed("div")(title, [...(id ? [h.Id(id)] : []), h.Class("flex flex-col gap-3.5")], [sectionLabel(h, title), ...children]);

const row = (h: H, { label, hint, last }: { label: string; hint?: string; last?: boolean }, control: Html): Html =>
  h.keyed("div")(label, [h.Class(`flex items-center justify-between gap-4 px-4 py-3.5 ${last ? "" : "border-b border-line"}`)], [
    h.div([], [h.div([], [label]), ...(hint ? [h.div([h.Class("text-[13px] text-fg2")], [hint])] : [])]),
    control,
  ]);

const panel = (h: H, rows: ReadonlyArray<Html>): Html => h.div([h.Class("flex flex-col rounded-panel border border-line bg-bg2")], rows);

function segmented<T extends string | number>(h: H, { value, options, onChange, label, className }: { value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => Message; label: string; className?: string }): Html {
  return h.div([h.Role("radiogroup"), h.AriaLabel(label), h.Class(cn("flex gap-1", className))], options.map((o) => {
    const on = o.value === value;
    return h.keyed("button")(String(o.value), [
      h.Type("button"), h.Role("radio"), h.AriaChecked(on), h.OnClick(onChange(o.value)),
      h.Class(cn("hit-44 h-[30px] min-w-[44px] rounded-[6px] border px-2 text-[12px] tabular-nums transition-colors duration-fast", on ? "border-fg bg-fg text-bg" : "border-line bg-transparent text-fg2 hover:bg-bg3")),
    ], [o.label]);
  }));
}

const toggle = (h: H, { checked, onChange, label, disabled }: { checked: boolean; onChange: Message; label: string; disabled?: boolean }): Html =>
  h.button([
    h.Type("button"), h.Role("switch"), h.AriaChecked(checked), h.AriaLabel(label), h.Disabled(!!disabled), h.OnClick(onChange),
    h.Class(cn("hit-44 flex h-[26px] w-11 shrink-0 items-center rounded-pill border-0 p-[3px] transition-colors duration-base disabled:opacity-50", checked ? "bg-accent" : "bg-bg3")),
  ], [h.span([h.Class(cn("block size-5 rounded-full transition-transform duration-base ease-out", checked ? "translate-x-[18px] bg-accent-fg" : "bg-fg2"))], [])]);

const chip = (h: H, { selected, leading, trailing, disabled, onClick, className }: { selected?: boolean; leading?: Html; trailing?: Html; disabled?: boolean; onClick: Message; className?: string }, children: ReadonlyArray<Html | string>): Html =>
  h.button([
    h.Type("button"), ...(selected === undefined ? [] : [h.AriaPressed(String(selected))]), h.Disabled(!!disabled), h.OnClick(onClick),
    h.Class(cn("inline-flex items-center justify-center gap-2 rounded-pill border text-[13px] whitespace-nowrap transition-colors duration-fast tabular-nums h-[30px] px-3", leading && "pl-1.5", selected ? "border-fg bg-fg text-bg" : "border-line bg-bg2 text-fg hover:bg-bg3", "disabled:opacity-50 disabled:pointer-events-none", className)),
  ], [...(leading ? [leading] : []), ...children, ...(trailing ? [trailing] : [])]);

const INPUT = "h-10 rounded-control border border-line bg-bg2 px-3.5 text-fg transition-colors focus:border-fg3 focus-visible:outline-offset-0";

// Sections ------------------------------------------------------------------------------------

const appearance = (stores: Stores, h: H): Html => section(h, "Appearance", [
  h.div([h.Class("grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2.5")], THEMES.map((theme) => {
    const selected = stores.values.theme === theme.id;
    return h.keyed("button")(theme.id, [
      h.Type("button"), h.OnClick(set("theme", theme.id)), h.AriaPressed(String(selected)),
      h.Class(cn("flex flex-col items-start gap-2.5 rounded-panel border bg-bg2 p-3 text-left text-fg transition-colors duration-fast", selected ? "border-accent" : "border-line hover:border-fg3")),
    ], [
      h.span([h.Class("flex gap-1"), h.AriaHidden(true)], theme.swatches.map((color, i) => h.keyed("span")(String(i), [h.Class("size-3.5 rounded-[4px] border border-[rgba(128,128,128,.3)]"), h.Style({ background: color })], []))),
      h.span([h.Class("text-[13px]")], [theme.name]),
    ]);
  })),
  h.div([h.Class("text-[13px] text-fg2")], ["Themes are exposed as CSS variables and switched with a ", h.code([h.Class("rounded-[4px] bg-bg3 px-[5px] py-px font-mono text-fg")], ["data-theme"]), " attribute. The Linux client follows Omarchy's current theme automatically."]),
  panel(h, [
    row(h, { label: "Player" }, segmented(h, { value: stores.values.playerStyle, onChange: (v) => set("playerStyle", v), label: "Player style", options: [{ value: "capsule", label: "Capsule" }, { value: "bar", label: "Bar" }] })),
    row(h, { label: "Highlight" }, segmented(h, { value: stores.values.highlightStyle, onChange: (v) => set("highlightStyle", v), label: "Highlight style", options: [{ value: "block", label: "Block" }, { value: "dim", label: "Dim" }, { value: "underline", label: "Underline" }] })),
    row(h, { label: "Compose layout", last: true }, segmented(h, { value: stores.values.composeLayout, onChange: (v) => set("composeLayout", v), label: "Compose layout", options: [{ value: "centered", label: "Centered" }, { value: "editorial", label: "Editorial" }] })),
  ]),
]);

const playback = (stores: Stores, h: H): Html => {
  const { values, voice, abilities } = stores;
  return section(h, "Playback", [panel(h, [
    row(h, { label: "Default voice" }, chip(h, {
      leading: voiceAvatar(h, { ...voice, tags: voice.tags ? [...voice.tags] : undefined }, { size: 22, image: stores.voiceImage }),
      trailing: icon(h, ChevronRight, 16, { strokeWidth: 1.5 }), onClick: Message.ClickedDefaultVoice(), className: "bg-bg",
    }, [voice.name, voiceSourceBadge(h, voiceSourceForEngine(voice.engine ?? ""))])),
    row(h, { label: "Default speed" }, segmented(h, { value: values.defaultSpeed, onChange: (v) => set("defaultSpeed", v), label: "Default speed", options: [0.75, 1, 1.25, 1.5, 2].map((v) => ({ value: v, label: `${v}×` })) })),
    row(h, { label: "Auto-play on share", hint: "When text arrives from the share sheet, open the Reader already playing." }, toggle(h, { checked: values.autoplayShare, onChange: set("autoplayShare", !values.autoplayShare), label: "Auto-play on share" })),
    row(h, { label: "Covers", hint: "Every article gets a cover, and each section under a heading gets its own, drawn in the background after you add it. Turn this off to read without them; covers for new articles are still drawn." }, toggle(h, { checked: values.showCovers, onChange: set("showCovers", !values.showCovers), label: "Covers" })),
    row(h, { label: "Show links as they are read", hint: "When a linked word or phrase has been read, its link appears for a few seconds. Every link is also listed under Links in the Reader." }, toggle(h, { checked: values.linkToasts, onChange: set("linkToasts", !values.linkToasts), label: "Show links as they are read" })),
    ...(abilities.openai ? [row(h, { label: "OpenAI model", hint: "Steady follows a narration prompt for an even delivery and powers accent voices. Standard costs about a third less per passage but ignores the prompt; accent voices stay on Steady." }, segmented(h, {
      value: values.openaiModel === OPENAI_STANDARD_MODEL ? OPENAI_STANDARD_MODEL : OPENAI_STEADY_MODEL, onChange: (v) => set("openaiModel", v), label: "OpenAI model",
      options: [{ value: OPENAI_STEADY_MODEL, label: "Steady" }, { value: OPENAI_STANDARD_MODEL, label: "Standard" }],
    }))] : []),
    row(h, { label: "Word timings from the server", hint: "Asks the speech server to time each word after a passage is synthesized. One extra request per passage; off keeps the estimate.", last: true }, toggle(h, { checked: values.wordTimings, onChange: set("wordTimings", !values.wordTimings), label: "Word timings from the server", disabled: !abilities.speechApi })),
  ])]);
};

const KEY_DETAILS: Record<Provider, { envName: string; help: string }> = {
  llm: { envName: "LLM_API_KEY", help: "From the OpenCode console, or “key” under “opencode-go” in ~/.local/share/opencode/auth.json." },
  jev: { envName: "TYPESAFE_API_KEY", help: "From the TypeSafe console (console.typesafe.ai/keys)." },
  gemini: { envName: "GEMINI_API_KEY", help: "From Google AI Studio (aistudio.google.com/apikey)." },
};

/** Enter, replace or remove a provider key. The key goes to this ReadAloud server, never back to the browser. */
const keyField = (model: Model, stores: Stores, h: H, provider: Provider, last: boolean): Html => {
  const config = stores.keys[provider];
  const f = model.forms[provider];
  const name = PROVIDER_NAMES[provider];
  const { envName, help } = KEY_DETAILS[provider];
  const errorId = `${envName.toLowerCase()}-error`;
  const showForm = !config?.configured || f.editing;
  return h.keyed("div")(`key-${provider}`, [h.Class(cn("flex flex-col gap-3 px-4 py-3.5", !last && "border-b border-line"))], [
    h.div([h.Class("flex flex-wrap items-center justify-between gap-3")], [
      h.div([], [
        h.div([], [`${name} API key`]),
        h.div([h.Class("text-[13px] text-fg2")], [config?.configured && !f.editing
          ? `${config.source === "env" ? `Set on the server (${envName})` : "Saved on this server"} · ends in ${config.hint}`
          : `${help} It’s stored on this ReadAloud server, not in the browser.`]),
      ]),
      ...(!showForm ? [h.div([h.Class("flex gap-2")], [
        button(h, { onClick: Message.ClickedReplaceKey({ provider }), disabled: f.busy, className: "bg-bg", attrs: [h.AriaLabel(`Replace ${name} key`)] }, ["Replace"]),
        ...(config?.source === "saved" ? [button(h, { variant: "danger", onClick: Message.ClickedRemoveKey({ provider }), loading: f.busy, attrs: [h.AriaLabel(`Remove ${name} key`)] }, ["Remove"])] : []),
      ])] : []),
    ]),
    ...(showForm ? [h.form([h.Class("flex flex-wrap items-center gap-2"), h.OnSubmit(Message.SubmittedKey({ provider }))], [
      h.input([
        h.Type("password"), h.AriaLabel(`${name} API key`), h.Placeholder("Paste your API key"), h.Autocomplete("off"), h.Spellcheck(false), h.Value(f.draft),
        h.OnInput((draft) => Message.ChangedKeyDraft({ provider, draft })),
        ...(f.error ? [h.AriaInvalid(true), h.AriaDescribedBy(errorId)] : []),
        h.Class(`${INPUT} min-w-0 flex-1 bg-bg font-mono text-[13px]`),
      ]),
      button(h, { type: "submit", variant: "primary", size: "md", loading: f.busy, disabled: !f.draft.trim(), attrs: [h.AriaLabel(`Save ${name} key`)] }, ["Save"]),
      ...(f.editing ? [button(h, { size: "md", variant: "ghost", onClick: Message.ClickedCancelKey({ provider }), disabled: f.busy, attrs: [h.AriaLabel(`Cancel replacing ${name} key`)] }, ["Cancel"])] : []),
      ...(f.error ? [h.p([h.Id(errorId), h.Role("alert"), h.Class("m-0 w-full text-[13px] text-danger")], [f.error])] : []),
    ])] : []),
  ]);
};

const keys = (model: Model, stores: Stores, h: H): ReadonlyArray<Html> => [
  ...(stores.keys.llm !== null ? [section(h, "Summaries", [
    h.p([h.Class("mb-3 text-sm text-fg2")], ["This connection also explains code blocks and describes article images and diagrams when you open or prepare a reading. Image descriptions use a vision model (Muse Spark by default). Without it, the reader uses captions or alt text and skips code."]),
    panel(h, [
      keyField(model, stores, h, "llm", false),
      row(h, { label: "Summary model", hint: "Muse Spark is quick and uses little of your OpenCode Go allowance, but its provider may train on the text you send. GLM 5.3 takes about a minute and uses roughly 100× more allowance.", last: true },
        segmented(h, { value: stores.values.summaryModel, onChange: (v) => set("summaryModel", v), label: "Summary model", options: SUMMARY_MODELS.map((m) => ({ value: m.id as string, label: m.label })), className: "shrink-0 whitespace-nowrap" })),
    ]),
  ])] : []),
  ...(stores.keys.jev !== null ? [section(h, "Library", [
    h.p([h.Class("m-0 text-[13px] text-fg2")], [`Jev, TypeSafe’s classification model, files each new document onto one of ${Object.keys(CATEGORIES).length} shelves (plus any you name yourself) in well under a second. Change a category in the Reader’s Details panel. The title, link, summary and an excerpt of the text are sent to TypeSafe.`]),
    panel(h, [keyField(model, stores, h, "jev", true)]),
  ])] : []),
  ...(stores.keys.gemini !== null ? [section(h, "Practice", [
    h.p([h.Class("m-0 text-[13px] text-fg2")], ["Practice checks each word against a transcript made by your speech server. Phrasing, expression and pace come from Gemini Decision 1, Google’s model that listens to the recording itself, so the recording and the passage are sent to Google. On Google’s free tier, what you send may be used to improve its products; a paid key isn’t. Without a key, only the words are checked."]),
    panel(h, [keyField(model, stores, h, "gemini", true)]),
  ])] : []),
];

const speechServer = (model: Model, h: H): Html => section(h, "Speech server", [
  h.p([h.Class("m-0 text-[13px] text-fg2")], [
    "Leave this empty to read with the iPhone’s own voice. To use VoiceStudio, paste its address, for example ", h.span([h.Class("font-mono")], ["https://mac.tailnet.ts.net:3900"]),
    ". To use a ReadAloud server that already holds the key, paste its proxy, for example ", h.span([h.Class("font-mono")], ["https://host.ts.net:8449/api/vs"]),
    ". A key is sent only to an absolute address, and only from this device.",
  ]),
  h.div([h.Class("flex flex-col gap-2")], [
    h.input([
      h.Class(INPUT), h.Value(model.speechServerDraft), h.OnInput((value) => Message.ChangedSpeechServerDraft({ value })), h.OnBlur(Message.LeftSpeechServer()),
      h.Placeholder("https://mac.tailnet.ts.net:3900"), h.AriaLabel("Speech server address"), h.InputMode("url"), h.Autocapitalize("none"), h.Autocorrect("off"), h.Spellcheck(false),
    ]),
    h.input([
      h.Class(INPUT), h.Type("password"), h.Value(model.speechKeyDraft), h.OnInput((value) => Message.ChangedSpeechKeyDraft({ value })), h.OnBlur(Message.LeftSpeechKey()),
      h.Placeholder("VoiceStudio API key, if the server asks for one"), h.AriaLabel("Speech server API key"), h.Autocapitalize("none"), h.Autocorrect("off"), h.Spellcheck(false),
    ]),
  ]),
]);

const engine = (model: Model, stores: Stores, h: H): Html => {
  const browserOnly = stores.values.engine === LOCAL_ENGINE;
  // Only the active engine's choice matters for profile voices, so offer cloning engines alone.
  const cloners = stores.engines.filter((e) => e.cloning && e.available);
  const notInstalled = stores.engines.filter((e) => e.cloning && !e.available).length;
  return section(h, "Engine", [
    panel(h, [row(h, { label: "Browser voice only", hint: "Read everything with this device’s built-in voice, without any speech server.", last: true },
      toggle(h, { checked: browserOnly, onChange: set("engine", browserOnly ? DEFAULT_ENGINE : LOCAL_ENGINE), label: "Browser voice only" }))]),
    ...(stores.abilities.speechApi
      ? [
        h.div([h.Class("flex flex-col gap-1")], [
          h.div([], ["Saved-voice engine"]),
          h.div([h.Class("text-[13px] text-fg2")], [cloners.length
            ? `The VoiceStudio engine that speaks your cloned and designed voices${notInstalled > 0 ? `; ${notInstalled} more can be installed from VoiceStudio's Model Catalogue` : ""}. Preset voices always use their own engine.`
            : stores.engines.length
              ? "The speech server has no voice-cloning engine installed, so cloned and designed voices can’t play. Install one from VoiceStudio’s Model Catalogue."
              : "Engines appear here once the speech server responds."]),
        ]),
        ...(cloners.length ? [h.div([h.Class("flex flex-wrap gap-1.5"), h.Role("group"), h.AriaLabel("Saved-voice engine")], cloners.map((e) =>
          h.keyed("span")(e.id, [h.Class("contents")], [chip(h, { selected: stores.activeEngine === e.id, disabled: model.engineBusy, onClick: Message.ClickedEngine({ id: e.id }) }, [e.label])])))] : []),
      ]
      : [h.div([h.Class("text-[13px] text-fg2")], ["No local speech server configured. Cloud voices use their own engine; choose one from Voices."])]),
  ]);
};

/** A slot React fills, laid out as the section's child. */
const slot = (h: H, name: "settings-storage" | "settings-usage"): Html => h.keyed("div")(name, [h.Class("contents"), h.OnMount(SettingsSlot({ slot: name }))], []);

const apiKey = (model: Model, stores: Stores, h: H): Html => {
  const key = stores.values.apiKey;
  return section(h, "API key · Linux client", [
    h.div([h.Class("flex items-center gap-2.5 rounded-panel border border-line bg-bg2 py-2.5 pl-4 pr-2.5")], [
      h.code([h.Class("flex-1 truncate font-mono text-[13px] text-fg2"), h.AriaLabel("API key, masked")], [`${key.slice(0, 8)}${"•".repeat(20)}${key.slice(-4)}`]),
      button(h, { leading: icon(h, model.copied ? Check : Copy, 16, { strokeWidth: 1.5 }), onClick: Message.ClickedCopyKey(), className: "bg-bg", attrs: [h.AriaLive("polite")] }, [model.copied ? "Copied" : "Copy"]),
    ]),
    // The Linux client has no tab of its own; its setup page is reached from here.
    h.a([h.Href("/linux"), h.Class("flex items-center justify-between gap-4 rounded-panel border border-line bg-bg2 px-4 py-3.5 text-fg no-underline hover:bg-bg3")], [
      h.span([], ["Set up the Linux client"]),
      icon(h, ChevronRight, 16, { strokeWidth: 1.5, className: "text-fg2" }),
    ]),
  ]);
};

const shortcuts = (h: H): Html => section(h, "Keyboard shortcuts", [
  h.div([h.Class("grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-8 gap-y-1")], SHORTCUTS.map(([what, key]) =>
    h.keyed("div")(what, [h.Class("flex items-center justify-between border-b border-line py-2")], [
      h.span([h.Class("text-fg2")], [what]),
      h.kbd([h.Class("rounded-[6px] border border-line bg-bg3 px-[7px] py-[3px] font-mono text-[12px] tabular-nums")], [key]),
    ]))),
]);

const howItWorks = (h: H): Html => section(h, "How it works", [
  h.nav([h.AriaLabel("How it works"), h.Class("flex flex-col rounded-panel border border-line bg-bg2")], DOC_LINKS.map((d, i) =>
    h.keyed("a")(d.page, [
      h.Href(docUrl(d.page)),
      h.Class(`flex items-center justify-between gap-4 px-4 py-3.5 text-fg no-underline hover:bg-bg3 active:bg-bg3 ${i === 0 ? "rounded-t-panel" : ""} ${i < DOC_LINKS.length - 1 ? "border-b border-line" : "rounded-b-panel"}`),
    ], [
      h.div([h.Class("min-w-0")], [h.div([], [d.title]), h.div([h.Class("text-[13px] text-fg2")], [d.hint])]),
      icon(h, ChevronRight, 16, { strokeWidth: 1.5, className: "shrink-0 text-fg2" }),
    ]))),
], DOCS_SECTION);

/** The whole page, as the shell embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const stores = Option.getOrUndefined(model.stores);
  return h.section([h.DataAttribute("screen", "settings"), h.Class("min-h-0 flex-1 overflow-y-auto px-5 pt-3 sm:px-10 sm:pt-10 animate-fadein"), h.Style({ "padding-bottom": `${stores?.hasDoc ? 160 : 64}px` })], [
    h.div([h.Class("mx-auto flex max-w-[720px] flex-col gap-9")], [
      h.h1([h.Class("m-0 font-serif text-[26px] font-medium")], ["Settings"]),
      ...(!stores ? [] : [
        appearance(stores, h),
        playback(stores, h),
        ...keys(model, stores, h),
        ...(stores.abilities.bundled ? [speechServer(model, h)] : []),
        engine(model, stores, h),
        section(h, "Storage", [slot(h, "settings-storage")]),
        section(h, "API usage & spending", [slot(h, "settings-usage")]),
        apiKey(model, stores, h),
        shortcuts(h),
        // The server serves the docs (vite.docs.ts); the bundled iOS app has none.
        ...(!stores.abilities.bundled ? [howItWorks(h)] : []),
      ]),
    ]),
  ]);
});
