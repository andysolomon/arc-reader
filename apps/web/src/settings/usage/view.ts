/**
 * VIEW: Settings → API usage & spending, a pure function of the Model. Markup and classes are the
 * React section's (components/ApiUsage.tsx before the move).
 */
import { Option } from "effect";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { ExternalLink } from "lucide";
import { FISH_MODEL, OPENAI_MODEL, PHONON_MODEL } from "../../engine/providers";
import { formatUsd, summarizeUsage } from "../../lib/usage";
import { icon } from "../../view/kit";
import { Message, type Configured, type Model, type Row, type UsageProvider } from "./model";
import { shownMonth } from "./update";

type H = HtmlBuilder<Message>;

const PROVIDERS: ReadonlyArray<{ id: UsageProvider; name: string; model?: string; href?: string; link?: string }> = [
  { id: "openai", name: "OpenAI", model: OPENAI_MODEL, href: "https://platform.openai.com/usage", link: "OpenAI usage dashboard" },
  { id: "fish", name: "Fish Audio", model: FISH_MODEL, href: "https://fish.audio/", link: "Fish Audio account" },
  { id: "voicestudio", name: "VoiceStudio" },
  { id: "phonon", name: "Phonon", model: PHONON_MODEL },
  { id: "unknown", name: "Earlier usage" },
];
const configuredFor = (configured: Configured, id: UsageProvider) => (id === "unknown" ? false : configured[id]);
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const count = (n: number) => n.toLocaleString();
const summarize = (rows: ReadonlyArray<Row>) => summarizeUsage([...rows]);

const metric = (h: H, label: string, value: string, hint: string): Html =>
  h.div([h.Class("min-w-0 rounded-card border border-line bg-bg2 p-4")], [
    h.div([h.Class("text-[12px] text-fg2")], [label]),
    h.div([h.Class("mt-1 break-words font-mono text-[24px] tracking-tight tabular-nums")], [value]),
    h.div([h.Class("mt-1 text-[12px] text-fg2")], [hint]),
  ]);

const dailySpend = (h: H, month: string, rows: ReadonlyArray<Row>): Html => {
  const [year, m] = month.split("-").map(Number);
  const days = new Date(year, m, 0).getDate();
  const dayOf = (i: number) => `${month}-${String(i + 1).padStart(2, "0")}`;
  const values = Array.from({ length: days }, (_, i) => rows.filter((r) => r.day === dayOf(i)).reduce((sum, r) => sum + (r.costUsd ?? 0), 0));
  const max = Math.max(...values, 0.000001);
  return h.div([h.Class("rounded-card border border-line bg-bg2 p-4")], [
    h.div([h.Class("flex flex-wrap justify-between gap-2 text-[12px] text-fg2")], [h.span([], ["Daily estimated spend"]), h.span([], [`Peak ${formatUsd(Math.max(...values))} · USD`])]),
    h.svg([
      h.Xmlns("http://www.w3.org/2000/svg"), h.ViewBox(`0 0 ${days * 12} 72`), h.Class("mt-3 h-[72px] w-full"), h.PreserveAspectRatio("none"), h.Role("img"),
      h.AriaLabel(`Daily estimated spend for ${monthLabel(month)}. ${values.map((v, i) => `${i + 1}: ${formatUsd(v)}`).join("; ")}`),
    ], values.map((value, i) => {
      const height = Math.max(2, (value / max) * 66);
      return h.keyed("rect")(String(i), [h.X(String(i * 12 + 1)), h.Y(String(70 - height)), h.Width("9"), h.Height(String(height)), h.Rx("2"), h.Fill(value > 0 ? "var(--accent)" : "var(--line)")], [
        h.title([], [`${dayOf(i)}: ${formatUsd(value)}`]),
      ]);
    })),
    h.div([h.Class("mt-1 flex justify-between text-[11px] text-fg2")], [h.span([], ["1"]), h.span([], [String(days)])]),
  ]);
};

const provider = (h: H, p: (typeof PROVIDERS)[number], index: number, rows: ReadonlyArray<Row>, configured: Configured): Html => {
  const records = rows.filter((r) => r.provider === p.id);
  const summary = summarize(records);
  const models = [...new Set(records.map((r) => r.model))];
  const isConfigured = configuredFor(configured, p.id);
  return h.keyed("div")(p.id, [h.DataAttribute("provider-usage", p.id), h.Class(`p-4 ${index ? "border-t border-line" : ""}`)], [
    h.div([h.Class("flex flex-wrap items-start justify-between gap-3")], [
      h.div([h.Class("min-w-0")], [
        h.div([h.Class("flex flex-wrap items-center gap-2")], [
          h.span([h.Class("font-medium")], [p.name]),
          h.span([h.Class("rounded-full border border-line px-2 py-0.5 text-[11px] text-fg2")], [isConfigured ? "Configured" : records.length ? "Historical usage" : "Not configured"]),
        ]),
        h.div([h.Class("mt-1 break-all text-[12px] text-fg2")], [models.length ? models.join(" · ") : p.model ?? "Speech server"]),
      ]),
      h.div([h.Class("text-right")], [
        h.div([h.Class("font-mono text-[16px] tabular-nums")], [records.length ? (summary.priced ? `≈ ${formatUsd(summary.costUsd)}` : "Not available") : "$0.00"]),
        h.div([h.Class("text-[11px] text-fg2")], [records.length ? (summary.unpriced ? "Some costs unavailable" : "Estimated spend") : "No recorded usage"]),
      ]),
    ]),
    ...(records.length ? [
      h.div([h.Class("mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-fg2")], [
        h.span([], [`${count(summary.requests)} requests`]),
        h.span([], [`${count(summary.characters)} characters`]),
        ...(p.id === "fish" ? [h.span([], [`${count(records.reduce((n, r) => n + r.bytes, 0))} UTF-8 bytes${summary.legacy ? " since tracking began" : ""}`])] : []),
        ...(summary.tokenRequests > 0 ? [h.span([], [`${count(summary.inputTokens)} input / ${count(summary.outputTokens)} output tokens`])] : []),
      ]),
      h.ul([h.Class("mb-0 mt-2 list-none p-0 text-[12px] text-fg2")], [...new Set(records.map((r) => `${r.model}: ${r.pricing}`))].map((line) =>
        h.keyed("li")(line, [h.Class("break-words")], [line]))),
    ] : []),
    ...(p.href ? [h.a([h.Href(p.href), h.Target("_blank"), h.Rel("noreferrer"), h.Class("mt-3 inline-flex items-center gap-1 text-[12px] text-accent hover:underline")], [
      p.link ?? "", icon(h, ExternalLink, 12),
    ])] : []),
  ]);
};

