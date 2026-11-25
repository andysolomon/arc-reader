/**
 * SUBSCRIPTIONS and MANAGED RESOURCES for Studio: Dictate's, Re-record's, Clone's and Dub's, while each is open.
 */
import { ManagedResource, Subscription } from "foldkit";
import { Message, type Model } from "./model";
import * as Dub from "./dub/subscriptions";
import * as Gallery from "./gallery/subscriptions";
import * as Rerecord from "./rerecord/subscriptions";
import * as Transcribe from "./transcribe/subscriptions";
import * as Workshop from "./workshop/subscriptions";

const toTranscribe = (message: Parameters<typeof Message.GotTranscribeMessage>[0]["message"]) => Message.GotTranscribeMessage({ message });
const toRerecord = (message: Parameters<typeof Message.GotRerecordMessage>[0]["message"]) => Message.GotRerecordMessage({ message });
const toWorkshop = (message: Parameters<typeof Message.GotWorkshopMessage>[0]["message"]) => Message.GotWorkshopMessage({ message });
const toDub = (message: Parameters<typeof Message.GotDubMessage>[0]["message"]) => Message.GotDubMessage({ message });
const toGallery = (message: Parameters<typeof Message.GotGalleryMessage>[0]["message"]) => Message.GotGalleryMessage({ message });

export const subscriptions = Subscription.aggregate(
  Subscription.lift(Transcribe.subscriptions)<Model, Message>({ read: (model) => model.tool, toParentMessage: toTranscribe }),
  Subscription.lift(Rerecord.subscriptions)<Model, Message>({ read: (model) => model.rerecord, toParentMessage: toRerecord }),
  Subscription.lift(Workshop.subscriptions)<Model, Message>({ read: (model) => model.workshop, toParentMessage: toWorkshop }),
  Subscription.lift(Dub.subscriptions)<Model, Message>({ read: (model) => model.dub, toParentMessage: toDub }),
  Subscription.lift(Gallery.subscriptions)<Model, Message>({ read: (model) => model.gallery, toParentMessage: toGallery }),
);

export const managedResources = ManagedResource.aggregate(
  ManagedResource.lift(Transcribe.managedResources)<Model, Message>({ read: (model) => model.tool, toParentMessage: toTranscribe }),
  ManagedResource.lift(Rerecord.managedResources)<Model, Message>({ read: (model) => model.rerecord, toParentMessage: toRerecord }),
  ManagedResource.lift(Workshop.managedResources)<Model, Message>({ read: (model) => model.workshop, toParentMessage: toWorkshop }),
);
