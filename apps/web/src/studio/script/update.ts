import { Option } from "effect";
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { LoadScript } from "./commands";
import { Message, type Model } from "./model";

type Return = Update.Return<Model, Message>;

/** The card asks for a passage as it opens. */
export const init = (): Return => ({
  model: { script: Option.none(), loading: true, failed: false, asked: 1 },
  commands: [LoadScript({ asked: 1, avoid: Option.none() })],
});

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // Another passage replaces the one being fetched; its answer, when it comes, is dropped.
    ClickedAnother: () => {
      const asked = model.asked + 1;
      return {
        model: modifyFields(model, { loading: () => true, failed: () => false, asked: () => asked }),
        commands: [LoadScript({ asked, avoid: Option.map(model.script, (script) => script.url) })],
      };
    },
    SucceededLoadScript: ({ asked, script }) =>
      asked === model.asked ? { model: modifyFields(model, { script: () => Option.some(script), loading: () => false }) } : { model },
    FailedLoadScript: ({ asked }) =>
      asked === model.asked ? { model: modifyFields(model, { failed: () => true, loading: () => false }) } : { model },
  });
