import { Effect, type Stream } from "effect";
import { emitting } from "@readaloud/practice/streams";

/**
 * A stream of what a listener hears: `setup` starts listening and returns how to stop, which
 * runs when the stream stops.
 */
export const listening = <A>(setup: (emit: (value: A) => void) => () => void): Stream.Stream<A> =>
  emitting<A, never>((emit) =>
    Effect.acquireRelease(Effect.sync(() => setup(emit)), (stop) => Effect.sync(stop)).pipe(Effect.andThen(Effect.never)));
