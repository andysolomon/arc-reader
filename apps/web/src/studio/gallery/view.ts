/**
 * VIEW: the voice gallery, a pure function of the Model. Markup and classes are the React tool's
 * (components/studio/VoiceGallery.tsx and GalleryPreview.tsx before the move).
 */
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineView } from "foldkit/submodel";
import { CheckCircle2, Plus, Search, SlidersHorizontal, Sparkles, Star, type IconNode } from "lucide";
import { voiceServiceTextColor } from "@readaloud/tokens";
import { voiceAvatarIdentity, type PortraitVoice } from "@readaloud/ui/portraits";
import { hueFor } from "../../data/voices";
import { GALLERY_FACETS } from "../../lib/filters";
import { galleryFavoriteKey } from "../../state/gallery";
import { activeFilters, filterSelect, VOICE_GRID } from "../../view/filters";
import { button, cn, icon } from "../../view/kit";
import { voiceAvatar } from "../../view/voicePortrait";
import { voiceServiceName, voiceTile } from "../../view/voices";
import { PANEL, errorNotice } from "../parts";
import { Message, PAGE_SIZE, type Archetype, type Model } from "./model";
import { count, currentPage, favoriteVoices, filterCount, hiddenCount, visibleItems } from "./update";

type H = HtmlBuilder<Message>;

/** An icon toggle that is on: tinted in the accent. */
const ICON_ON = "!bg-[color-mix(in_oklch,var(--accent)_14%,transparent)] !text-accent";

/** A recipe keeps one portrait here, in the preview and once saved to Voices: all are keyed by its id. */
const portraitOf = (voice: Archetype): PortraitVoice => ({
  id: voice.id, archetype: voice.id, name: voice.name, description: voice.instruct,
  gender: voice.facets?.gender ?? voice.attrs?.Gender, age: voice.facets?.age ?? voice.attrs?.Age, hue: hueFor(voice.id), engine: "omnivoice",
});

const toggle = (model: Model, h: H, { label, glyph, on, onClick, attrs = [], filled }: { label: string; glyph: IconNode; on: boolean | undefined; onClick: Message; attrs?: Parameters<H["button"]>[0]; filled?: boolean }): Html => {
  const size = model.touch ? 44 : 36;
  return h.button([
    h.Type("button"), h.AriaLabel(label), h.Title(label), ...(on === undefined ? [] : [h.AriaPressed(String(on))]),
    h.Class(cn("relative grid place-items-center border-0 transition-colors duration-fast rounded-control", on ? "bg-bg3 text-fg" : "bg-transparent text-fg2 hover:bg-bg3 hover:text-fg", "disabled:opacity-50 disabled:pointer-events-none", on && ICON_ON)),
    h.Style({ width: `${size}px`, height: `${size}px` }), h.OnClick(onClick), ...attrs,
  ], [icon(h, glyph, model.touch ? 20 : 18, { strokeWidth: 1.5, fill: filled ? "currentColor" : "none" })]);
};

const header = (model: Model, h: H): Html => {
  const n = count(model);
  const hidden = hiddenCount(model);
  return h.div([h.Class("flex flex-col gap-1")], [
    h.div([h.Class("flex flex-wrap items-baseline gap-x-2.5 gap-y-1")], [
      h.h2([h.Class("m-0 font-serif text-xl")], ["Designed voices"]),
      h.p([h.Role("status"), h.Class("m-0 text-[13px] tabular-nums text-fg2")], [
        (model.loading ? "Loading gallery…" : `${n} ${model.favoritesOnly ? "favorite " : ""}${n === 1 ? "voice" : "voices"}`)
          + (hidden > 0 ? ` · ${hidden} on this page already in Voices` : "")
          + (model.status ? ` · ${model.status}` : ""),
      ]),
    ]),
    h.p([h.Class("m-0 text-[13px] text-fg2")], ["Tap a portrait to hear it. Voices you add move to ", h.a([h.Href("/voices"), h.Class("underline")], ["Voices"]), "."]),
  ]);
};

