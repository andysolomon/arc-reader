/**
 * UPDATE and INIT for the Studio frame. Pure: what it wants done comes back as a Command.
 */
import { Option } from "effect";
import { Update } from "foldkit";
import { modifyFields } from "foldkit/struct";
import { CheckReadiness } from "./commands";
import type * as DubModel from "./dub/model";
import * as Dub from "./dub/update";
import type * as GalleryModel from "./gallery/model";
import * as Gallery from "./gallery/update";
import type { RerecordMicService } from "./rerecord/commands";
import type * as RerecordModel from "./rerecord/model";
import * as Rerecord from "./rerecord/update";
import type { DictationMicService } from "./transcribe/commands";
import { Message, Readiness, type Flags, type Model } from "./model";
import { isTranscribeTool, rerecordingOf } from "./tools";
import type { WorkshopMicService } from "./workshop/commands";
import type * as WorkshopModel from "./workshop/model";
import * as Workshop from "./workshop/update";
import type * as TermsModel from "./terms/model";
import * as Terms from "./terms/update";
import type * as TranscribeModel from "./transcribe/model";
import * as Transcribe from "./transcribe/update";

type Return = Update.Return<Model, Message, DictationMicService | RerecordMicService | WorkshopMicService>;

export type Services = DictationMicService | RerecordMicService | WorkshopMicService;

/** Transcribe and Dictate start afresh each time one opens, and are let go when another tool does. */
const toolFor = (current: Model["tool"], tool: string): Model["tool"] => {
  if (!isTranscribeTool(tool)) return Option.none();
  const dictate = tool === "dictate";
  return Option.isSome(current) && current.value.dictate === dictate ? current : Option.some(Transcribe.init(dictate));
};

const toTerms = (message: TermsModel.Message) => Message.GotTermsMessage({ message });

const toRerecord = (message: RerecordModel.Message) => Message.GotRerecordMessage({ message });

/** Opening Studio asks VoiceStudio what it is ready for, and which model terms still need accepting. */
export function init({ touch, tool, search }: Flags): Return {
  const started = Update.foldChildInit(Terms.init(), {
    toParentModel: (terms: TermsModel.Model): Model => ({ readiness: Readiness.Checking({ asked: 1 }), touch, terms, tool: toolFor(Option.none(), tool), rerecord: Option.none(), workshop: Option.none(), dub: Option.none(), gallery: Option.none() }),
    toParentMessage: toTerms,
  });
  const opened = reflectTool(started.model, tool, search);
  return { model: opened.model, commands: [CheckReadiness({ asked: 1 }), ...(started.commands ?? []), ...(opened.commands ?? [])] };
}

const foldTerms = Update.foldChild({
  update: Terms.update,
  read: (model: Model) => Option.some(model.terms),
  write: (model: Model, terms: TermsModel.Model) => modifyFields(model, { terms: () => terms }),
  toParentMessage: toTerms,
});

/**
 * Studio follows the page to another tool: a Foldkit tool starts afresh as it opens, keeps its
 * state while the page stays on it, and is let go when the page leaves it.
 */
