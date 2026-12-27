import * as Ref from '@confect/core/Ref';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import * as AppUpdates from '#modules/app-updates';

import { getConvexClient } from './convex-client';

/** Backend failures outside the ref's declared errors. */
export class ConfectClientError extends Schema.TaggedError<ConfectClientError>()(
  'ConfectClientError',
  { cause: Schema.Defect() }
) {}

/** One-shot mutations; schema violations are defects, while declared backend errors remain typed failures. */
export class ConfectClient extends Context.Service<
  ConfectClient,
  {
    readonly mutation: <Ref_ extends Ref.AnyPublicMutation>(
      ref: Ref_,
      args: Ref.Args<Ref_>
    ) => Effect.Effect<Ref.Returns<Ref_>, Ref.Error<Ref_> | ConfectClientError>;
  }
>()('frontend/modules/confect-client/ConfectClient') {
  static readonly layer = Layer.succeed(
    ConfectClient,
    ConfectClient.of({
      mutation: (ref, args) =>
        Ref.runWithCodec(
          ref,
          args,
          (functionReference, encodedArgs) =>
            getConvexClient().mutation(functionReference, encodedArgs as never),
          (cause) => new ConfectClientError({ cause })
        ).pipe(
          // A reply this build cannot read, or an undeclared failure, may mean the tab is outdated.
          Effect.tapError((error) =>
            Effect.sync(() =>
              AppUpdates.reportPossibleVersionSkew(
                error instanceof ConfectClientError ? error.cause : error
              )
            )
          ),
          Effect.catch((error) =>
            Schema.isSchemaError(error)
              ? Effect.die(error)
              : Effect.fail(error as Ref.Error<typeof ref> | ConfectClientError)
          )
        ),
    })
  );
}
