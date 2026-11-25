/**
 * SUBSCRIPTIONS for Dub: a server task's progress, for as long as the Model follows it. Stopping
 * (Stop waiting, or leaving Dub) aborts the stream; the task carries on on the server.
 */
import { Effect, Option, Schema, Stream } from "effect";
import { Subscription } from "foldkit";
import { emitting } from "@readaloud/practice/streams";
import { waitForTask } from "../../lib/studio";
import { Message, type Model } from "./model";

export const subscriptions = Subscription.make<Model, Message>()((entry) => ({
  dubTask: entry(
    { task: Schema.Option(Schema.Struct({ taskId: Schema.String, terminal: Schema.String })) },
    {
      modelToDependencies: (model) => ({ task: model.work._tag === "Following" ? Option.some({ taskId: model.work.taskId, terminal: model.work.terminal }) : Option.none() }),
      dependenciesToStream: ({ task }) =>
        Option.match(task, {
          onNone: () => Stream.empty,
          onSome: ({ taskId, terminal }) =>
            emitting<Message, never>((emit) =>
              Effect.tryPromise({
                try: (signal) => waitForTask(taskId, signal, (status) => emit(Message.ProgressedTask({ taskId, status })), terminal),
                catch: (error) => (error instanceof Error && error.message ? error.message : "Progress disconnected before completion."),
              }).pipe(Effect.match({ onSuccess: () => emit(Message.FinishedTask({ taskId })), onFailure: (error) => emit(Message.FailedTask({ taskId, error })) }))),
        }),
    },
  ),
}));