export function reflectTool(model: Model, tool: string, search: string): Return {
  const transcribe = toolFor(model.tool, tool);
  const withTool = transcribe === model.tool ? model : modifyFields(model, { tool: () => transcribe });
  const voice = rerecordingOf(tool, search);
  const rerecord: Return = voice === null
    ? { model: Option.isNone(withTool.rerecord) ? withTool : modifyFields(withTool, { rerecord: () => Option.none() }) }
    : Option.isSome(withTool.rerecord) && withTool.rerecord.value.id === voice
      ? { model: withTool }
      : Update.foldChildInit(Rerecord.init(voice), {
        toParentModel: (opened: RerecordModel.Model) => modifyFields(withTool, { rerecord: () => Option.some(opened) }),
        toParentMessage: toRerecord,
      });
  const mode = voice === null && (tool === "clone" || tool === "design") ? tool : null;
  const current = rerecord.model;
  const workshop: Return = mode === null
    ? (Option.isNone(current.workshop) ? { model: current } : { model: modifyFields(current, { workshop: () => Option.none() }) })
    : Option.isSome(current.workshop) && current.workshop.value.mode === mode
      ? { model: current }
      : Update.foldChildInit(Workshop.init(mode), {
        toParentModel: (opened: WorkshopModel.Model) => modifyFields(current, { workshop: () => Option.some(opened) }),
        toParentMessage: toWorkshop,
      });
  const withWorkshop = workshop.model;
  const dub: Return = tool !== "dub"
    ? (Option.isNone(withWorkshop.dub) ? { model: withWorkshop } : { model: modifyFields(withWorkshop, { dub: () => Option.none() }) })
    : Option.isSome(withWorkshop.dub)
      ? { model: withWorkshop }
      : Update.foldChildInit(Dub.init(), {
        toParentModel: (opened: DubModel.Model) => modifyFields(withWorkshop, { dub: () => Option.some(opened) }),
        toParentMessage: toDub,
      });
  const withDub = dub.model;
  const gallery: Return = tool !== "gallery"
    ? (Option.isNone(withDub.gallery) ? { model: withDub } : { model: modifyFields(withDub, { gallery: () => Option.none() }) })
    : Option.isSome(withDub.gallery)
      ? { model: withDub }
      : Update.foldChildInit(Gallery.init(withDub.touch), {
        toParentModel: (opened: GalleryModel.Model) => modifyFields(withDub, { gallery: () => Option.some(opened) }),
        toParentMessage: toGallery,
      });
  const commands = [...(rerecord.commands ?? []), ...(workshop.commands ?? []), ...(dub.commands ?? []), ...(gallery.commands ?? [])];
  return commands.length ? { model: gallery.model, commands } : { model: gallery.model };
}

const toGallery = (message: GalleryModel.Message) => Message.GotGalleryMessage({ message });

const foldGallery = Update.foldChild({
  update: Gallery.update,
  read: (model: Model) => model.gallery,
  write: (model: Model, gallery: GalleryModel.Model) => modifyFields(model, { gallery: () => Option.some(gallery) }),
  toParentMessage: toGallery,
});

const toDub = (message: DubModel.Message) => Message.GotDubMessage({ message });

const foldDub = Update.foldChild({
  update: Dub.update,
  read: (model: Model) => model.dub,
  write: (model: Model, dub: DubModel.Model) => modifyFields(model, { dub: () => Option.some(dub) }),
  toParentMessage: toDub,
});

const toWorkshop = (message: WorkshopModel.Message) => Message.GotWorkshopMessage({ message });

const foldWorkshop = Update.foldChild({
  update: Workshop.update,
  read: (model: Model) => model.workshop,
  write: (model: Model, workshop: WorkshopModel.Model) => modifyFields(model, { workshop: () => Option.some(workshop) }),
  toParentMessage: toWorkshop,
});

const foldRerecord = Update.foldChild({
  update: Rerecord.update,
  read: (model: Model) => model.rerecord,
  write: (model: Model, rerecord: RerecordModel.Model) => modifyFields(model, { rerecord: () => Option.some(rerecord) }),
  toParentMessage: toRerecord,
});

const foldTranscribe = Update.foldChild({
  update: Transcribe.update,
  read: (model: Model) => model.tool,
  write: (model: Model, tool: TranscribeModel.Model) => modifyFields(model, { tool: () => Option.some(tool) }),
  toParentMessage: (message: TranscribeModel.Message) => Message.GotTranscribeMessage({ message }),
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
    GotTranscribeMessage: ({ message }) => foldTranscribe(model, message),
    GotTermsMessage: ({ message }) => foldTerms(model, message),
    GotRerecordMessage: ({ message }) => foldRerecord(model, message),
    GotWorkshopMessage: ({ message }) => foldWorkshop(model, message),
    GotDubMessage: ({ message }) => foldDub(model, message),
    GotGalleryMessage: ({ message }) => foldGallery(model, message),
  });
