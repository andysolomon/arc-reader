/**
 * SUBSCRIPTIONS and MANAGED RESOURCES for Studio: Dictate's and Re-record's, while each is open.
 */
import { ManagedResource, Subscription } from "foldkit";
import { Message, type Model } from "./model";
import * as Rerecord from "./rerecord/subscriptions";
import * as Transcribe from "./transcribe/subscriptions";

const toTranscribe = (message: Parameters<typeof Message.GotTranscribeMessage>[0]["message"]) => Message.GotTranscribeMessage({ message });
const toRerecord = (message: Parameters<typeof Message.GotRerecordMessage>[0]["message"]) => Message.GotRerecordMessage({ message });

export const subscriptions = Subscription.aggregate(
  Subscription.lift(Transcribe.subscriptions)<Model, Message>({ read: (model) => model.tool, toParentMessage: toTranscribe }),
  Subscription.lift(Rerecord.subscriptions)<Model, Message>({ read: (model) => model.rerecord, toParentMessage: toRerecord }),
);

export const managedResources = ManagedResource.aggregate(
  ManagedResource.lift(Transcribe.managedResources)<Model, Message>({ read: (model) => model.tool, toParentMessage: toTranscribe }),
  ManagedResource.lift(Rerecord.managedResources)<Model, Message>({ read: (model) => model.rerecord, toParentMessage: toRerecord }),
);
