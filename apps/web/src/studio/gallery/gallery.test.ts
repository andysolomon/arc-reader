/**
 * Browser-free tests for the voice gallery: the catalogue request, what shows, favourites,
 * previews, adding to Voices, and the view through Scene.
 */
import { Schema } from "effect";
import { Scene } from "foldkit";
import { describe, expect, test } from "vitest";
import { galleryFavoriteKey } from "../../state/gallery";
import { AddToVoices, LoadGallery, PreviewAction, ToggleFavorite, archetypeOf, galleryQuery } from "./commands";
import { Archetype as ArchetypeSchema, Message, type Archetype, type Model, type Stores } from "./model";
import { count, init, update, visibleItems } from "./update";
import { view } from "./view";

const LIBRARIAN: Archetype = { id: "librarian", name: "The Librarian", language: "English", use_case: "narration", instruct: "female, low pitch, british accent", attrs: { Gender: "female" } };
const PIRATE: Archetype = { id: "pirate", name: "The Pirate", language: "English", use_case: "character", instruct: "male, gravelly", attrs: { Gender: "male" } };
const STORES: Stores = { favorites: {}, inVoices: [], active: null, jobs: {}, ready: [], images: {} };

/** The gallery with this page of the catalogue loaded. */
const loaded = (items: ReadonlyArray<Archetype> = [LIBRARIAN, PIRATE], stores: Partial<Stores> = {}): Model => {
  const opened = update(init(false).model, Message.ChangedStores({ stores: { ...STORES, ...stores } })).model;
  return update(opened, Message.LoadedGallery({ asked: opened.asked, items, total: items.length })).model;
};

describe("the catalogue", () => {
  test("an entry without settings or facets still passes the gallery's check (Foldkit checks every Message)", () => {
    const bare = archetypeOf({ id: "librarian", name: "The Librarian", language: "English", use_case: "narration", instruct: "female" } as never);
    expect(Schema.is(ArchetypeSchema)(bare)).toBe(true);
    expect(Schema.is(Message)(Message.LoadedGallery({ asked: 1, items: [bare], total: 1 }))).toBe(true);
  });

  test("asks for the first featured page, and again from page one when the search changes", () => {
    expect(galleryQuery({ query: "", featured: true, page: 0, filters: init(false).model.filters })).toBe("q=&limit=24&offset=0&featured=true");
    expect(init(false).commands?.map((command) => command.name)).toEqual(["LoadGalleryVoices", "LoadGallery"]);
    const searched = update(loaded(), Message.ChangedQuery({ query: "pirate" }));
    expect(searched.model.loading).toBe(true);
    expect(searched.commands?.map((command) => command.args)).toEqual([{ asked: 2, query: "q=pirate&limit=24&offset=0&featured=true" }]);
    // The answer to the earlier request is dropped.
    expect(update(searched.model, Message.LoadedGallery({ asked: 1, items: [], total: 0 })).model.items).toHaveLength(2);
    void LoadGallery;
  });

  test("recipes already in Voices leave the page; favourites are counted and paged here", () => {
    expect(visibleItems(loaded([LIBRARIAN, PIRATE], { inVoices: ["librarian"] })).map((v) => v.id)).toEqual(["pirate"]);
    const favorites = { [galleryFavoriteKey("pirate")]: PIRATE };
    const onlyFavorites = update(loaded([LIBRARIAN, PIRATE], { favorites }), Message.ToggledFavoritesOnly());
    expect(onlyFavorites.commands ?? []).toEqual([]);
    expect(count(onlyFavorites.model)).toBe(1);
    expect(visibleItems(onlyFavorites.model).map((v) => v.id)).toEqual(["pirate"]);
  });

  test("adding a recipe to Voices says so; one at a time", () => {
    const adding = update(loaded(), Message.ClickedAdd({ id: "librarian" }));
    expect(adding.commands?.map((command) => [command.name, command.args])).toEqual([["AddToVoices", { id: "librarian" }]]);
    expect(update(adding.model, Message.ClickedAdd({ id: "pirate" })).commands ?? []).toEqual([]);
    expect(update(adding.model, Message.SucceededAdd({ name: "The Librarian" })).model.status).toBe("The Librarian added to Voices.");
    void AddToVoices; void ToggleFavorite; void PreviewAction;
  });
});

describe("view", () => {
  test("each recipe with its preview status, favourite and Add; the count and the pages", () => {
    const model = update(loaded(), Message.CheckedPreview({ id: "librarian", source: "cached" })).model;
    Scene.scene({ update, view }, Scene.given(update(model, Message.CheckedPreview({ id: "pirate", source: "no_model" })).model),
      Scene.expect(Scene.role("heading", { name: "Designed voices" })).toExist(),
      Scene.expect(Scene.role("status")).toHaveText("2 voices"),
      Scene.expect(Scene.role("article", { name: "The Librarian" })).toContainText("Preview ready"),
      Scene.expect(Scene.role("article", { name: "The Pirate" })).toContainText("Model required"),
      Scene.expect(Scene.role("button", { name: "Play preview" })).toExist(),
      Scene.expect(Scene.role("button", { name: "Favorite The Librarian" })).toHaveAttr("aria-pressed", "false"),
      Scene.expect(Scene.role("button", { name: "Previous" })).toBeDisabled(),
      Scene.expect(Scene.role("button", { name: "Next" })).toBeDisabled(),
      Scene.click(Scene.role("button", { name: "Favorite The Pirate" })),
      Scene.Command.resolve(ToggleFavorite, Message.CompletedStoreAction()),
    );
  });

  test("filters: the panel, a chip for each in force, and an empty result says why", () => {
    Scene.scene({ update, view }, Scene.given(update(loaded(), Message.ToggledFiltersOpen()).model),
      Scene.expect(Scene.role("group", { name: "Active filters" })).toBeAbsent(),
    );
    const filtered = update(update(loaded([]), Message.ChangedFilter({ key: "gender", value: "female" })).model, Message.LoadedGallery({ asked: 2, items: [], total: 0 })).model;
    Scene.scene({ update, view }, Scene.given(filtered),
      Scene.expect(Scene.role("button", { name: /^Remove filter: / })).toExist(),
      Scene.expect(Scene.text("No voices match these filters.")).toExist(),
    );
  });

  test("a preview rendering shows how long it has taken; a finished one plays once", () => {
    const rendering = loaded([LIBRARIAN], { active: { id: "librarian", name: "The Librarian" }, jobs: { librarian: { status: "Rendering", error: "", url: "", startedAt: 1000, done: false, played: false } } });
    Scene.scene({ update, view }, Scene.given(update(rendering, Message.TickedClock({ now: 6000 })).model),
      Scene.expect(Scene.text("Rendering · 5s elapsed")).toExist(),
      Scene.expect(Scene.role("article", { name: "The Librarian" })).toContainText("Generating preview…"),
    );
    const finished = loaded([LIBRARIAN], { active: { id: "librarian", name: "The Librarian" }, ready: ["librarian"], jobs: { librarian: { status: "Preview ready", error: "", url: "blob:clip", startedAt: 1000, done: true, played: false } } });
    Scene.scene({ update, view }, Scene.given(finished),
      Scene.expect(Scene.label("Preview The Librarian")).toHaveAttr("autoplay", "true"),
      Scene.click(Scene.role("button", { name: "Close preview" })),
      Scene.Command.resolve(PreviewAction, Message.CompletedStoreAction()),
    );
  });
});