const external = (h: H, href: string, text: string): Html => h.a([h.Class("text-accent hover:underline"), h.Href(href), h.Target("_blank"), h.Rel("noreferrer")], [text]);

/** The section, as the Settings page embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const ledger = Option.getOrUndefined(model.ledger);
  if (!ledger) return h.div([h.Role("region"), h.AriaLabel("API usage and spending"), h.Class("flex flex-col gap-3.5")], []);
  const { currentMonth, configured } = ledger;
  const month = shownMonth(model, currentMonth);
  const months = Array.from(new Set([currentMonth, month, ...ledger.rows.map((r) => r.day.slice(0, 7))])).sort().reverse();
  const rows = ledger.rows.filter((r) => r.day.startsWith(month));
  const total = summarize(rows);
  const spend = !rows.length || total.priced ? formatUsd(total.costUsd) : "Unavailable";
  return h.div([h.Class("flex flex-col gap-3.5"), h.Role("region"), h.AriaLabel("API usage and spending")], [
    h.div([h.Class("flex flex-wrap items-center justify-between gap-3")], [
      h.p([h.Class("m-0 text-[13px] text-fg2")], ["Speech generated in this browser, grouped by provider."]),
      h.select([h.AriaLabel("Usage month"), h.Value(month), h.OnChange((value) => Message.ChoseMonth({ month: value })), h.Class("max-w-full rounded-lg border border-line bg-bg2 px-3 py-2 text-[13px] text-fg")],
        months.map((value) => h.keyed("option")(value, [h.Value(value), h.Selected(value === month)], [`${monthLabel(value)}${value === currentMonth ? " · This month" : ""}`]))),
    ]),
    ...(ledger.storageError ? [h.p([h.Role("status"), h.Class("m-0 rounded-lg border border-line p-3 text-[13px] text-fg2")], ["Usage could not be fully saved or read. Totals may be incomplete; audio playback is unaffected."])] : []),
    h.div([h.Class("grid grid-cols-1 gap-2.5 sm:grid-cols-3")], [
      metric(h, total.unpriced ? "Estimated spend · partial" : "Estimated spend", spend, "USD · list prices, before credits and tax"),
      metric(h, "Reported tokens", total.tokenRequests ? count(total.inputTokens + total.outputTokens) : "—", total.tokenRequests ? `${count(total.inputTokens)} input · ${count(total.outputTokens)} audio output` : "Available when returned by the provider"),
      metric(h, "Speech requests", count(total.requests), `${count(total.characters)} characters${total.legacy ? " · includes earlier counts" : " generated"}`),
    ]),
    ...(!rows.length ? [h.p([h.Class("m-0 rounded-card border border-dashed border-line p-4 text-[13px] text-fg2")], ["No speech usage recorded for this month. Generate speech with an API voice to start tracking. Cached playback and browser voices add no API usage."])] : []),
    ...(total.priced && total.costUsd > 0 ? [dailySpend(h, month, rows)] : []),
    h.div([h.Class("overflow-hidden rounded-panel border border-line bg-bg2")],
      PROVIDERS.filter((p) => p.id !== "unknown" || rows.some((r) => r.provider === "unknown")).map((p, index) => provider(h, p, index, rows, configured))),
    h.details([h.Class("text-[13px] text-fg2")], [
      h.summary([h.Class("cursor-pointer text-fg")], ["How usage is counted"]),
      h.div([h.Class("mt-2 flex flex-col gap-2")], [
        h.p([h.Class("m-0")], ["Completed speech requests include prefetched sentences, even if you do not listen to them. Replaying cached audio and using the browser voice add no API charges. Failed or interrupted responses may still be billed by the provider and are not included here."]),
        h.p([h.Class("m-0")], ["OpenAI token totals use reported input and audio output tokens. Fish Audio bills by UTF-8 bytes; TTS-1 models bill by characters. Missing tokens and unknown prices stay unavailable. Earlier character counts are preserved, but their costs cannot be reconstructed."]),
        h.p([h.Class("m-0")], ["History stays in this browser and is removed if you clear site data. It combines keys used with each provider. Other devices, other apps, and Studio operations such as dubbing or transcription are not included. VoiceStudio and Phonon server and hosting costs are not reported."]),
        h.p([h.Class("m-0")], ["Estimates use list prices checked November 5, 2026, and retain the rate used at generation time. Account dashboards show your actual charges, credits, and discounts."]),
        h.div([h.Class("flex flex-wrap gap-x-4 gap-y-1")], [
          external(h, "https://developers.openai.com/api/docs/models/gpt-4o-mini-tts", "OpenAI pricing"),
          external(h, "https://docs.fish.audio/developer-guide/models-pricing/pricing-and-rate-limits", "Fish Audio pricing"),
        ]),
      ]),
    ]),
  ]);
});
