/**
 * SUBSCRIPTIONS and MANAGED RESOURCES for Studio: Dictate's, while Dictate is open.
 */
import { ManagedResource, Subscription } from "foldkit";
import { Message, type Model } from "./model";
import * as Transcribe from "./transcribe/subscriptions";

const toStudio = (message: Parameters<typeof Message.GotTranscribeMessage>[0]["message"]) => Message.GotTranscribeMessage({ message });

export const subscriptions = Subscription.lift(Transcribe.subscriptions)<Model, Message>({ read: (model) => model.tool, toParentMessage: toStudio });

export const managedResources = ManagedResource.lift(Transcribe.managedResources)<Model, Message>({ read: (model) => model.tool, toParentMessage: toStudio });
