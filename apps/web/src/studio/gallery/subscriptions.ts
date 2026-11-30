/**
 * SUBSCRIPTIONS for the voice gallery: the shared stores it shows, each visible recipe's preview
 * status (read from VoiceStudio's cache, four at a time, never rendering audio), and a clock while
 * a preview renders.
 */
import { Effect, Schema, Stream } from "effect";
import { Subscription } from "foldkit";
import { idPath, studioJson, studioUrl, type PreviewSource } from "../../lib/studio";
import { listening } from "../../shell/listen";
import { useAvatars } from "../../state/avatars";
import { useGallery } from "../../state/gallery";
import { usePreviews } from "../../state/previews";
import { useVoices } from "../../state/voices";
import { archetypeOf } from "./commands";
import { Message, type Model, type Stores } from "./model";
import { visibleItems } from "./update";

/** How many preview statuses are asked for at once. */
const STATUS_CONCURRENCY = 4;
const STATUS_TIMEOUT_MS = 10_000;

export function readStores(): Stores {
  const previews = usePreviews.getState();
  const catalogue = studioUrl("/archetypes/");
  return {
    favorites: Object.fromEntries(Object.entries(useGallery.getState().favorites).filter(([key]) => key.startsWith(catalogue)).map(([key, voice]) => [key, archetypeOf(voice)])),
    inVoices: useVoices.getState().voices.flatMap((voice) => (voice.archetype ? [voice.archetype] : [])),
    active: previews.active,
    jobs: previews.jobs,
    ready: Object.keys(previews.ready),
    images: Object.fromEntries(Object.entries(useAvatars.getState().entries).flatMap(([identity, entry]) => (entry.url ? [[identity, entry.url]] : []))),
  };
}

export const subscriptions = Subscription.make<Model, Message>()((entry) => ({
  galleryStores: Subscription.persistentEntry(listening<Message>((emit) => {
    let last = "";
    const check = () => {
      const stores = readStores();
      const key = JSON.stringify(stores);
      if (key === last) return;
      last = key;
      emit(Message.ChangedStores({ stores }));
    };
    const stops = [useGallery.subscribe(check), useVoices.subscribe(check), usePreviews.subscribe(check), useAvatars.subscribe(check)];
    check();
    return () => { for (const stop of stops) stop(); };
  })),

  previewStates: entry(
    { ids: Schema.Array(Schema.String) },
    {
      modelToDependencies: (model) => ({ ids: visibleItems(model).map((voice) => voice.id) }),
      dependenciesToStream: ({ ids }) =>
        Stream.fromIterable(ids).pipe(
          Stream.mapEffect((id) =>
            Effect.tryPromise((signal) => studioJson<PreviewSource>(`/archetypes/${idPath(id)}/preview/state`, { signal, timeoutMs: STATUS_TIMEOUT_MS, cache: "no-cache" })).pipe(
              Effect.map((state): string => state.source),
              // A failed check must not block browsing or trying a preview.
              Effect.orElseSucceed((): string => "unknown"),
              Effect.map((source) => Message.CheckedPreview({ id, source })),
            ), { concurrency: STATUS_CONCURRENCY }),
        ),
    },
  ),

  previewClock: entry(
    { waiting: Schema.Boolean },
    {
      modelToDependencies: (model) => {
        const active = model.stores.active;
        const job = active ? model.stores.jobs[active.id] : undefined;
        return { waiting: !!job && !job.done };
      },
      dependenciesToStream: ({ waiting }) =>
        waiting ? Stream.tick("1 second").pipe(Stream.map(() => Message.TickedClock({ now: Date.now() }))) : Stream.empty,
    },
  ),
}));
