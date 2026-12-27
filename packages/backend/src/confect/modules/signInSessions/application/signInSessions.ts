import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Match from 'effect/Match';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import * as Domain from '../domain';

/** WorkOS could not be reached or answered with something that is not JSON. */
export class WorkOSUnreachableError extends Schema.TaggedError<WorkOSUnreachableError>()(
  'SignInSessions/WorkOSUnreachableError',
  { reason: Schema.String }
) {}

/** The statuses `@workos-inc/authkit-js` 0.20.5 retries a renewal on. */
const AUTHKIT_RETRIED_STATUSES: ReadonlySet<number> = new Set([
  408, 429, 500, 502, 503, 504,
]);

/** Calls WorkOS's authenticate endpoint as this backend, with its API key. */
export class WorkOSAuthentication extends Context.Service<
  WorkOSAuthentication,
  {
    readonly authenticate: (
      body: Readonly<Record<string, unknown>>
    ) => Effect.Effect<Domain.WorkOSReply, WorkOSUnreachableError>;
  }
>()(
  '@repo/backend/confect/modules/signInSessions/application/WorkOSAuthentication'
) {}

/**
 * Answers AuthKit's authenticate call on the app's own host. A sign-in's code
 * exchange and every renewal go to WorkOS from here, and the refresh token
 * moves only between WorkOS and the HttpOnly cookie.
 */
export class SignInSessions extends Context.Service<SignInSessions>()(
  '@repo/backend/confect/modules/signInSessions/application/SignInSessions',
  {
    make: Effect.gen(function* () {
      const workOS = yield* WorkOSAuthentication;

      /**
       * Strips the refresh token from WorkOS's reply. A success sets it on the
       * cookie; otherwise the cookie gets `onFailure`.
       */
      const replied = (
        reply: Domain.WorkOSReply,
        onFailure: Domain.RefreshTokenChange
      ): Domain.AuthenticateOutcome => {
        const { refresh_token: refreshToken, ...body } = reply.body;
        const succeeded =
          reply.status === 200 && Predicate.isString(refreshToken);
        return {
          _tag: 'WorkOSReplied',
          status: reply.status,
          body,
          refreshToken: succeeded ? { _tag: 'Set', refreshToken } : onFailure,
        };
      };

      const authenticate = Effect.fn('SignInSessions.authenticate')(function* (
        dto: typeof Domain.AuthenticateDtoSchema.Type,
        cookieRefreshToken: string | undefined
      ) {
        return yield* Match.value(dto).pipe(
          Match.discriminatorsExhaustive('grant_type')({
            authorization_code: (exchange) =>
              workOS.authenticate(exchange).pipe(
                // A failed exchange leaves any earlier session's cookie alone.
                Effect.map((reply) => replied(reply, { _tag: 'Keep' }))
              ),
            refresh_token: (renewal) =>
              Predicate.isUndefined(cookieRefreshToken)
                ? Effect.succeed<Domain.AuthenticateOutcome>({
                    _tag: 'NoRefreshToken',
                  })
                : workOS
                    .authenticate({
                      ...renewal,
                      refresh_token: cookieRefreshToken,
                    })
                    .pipe(
                      Effect.map((reply) => {
                        // AuthKit retries these; any other refusal means the token is dead,
                        // so the cookie and AuthKit agree the session is over.
                        const isRetryable = AUTHKIT_RETRIED_STATUSES.has(
                          reply.status
                        );
                        return replied(
                          reply,
                          isRetryable ? { _tag: 'Keep' } : { _tag: 'Clear' }
                        );
                      })
                    ),
          }),
          Effect.catchTag('SignInSessions/WorkOSUnreachableError', () =>
            Effect.succeed<Domain.AuthenticateOutcome>({
              _tag: 'WorkOSUnreachable',
            })
          )
        );
      });

      return { authenticate } as const;
    }),
  }
) {
  static readonly layer: Layer.Layer<
    SignInSessions,
    never,
    WorkOSAuthentication
  > = Layer.effect(this, this.make);
}
