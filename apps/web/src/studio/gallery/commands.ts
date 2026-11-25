/**
 * COMMANDS for the voice gallery. Each ends in a Message, including when it fails.
 */
import { Effect, Schema } from "effect";
import { Command } from "foldkit";
import { STUDIO_TIMEOUT, idPath, studioJson, type Archetype as StudioArchetype } from "../../lib/studio";
import { galleryParams } from "../../lib/filters";
import { useGallery } from "../../state/gallery";
import { usePreviews } from "../../state/previews";
import { useVoices } from "../../state/voices";
import { Archetype, Filters, Message, PAGE_SIZE } from "./model";

/** A catalogue entry as the gallery keeps it: only the fields it shows, so an unexpected extra never fails a check. */
export const archetypeOf = (voice: StudioArchetype): Archetype => ({
  id: voice.id, name: voice.name, instruct: voice.instruct ?? "", language: voice.language ?? "", use_case: voice.use_case ?? "",
  ...(voice.attrs ? { attrs: voice.attrs } : {}),
  ...(voice.facets ? { facets: voice.facets } : {}),
});

/** Typing pauses this long before the catalogue is asked again. */
const SEARCH_PAUSE = "200 millis";

const said = (error: unknown) => (error instanceof Error && error.message ? error.message : "Something went wrong.");

/** The query string for one page of the catalogue. Pure, so it is tested on its own. */
export function galleryQuery({ query, featured, page, filters }: { query: string; featured: boolean; page: number; filters: Filters }): string {
  const params = new URLSearchParams([["q", query], ["limit", String(PAGE_SIZE)], ["offset", String(page * PAGE_SIZE)], ...galleryParams(filters)]);
  if (featured) params.set("featured", "true");
  return params.toString();
}

export const LoadGallery = Command.define("LoadGallery", {
  args: { asked: Schema.Number, query: Schema.String },
  messages: [Message.LoadedGallery, Message.FailedLoadGallery],
  execute: ({ asked, query }) =>
    Effect.sleep(SEARCH_PAUSE).pipe(
      Effect.andThen(Effect.tryPromise({ try: (signal) => studioJson<{ items: StudioArchetype[]; total: number }>(`/archetypes?${query}`, { signal, timeoutMs: STUDIO_TIMEOUT.read }), catch: said })),
      Effect.map((data) => Message.LoadedGallery({ asked, items: data.items.map(archetypeOf), total: data.total })),
      Effect.catch((error) => Effect.succeed(Message.FailedLoadGallery({ asked, error }))),
    ),
});

/** What the preview store is asked to do. Previews outlive the gallery, so leaving Studio never aborts one. */
export const PreviewAction = Command.define("PreviewAction", {
  args: { action: Schema.Literals(["open", "retry", "close", "played", "fail"]), id: Schema.String, name: Schema.String },
  messages: [Message.CompletedStoreAction],
  execute: ({ action, id, name }) => Effect.sync(() => {
    const previews = usePreviews.getState();
    if (action === "open") previews.open(id, name);
    else if (action === "retry") previews.retry(id);
    else if (action === "close") previews.close();
    else if (action === "played") previews.markPlayed(id);
    else previews.fail(id, "Your browser could not play this audio. Retry the preview.");
    return Message.CompletedStoreAction();
  }),
});

export const ToggleFavorite = Command.define("ToggleFavorite", {
  args: { voice: Archetype },
  messages: [Message.CompletedStoreAction],
  execute: ({ voice }) => Effect.sync(() => { useGallery.getState().toggleFavorite(voice as StudioArchetype); return Message.CompletedStoreAction(); }),
});

/** Save a recipe as a voice, then reload the voice list, which moves it out of the gallery. */
export const AddToVoices = Command.define("AddToVoices", {
  args: { id: Schema.String },
  messages: [Message.SucceededAdd, Message.FailedAdd],
  execute: ({ id }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const result = await studioJson<{ profile_id: string; name: string }>(`/archetypes/${idPath(id)}/use`, { method: "POST", signal, timeoutMs: STUDIO_TIMEOUT.work });
        await useVoices.getState().load();
        return result.name;
      },
      catch: said,
    }).pipe(Effect.map((name) => Message.SucceededAdd({ name })), Effect.catch((error) => Effect.succeed(Message.FailedAdd({ error })))),
});

/** The voice list, unless it is already loaded: it decides which recipes are already in Voices. */
export const LoadVoices = Command.define("LoadGalleryVoices", {
  messages: [Message.CompletedStoreAction],
  execute: Effect.tryPromise(async () => { if (!useVoices.getState().loaded) await useVoices.getState().load(); }).pipe(Effect.ignore, Effect.as(Message.CompletedStoreAction())),
});
