/**
 * MODEL and MESSAGES for Studio's voice gallery: VoiceStudio's designed voices, searched,
 * filtered and paged, each with a preview to hear and a button to add it to Voices. A child
 * program of Studio's frame.
 *
 * Favourites, the voice list, preview jobs and portrait pictures still live in the React app's
 * stores (other screens use them too); the gallery keeps a copy as `stores` and changes them only
 * through Commands.
 */
import { Schema } from "effect";
import { defineMessageUnion } from "foldkit/message";

export const PAGE_SIZE = 24;

export const Facets = Schema.Struct({
  gender: Schema.optional(Schema.NullOr(Schema.String)),
  age: Schema.optional(Schema.NullOr(Schema.String)),
  pitch: Schema.optional(Schema.NullOr(Schema.String)),
  accent: Schema.optional(Schema.NullOr(Schema.String)),
  whisper: Schema.optional(Schema.Boolean),
  lang: Schema.optional(Schema.String),
});

/** A designed voice's recipe in VoiceStudio's catalogue. */
export const Archetype = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  instruct: Schema.String,
  language: Schema.String,
  use_case: Schema.String,
  /** Missing from some catalogue entries; the portrait falls back to the facets. */
  attrs: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  facets: Schema.optional(Facets),
});
export type Archetype = typeof Archetype.Type;

export const Filters = Schema.Struct({
  use_case: Schema.String, lang: Schema.String, gender: Schema.String, age: Schema.String, pitch: Schema.String, accent: Schema.String, whisper: Schema.String,
});
export type Filters = typeof Filters.Type;
export const FilterKey = Schema.Literals(["use_case", "lang", "gender", "age", "pitch", "accent", "whisper"]);

export const PreviewJob = Schema.Struct({
  status: Schema.String, error: Schema.String, url: Schema.String, startedAt: Schema.Number, done: Schema.Boolean, played: Schema.Boolean,
});

/** What the gallery shows from the shared stores. */
export const Stores = Schema.Struct({
  favorites: Schema.Record(Schema.String, Archetype),
  /** Recipes already saved as voices: they belong to Voices now. */
  inVoices: Schema.Array(Schema.String),
  active: Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
  jobs: Schema.Record(Schema.String, PreviewJob),
  /** Previews that finished this session; a status check can't undo it. */
  ready: Schema.Array(Schema.String),
  /** Portrait pictures, by the voice's portrait identity. */
  images: Schema.Record(Schema.String, Schema.String),
});
export type Stores = typeof Stores.Type;

export const Model = Schema.Struct({
  touch: Schema.Boolean,
  query: Schema.String,
  featured: Schema.Boolean,
  favoritesOnly: Schema.Boolean,
  filters: Filters,
  filtersOpen: Schema.Boolean,
  page: Schema.Number,
  /** Numbers each catalogue request, so a late answer to an old one is dropped. */
  asked: Schema.Number,
  items: Schema.Array(Archetype),
  total: Schema.Number,
  loading: Schema.Boolean,
  loadError: Schema.String,
  /** Each recipe's preview status, as VoiceStudio last reported it. */
  sources: Schema.Record(Schema.String, Schema.String),
  stores: Stores,
  /** Now, for how long a preview has been rendering; ticks only while one is. */
  now: Schema.Number,
  adding: Schema.Boolean,
  status: Schema.String,
  error: Schema.String,
});
export type Model = typeof Model.Type;

export const Message = defineMessageUnion({
  // The user
  ChangedQuery: { query: Schema.String },
  ToggledFavoritesOnly: {},
  ToggledFeatured: {},
  ToggledFiltersOpen: {},
  ChangedFilter: { key: FilterKey, value: Schema.String },
  ClearedFilters: {},
  ClickedPrevious: {},
  ClickedNext: {},
  ClickedPreview: { id: Schema.String, name: Schema.String },
  ClickedFavorite: { voice: Archetype },
  ClickedAdd: { id: Schema.String },
  ClickedRetryPreview: { id: Schema.String },
  ClickedClosePreview: {},
  PlayedPreview: { id: Schema.String },
  FailedPlayPreview: { id: Schema.String },

  // Subscriptions
  ChangedStores: { stores: Stores },
  CheckedPreview: { id: Schema.String, source: Schema.String },
  TickedClock: { now: Schema.Number },

  // Commands
  LoadedGallery: { asked: Schema.Number, items: Schema.Array(Archetype), total: Schema.Number },
  FailedLoadGallery: { asked: Schema.Number, error: Schema.String },
  SucceededAdd: { name: Schema.String },
  FailedAdd: { error: Schema.String },
  CompletedStoreAction: {},
});
export type Message = typeof Message.Type;
