/**
 * UPDATE and INIT for the sign-in screen. Pure: what it wants done comes back as a Command.
 */
import type { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { Navigate, SendMagicLink, ShowToast, SignInLocally, StartGoogle } from "./commands";
import { Message, Phase, type Flags, type Model } from "./model";

type Return = Update.Return<Model, Message>;

export const init = ({ email, builtInProxy }: Flags): Return => ({ model: { email, phase: Phase.Editing(), builtInProxy } });

export const update = (model: Model, message: Message): Return =>
  Message.match<Return>(message, {
    ChangedEmail: ({ email }) => (model.phase._tag === "Editing" ? { model: modifyFields(model, { email: () => email }) } : { model }),
    // One request at a time. Without a sign-in service there is nothing to send: the demo goes straight to "sent".
    SubmittedEmail: () =>
      model.phase._tag !== "Editing"
        ? { model }
        : model.builtInProxy
          ? { model: modifyFields(model, { phase: () => Phase.Sending() }), commands: [SendMagicLink({ email: model.email })] }
          : { model: modifyFields(model, { phase: () => Phase.Sent() }) },
    SucceededSendLink: () => (model.phase._tag === "Sending" ? { model: modifyFields(model, { phase: () => Phase.Sent() }) } : { model }),
    FailedSendLink: () =>
      model.phase._tag === "Sending"
        ? { model: modifyFields(model, { phase: () => Phase.Editing() }), commands: [ShowToast({ message: "Couldn't reach the sign-in service" })] }
        : { model },
    ClickedGoogle: () => ({ model, commands: [model.builtInProxy ? StartGoogle() : ShowToast({ message: "Google sign-in needs the cloud API" })] }),
    ClickedOpenLocally: () => ({ model, commands: [SignInLocally({ email: model.email })] }),
    ClickedContinueWithout: () => ({ model, commands: [Navigate({ path: "/" })] }),

    CompletedStartGoogle: () => ({ model }),
    CompletedSignInLocally: () => ({ model }),
    CompletedNavigate: () => ({ model }),
    CompletedShowToast: () => ({ model }),
  });
