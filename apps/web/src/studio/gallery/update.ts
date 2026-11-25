/**
 * UPDATE and INIT for the voice gallery, and what it shows, derived from the Model. Pure: what it
 * wants done comes back as a Command.
 */
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { NO_GALLERY_FILTERS, activeFilterCount, matchesGallery } from "../../lib/filters";
import type { Archetype as StudioArchetype } from "../../lib/studio";
import { AddToVoices, LoadGallery, LoadVoices, PreviewAction, ToggleFavorite, galleryQuery } from "./commands";
import { Message, PAGE_SIZE, type Archetype, type Model, type Stores } from "./model";

type Return = Update.Return<Model, Message>;

const NO_STORES: Stores = { favorites: {}, inVoices: [], active: null, jobs: {}, ready: [], images: {} };

// What the gallery shows --------------------------------------------------------------------------

export const favoriteVoices = (model: Model): ReadonlyArray<Archetype> => Object.values(model.stores.favorites);

const matchingFavorites = (model: Model) => {
  const search = model.query.trim().toLowerCase();
  const inVoices = new Set(model.stores.inVoices);
  return favoriteVoices(model).filter((voice) =>
    !inVoices.has(voice.id) && matchesGallery(voice as StudioArchetype, model.filters) && [voice.name, voice.instruct, voice.language, voice.use_case].join(" ").toLowerCase().includes(search));
};

/** How many voices match: favourites counted here, the catalogue as VoiceStudio counted it. */
export const count = (model: Model) => (model.favoritesOnly ? matchingFavorites(model).length : model.total);

export const currentPage = (model: Model) => Math.min(model.page, Math.max(0, Math.ceil(count(model) / PAGE_SIZE) - 1));

/** The recipes on this page that aren't already in Voices. */
export function visibleItems(model: Model): ReadonlyArray<Archetype> {
  if (model.favoritesOnly) {
    const page = currentPage(model);
    return matchingFavorites(model).slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  }
  const inVoices = new Set(model.stores.inVoices);
  return model.items.filter((voice) => !inVoices.has(voice.id));
}

/** Recipes on this catalogue page that moved to Voices. */
export const hiddenCount = (model: Model) => (model.favoritesOnly ? 0 : model.items.length - visibleItems(model).length);

export const filterCount = (model: Model) => activeFilterCount(model.filters);

// UPDATE --------------------------------------------------------------------------------------

/** Ask for the catalogue page the Model now shows; favourites need no request. */
function reload(model: Model): Return {
  if (model.favoritesOnly) return { model: modifyFields(model, { loading: () => false, loadError: () => "" }) };
  const asked = model.asked + 1;
  return {
    model: modifyFields(model, { asked: () => asked, loading: () => true, loadError: () => "" }),
    commands: [LoadGallery({ asked, query: galleryQuery(model) })],
  };
}

/** A change to what is searched starts again from the first page. */
const refine = (model: Model, change: (model: Model) => Model) => reload(modifyFields(change(model), { page: () => 0 }));

export function init(touch: boolean): Return {
  const opened = reload({
    touch, query: "", featured: true, favoritesOnly: false, filters: NO_GALLERY_FILTERS, filtersOpen: false, page: 0,
    asked: 0, items: [], total: 0, loading: true, loadError: "", sources: {}, stores: NO_STORES, now: 0, adding: false, status: "", error: "",
  });
  return { model: opened.model, commands: [LoadVoices(), ...(opened.commands ?? [])] };
}

const preview = (action: "open" | "retry" | "close" | "played" | "fail", id = "", name = "") => PreviewAction({ action, id, name });

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedQuery: ({ query }) => refine(model, (m) => modifyFields(m, { query: () => query })),
    ToggledFavoritesOnly: () => refine(model, (m) => modifyFields(m, { favoritesOnly: (on) => !on })),
    ToggledFeatured: () => refine(model, (m) => modifyFields(m, { featured: (on) => !on })),
    ToggledFiltersOpen: () => ({ model: modifyFields(model, { filtersOpen: (open) => !open }) }),
    ChangedFilter: ({ key, value }) => refine(model, (m) => modifyFields(m, { filters: (filters) => ({ ...filters, [key]: value }) })),
    ClearedFilters: () => refine(model, (m) => modifyFields(m, { filters: () => NO_GALLERY_FILTERS })),
    ClickedPrevious: () => (currentPage(model) === 0 || model.loading ? { model } : reload(modifyFields(model, { page: () => currentPage(model) - 1 }))),
    ClickedNext: () => ((currentPage(model) + 1) * PAGE_SIZE >= count(model) || model.loading ? { model } : reload(modifyFields(model, { page: () => currentPage(model) + 1 }))),

    ClickedPreview: ({ id, name }) => ({ model: modifyFields(model, { error: () => "" }), commands: [preview("open", id, name)] }),
    ClickedRetryPreview: ({ id }) => ({ model, commands: [preview("retry", id)] }),
    ClickedClosePreview: () => ({ model, commands: [preview("close")] }),
    PlayedPreview: ({ id }) => ({ model, commands: [preview("played", id)] }),
    FailedPlayPreview: ({ id }) => ({ model, commands: [preview("fail", id)] }),
    ClickedFavorite: ({ voice }) => ({ model, commands: [ToggleFavorite({ voice })] }),
    ClickedAdd: ({ id }) => (model.adding ? { model } : { model: modifyFields(model, { adding: () => true, status: () => "", error: () => "" }), commands: [AddToVoices({ id })] }),

    ChangedStores: ({ stores }) => ({ model: modifyFields(model, { stores: () => stores }) }),
    CheckedPreview: ({ id, source }) => ({ model: modifyFields(model, { sources: (sources) => ({ ...sources, [id]: source }) }) }),
    TickedClock: ({ now }) => ({ model: modifyFields(model, { now: () => now }) }),

    LoadedGallery: ({ asked, items, total }) =>
      asked === model.asked ? { model: modifyFields(model, { items: () => items, total: () => total, loading: () => false }) } : { model },
    FailedLoadGallery: ({ asked, error }) =>
      asked === model.asked ? { model: modifyFields(model, { loadError: () => error, loading: () => false }) } : { model },
    SucceededAdd: ({ name }) => ({ model: modifyFields(model, { adding: () => false, status: () => `${name} added to Voices.` }) }),
    FailedAdd: ({ error }) => ({ model: modifyFields(model, { adding: () => false, error: () => error }) }),
    CompletedStoreAction: () => ({ model }),
  });