const search = (model: Model, h: H): Html => {
  const filtersOn = filterCount(model) > 0;
  return h.div([h.Class("-mr-2 flex items-center gap-1 sm:mr-0"), h.Role("search"), h.AriaLabel("Find a designed voice")], [
    h.label([h.Class(cn("flex h-9 items-center gap-2 rounded-control border border-line bg-bg2 px-3 text-fg2 focus-within:border-fg3", "min-w-0 flex-1 sm:max-w-[320px]", model.touch && "h-10"))], [
      h.span([h.Class("grid")], [icon(h, Search, 16, { strokeWidth: 1.5 })]),
      h.input([h.Class("min-w-0 flex-1 border-0 bg-transparent text-fg outline-none"), h.Type("search"), h.AriaLabel("Search designed voices"), h.Placeholder("Narrator, British, whisper…"), h.Value(model.query), h.OnInput((query) => Message.ChangedQuery({ query }))]),
    ]),
    h.div([h.Class("flex gap-0.5 sm:ml-auto"), h.Role("group"), h.AriaLabel("Gallery view")], [
      toggle(model, h, { label: `Favorites (${favoriteVoices(model).length})`, glyph: Star, on: model.favoritesOnly, filled: model.favoritesOnly, onClick: Message.ToggledFavoritesOnly() }),
      ...(model.favoritesOnly ? [] : [toggle(model, h, { label: "Featured only", glyph: Sparkles, on: model.featured, onClick: Message.ToggledFeatured() })]),
      h.button([
        h.Type("button"), h.AriaLabel("Filters"), h.Title("Filters"), h.AriaExpanded(model.filtersOpen), h.AriaControls("gallery-filters"), ...(filtersOn ? [h.DataAttribute("on", "true")] : []),
        h.Class(cn("relative grid place-items-center border-0 transition-colors duration-fast rounded-control bg-transparent text-fg2 hover:bg-bg3 hover:text-fg disabled:opacity-50 disabled:pointer-events-none", model.filtersOpen && "bg-bg3 text-fg", filtersOn && ICON_ON)),
        h.Style({ width: `${model.touch ? 44 : 36}px`, height: `${model.touch ? 44 : 36}px` }), h.OnClick(Message.ToggledFiltersOpen()),
      ], [icon(h, SlidersHorizontal, model.touch ? 20 : 18, { strokeWidth: 1.5 })]),
    ]),
  ]);
};

/** The preview being made or played, as GalleryPreview drew it. */
const previewPanel = (model: Model, h: H): ReadonlyArray<Html> => {
  const active = model.stores.active;
  const job = active ? model.stores.jobs[active.id] : undefined;
  if (!active || !job) return [];
  const waiting = !job.done;
  const elapsed = Math.max(0, Math.floor((model.now - job.startedAt) / 1000));
  const previewed = [...model.items, ...favoriteVoices(model)].find((voice) => voice.id === active.id);
  return [h.keyed("div")(`preview-${active.id}`, [h.Class(`${PANEL} flex flex-col gap-3`)], [
    h.div([h.Class("flex items-center gap-3")], [
      ...(previewed ? [voiceAvatar(h, portraitOf(previewed), { size: 44, image: model.stores.images[voiceAvatarIdentity(portraitOf(previewed))] ?? null })] : []),
      h.p([h.Class("m-0 text-sm")], ["Preview · ", voiceServiceName(h, "VoiceStudio", active.name)]),
    ]),
    ...(!job.error ? [h.p([h.Role("status"), h.Class("text-sm text-fg2")], [`${job.status}${waiting && elapsed > 0 ? ` · ${elapsed}s elapsed` : ""}`])] : []),
    // Autoplay once, so returning to Studio after it finished doesn't replay it.
    ...(job.url ? [h.keyed("audio")(job.url, [
      h.Controls(true), ...(!job.played ? [h.Autoplay(true)] : []), h.Class("w-full"), h.Src(job.url), h.AriaLabel(`Preview ${active.name}`),
      h.OnPlay(Message.PlayedPreview({ id: active.id })), h.OnError(Message.FailedPlayPreview({ id: active.id })),
    ], [])] : []),
    ...errorNotice(h, job.error),
    h.div([h.Class("flex gap-3")], [
      ...(job.error ? [button(h, { onClick: Message.ClickedRetryPreview({ id: active.id }) }, ["Retry preview"])] : []),
      button(h, { onClick: Message.ClickedClosePreview() }, ["Close preview"]),
    ]),
  ])];
};

