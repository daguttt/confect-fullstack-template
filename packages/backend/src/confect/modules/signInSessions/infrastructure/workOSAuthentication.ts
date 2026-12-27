import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';

import { env } from '#convex/_generated/server';

import * as Application from '../application';

const WORKOS_AUTHENTICATE_URL =
  'https://api.workos.com/user_management/authenticate';

/** Gives up before Convex's HTTP action limit, so AuthKit sees a retryable 502. */
const AUTHENTICATE_TIMEOUT = '15 seconds';

const ReplyBodySchema = Schema.Record(Schema.String, Schema.Unknown);

/** Posts to WorkOS as a confidential client, with the deployment's API key. */
export const workOSAuthenticationLayer = Layer.effect(
  Application.WorkOSAuthentication,
  Effect.gen(function* () {
    const httpClient = yield* HttpClient.HttpClient;

    return Application.WorkOSAuthentication.of({
      authenticate: (body) =>
        HttpClientRequest.post(WORKOS_AUTHENTICATE_URL).pipe(
          HttpClientRequest.acceptJson,
          HttpClientRequest.bodyJsonUnsafe({
            ...body,
            client_secret: env.WORKOS_API_KEY,
          }),
          httpClient.execute,
          Effect.flatMap((response) =>
            response.json.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(ReplyBodySchema)),
              // An error page that is not JSON still answers with WorkOS's status.
              Effect.catch((error) =>
                response.status >= 400 ? Effect.succeed({}) : Effect.fail(error)
              ),
              Effect.map((replyBody) => ({
                status: response.status,
                body: replyBody,
              }))
            )
          ),
          Effect.timeout(AUTHENTICATE_TIMEOUT),
          Effect.mapError(
            (error) =>
              new Application.WorkOSUnreachableError({ reason: error._tag })
          )
        ),
    });
  })
).pipe(Layer.provide(FetchHttpClient.layer));
