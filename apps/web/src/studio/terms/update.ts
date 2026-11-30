/**
 * UPDATE and INIT for Studio's model terms. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { AcceptTerms, LoadTerms } from "./commands";
import { Loading, Message, type Model } from "./model";

type Return = Update.Return<Model, Message>;

/** Studio asks for the terms as it opens. */
export const init = (): Return => ({
  model: { loading: Loading.Loading(), open: false, checked: [], accepting: Option.none(), error: "" },
  commands: [LoadTerms()],
});

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ClickedToggleTerms: () => ({ model: modifyFields(model, { open: (open) => !open }) }),
    ToggledReviewed: ({ repo, checked }) => ({
      model: modifyFields(model, { checked: (all) => (checked ? [...all.filter((r) => r !== repo), repo] : all.filter((r) => r !== repo)) }),
    }),
    // One at a time, only once its box is ticked, for the terms that were shown.
    ClickedAccept: ({ repo }) => {
      if (Option.isSome(model.accepting) || !model.checked.includes(repo) || model.loading._tag !== "Loaded") return { model };
      const terms = model.loading.models.find((m) => m.repo === repo);
      if (!terms) return { model };
      return { model: modifyFields(model, { accepting: () => Option.some(repo), error: () => "" }), commands: [AcceptTerms({ repo, fingerprint: terms.fingerprint })] };
    },
    SucceededLoadTerms: ({ models }) => ({ model: modifyFields(model, { loading: () => Loading.Loaded({ models }) }) }),
    FailedLoadTerms: ({ error }) => ({ model: modifyFields(model, { loading: () => Loading.Failed({ error }) }) }),
    SucceededAccept: ({ repo, acceptance }) => ({
      model: modifyFields(model, {
        accepting: () => Option.none(),
        loading: (loading) => (loading._tag === "Loaded" ? Loading.Loaded({ models: loading.models.map((m) => (m.repo === repo ? { ...m, ...acceptance } : m)) }) : loading),
      }),
    }),
    FailedAccept: ({ error }) => ({ model: modifyFields(model, { accepting: () => Option.none(), error: () => error }) }),
  });