const tile = (model: Model, h: H, voice: Archetype): Html => {
  const favorite = !!model.stores.favorites[galleryFavoriteKey(voice.id)];
  const source = model.sources[voice.id];
  // Session completion wins over a status check that started before it finished.
  const ready = model.stores.ready.includes(voice.id) || source === "cached" || source === "gallery";
  const job = model.stores.jobs[voice.id];
  const generating = !ready && !!job && !job.done;
  const portrait = portraitOf(voice);
  return h.keyed("div")(voice.id, [h.Class("contents")], [voiceTile(h, {
    voice: portrait, image: model.stores.images[voiceAvatarIdentity(portrait)] ?? null, source: "VoiceStudio", article: true,
    selected: model.stores.active?.id === voice.id, attrs: [h.AriaLabel(voice.name)],
    preview: { label: ready ? "Play preview" : "Preview", state: generating ? "generating" : undefined, onClick: Message.ClickedPreview({ id: voice.id, name: voice.name }) },
    corner: [h.button([
      h.Type("button"), h.AriaLabel(`${favorite ? "Unfavorite" : "Favorite"} ${voice.name}`), h.AriaPressed(String(favorite)), h.Title(favorite ? "Remove from favorites" : "Add to favorites"),
      h.Class(cn("grid size-9 place-items-center rounded-control border-0 bg-transparent hover:bg-bg3", favorite ? "text-accent" : "text-fg2 hover:text-fg")),
      h.OnClick(Message.ClickedFavorite({ voice })),
    ], [icon(h, Star, 18, { strokeWidth: 1.5, fill: favorite ? "currentColor" : "none" })])],
  }, [
    h.span([h.Class("inline-flex items-center gap-1 text-xs text-fg2"), ...(ready ? [h.Style({ color: voiceServiceTextColor("VoiceStudio") })] : [])], [
      ...(ready ? [icon(h, CheckCircle2, 14)] : []),
      ready ? "Preview ready" : generating ? "Generating preview…" : source === "rendering" ? "Not generated" : source === "no_model" ? "Model required" : source ? "Preview status unavailable" : "Checking preview…",
    ]),
    h.div([h.Class("flex max-w-full flex-col gap-0.5 text-[12px] text-fg2")], [
      h.p([h.Class("m-0 font-mono text-[11px] uppercase")], [`${voice.use_case} · ${voice.language}`]),
      h.p([h.Class("m-0 [overflow-wrap:anywhere]")], [voice.instruct]),
    ]),
    h.button([
      h.Type("button"), h.Disabled(model.adding), h.OnClick(Message.ClickedAdd({ id: voice.id })),
      h.Class("mt-auto inline-flex h-[34px] w-full select-none items-center justify-center gap-1.5 rounded-pill border border-line bg-bg2 text-[13px] font-semibold text-fg hover:bg-bg3 disabled:pointer-events-none disabled:opacity-50"),
    ], [icon(h, Plus, 14), "Add to Voices"]),
  ])]);
};

/** The whole tool, as Studio's frame embeds it with `h.submodel`. */
export const view = defineView<Model, Message>((model, h): Html => {
  const n = count(model);
  const page = currentPage(model);
  const visible = visibleItems(model);
  const filters = filterCount(model);
  const shownError = model.loadError || model.error;
  return h.div([h.Class("flex flex-col gap-4")], [
    header(model, h),
    search(model, h),
    ...(model.filtersOpen ? [h.fieldset([h.Id("gallery-filters"), h.Class("m-0 grid grid-cols-2 gap-3 rounded-panel border border-line bg-bg2 p-3 sm:grid-cols-4")], [
      h.legend([h.Class("sr-only")], ["Filter designed voices"]),
      ...GALLERY_FACETS.map((facet) => filterSelect(h, { label: facet.label, any: facet.any, value: model.filters[facet.key], options: facet.options, onChange: (value) => Message.ChangedFilter({ key: facet.key, value }) })),
    ])] : []),
    ...activeFilters(h, [
      ...(model.favoritesOnly ? [{ name: "Favorites", label: h.span([h.Class("inline-flex items-center gap-1.5")], [icon(h, Star, 12, { strokeWidth: 1.5, fill: "currentColor", className: "text-accent" }), "Favorites"]), clear: Message.ToggledFavoritesOnly() }] : []),
      ...GALLERY_FACETS.filter((facet) => model.filters[facet.key]).map((facet) => ({
        name: `${facet.label}: ${facet.options.find(([v]) => v === model.filters[facet.key])?.[1] ?? model.filters[facet.key]}`,
        clear: Message.ChangedFilter({ key: facet.key, value: "" }),
      })),
    ], { count: filters, onClear: Message.ClearedFilters() }),
    ...previewPanel(model, h),
    ...errorNotice(h, shownError),
    ...(visible.length ? [h.div([h.Class(`${VOICE_GRID} rounded-panel border border-line bg-bg2 p-2 sm:p-4`)], visible.map((voice) => tile(model, h, voice)))] : []),
    ...(!model.loading && !model.loadError && n > 0 && visible.length === 0 ? [h.p([h.Class("text-fg2")], ["Every voice on this page is already in Voices."])] : []),
    ...(!model.loading && n === 0 && !model.loadError
      ? [h.p([h.Class("text-fg2")], [model.favoritesOnly && !favoriteVoices(model).length ? "No favorites yet. Star a voice to keep it here." : filters ? "No voices match these filters." : "No voices match that search."])]
      : []),
    h.div([h.Class("flex items-center justify-center gap-3")], [
      button(h, { pill: true, disabled: page === 0 || model.loading, onClick: Message.ClickedPrevious() }, ["Previous"]),
      h.span([h.Class("text-sm text-fg2")], [`Page ${page + 1}${n > PAGE_SIZE ? ` of ${Math.ceil(n / PAGE_SIZE)}` : ""}`]),
      button(h, { pill: true, disabled: (page + 1) * PAGE_SIZE >= n || model.loading, onClick: Message.ClickedNext() }, ["Next"]),
    ]),
  ]);
});
