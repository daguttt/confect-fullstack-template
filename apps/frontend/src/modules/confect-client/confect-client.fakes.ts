import * as Ref from '@confect/core/Ref';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';

import {
  ConfectClient,
  type ConfectClientError,
} from './confect-client.services';

export type FakeConfectAnswer = {
  readonly functionName: string;
  /** Erased here so answers for different refs share a list. */
  readonly respond: (
    args: unknown
  ) => Effect.Effect<unknown, { readonly _tag: string }>;
};

/** Answers use decoded args and returns. */
export function answerRef<Ref_ extends Ref.Any>(
  ref: Ref_,
  respond: (
    args: Ref.Args<Ref_>
  ) => Effect.Effect<Ref.Returns<Ref_>, Ref.Error<Ref_> | ConfectClientError>
): FakeConfectAnswer {
  return {
    functionName: Ref.getConvexFunctionName(ref),
    respond: (args) =>
      respond(args as Ref.Args<Ref_>) as ReturnType<
        FakeConfectAnswer['respond']
      >,
  };
}

export function layerFake(answers: ReadonlyArray<FakeConfectAnswer>) {
  const run = (ref: Ref.Any, args: unknown) => {
    const functionName = Ref.getConvexFunctionName(ref);
    const answer = answers.find(
      (candidate) => candidate.functionName === functionName
    );

    if (Predicate.isUndefined(answer))
      return Effect.die(
        new Error(`The fake ConfectClient has no answer for ${functionName}`)
      );

    return Effect.suspend(() => answer.respond(args));
  };

  return Layer.succeed(
    ConfectClient,
    ConfectClient.of({
      mutation: (ref, args) => run(ref, args) as never,
    })
  );
}
