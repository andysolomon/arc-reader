/**
 * UPDATE and INIT for the Studio frame. Pure: what it wants done comes back as a Command.
 */
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { CheckReadiness } from "./commands";
import { Message, Readiness, type Flags, type Model } from "./model";

type Return = Update.Return<Model, Message>;

/** Opening Studio asks VoiceStudio what it is ready for. */
export const init = ({ touch }: Flags): Return => ({
  model: { readiness: Readiness.Checking({ asked: 1 }), touch },
  commands: [CheckReadiness({ asked: 1 })],
});

const answers = (model: Model, asked: number) => model.readiness._tag === "Checking" && model.readiness.asked === asked;

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    // One ask at a time: Refresh waits for the answer.
    ClickedRefresh: () => {
      if (model.readiness._tag === "Checking") return { model };
      const asked = model.readiness.asked + 1;
      return { model: modifyFields(model, { readiness: () => Readiness.Checking({ asked }) }), commands: [CheckReadiness({ asked })] };
    },
    SucceededCheckReadiness: ({ asked, checks }) =>
      answers(model, asked) ? { model: modifyFields(model, { readiness: () => Readiness.Ready({ asked, checks }) }) } : { model },
    FailedCheckReadiness: ({ asked, error }) =>
      answers(model, asked) ? { model: modifyFields(model, { readiness: () => Readiness.Unavailable({ asked, error }) }) } : { model },
    MountedToolSlot: () => ({ model }),
  });
