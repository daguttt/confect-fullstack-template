import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';
import * as Schedule from 'effect/Schedule';
import * as Str from 'effect/String';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import type * as HttpClientError from 'effect/http/HttpClientError';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';

import { ROUTE_CHUNKS_META_NAME } from './route-chunks-meta';

// Every failure is worth another try, a dropped request or a busy server, but
// a 404: a newer build removed the chunk, and the update watch offers it.
// Capped low, as a person opening a split view waits on it.
const untilRemoved = Schedule.min([
  Schedule.exponential('1 second'),
  Schedule.spaced('10 seconds'),
]).pipe(
  Schedule.setInputType<HttpClientError.HttpClientError>(),
  Schedule.while(({ input: { reason } }) => {
    const isRemoved =
      Predicate.isTagged(reason, 'StatusCodeError') &&
      reason.response.status === 404;
    return !isRemoved;
  })
);

// Each chunk's one run, by its path, shared by every caller on the page.
const fetches = new Map<string, Promise<void>>();

const fetchChunk = (path: string): Promise<void> => {
  const running = fetches.get(path);
  if (Predicate.isNotUndefined(running)) return running;
  const fetched = Effect.runPromise(
    HttpClient.get(path).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.arrayBuffer),
      Effect.retry(untilRemoved),
      Effect.ignore,
      Effect.provide(FetchHttpClient.layer)
    )
  );
  fetches.set(path, fetched);
  return fetched;
};

/**
 * Each route chunk `index.html` lists, with its route file under `src/routes/`.
 * A route file is listed once per chunk it was split into, as one with its own
 * `errorComponent` is.
 */
const listedChunks = () => {
  const listed = document
    .querySelector(`meta[name="${ROUTE_CHUNKS_META_NAME}"]`)
    ?.getAttribute('content');
  return (listed ?? '')
    .split(' ')
    .filter(Str.isNonEmpty)
    .map((entry) => {
      const [routeFile = '', path = ''] = entry.split('=');
      return { routeFile, path };
    });
};

/**
 * Fetches every route chunk `index.html` lists into the browser's HTTP cache,
 * trying each again until it arrives or the server no longer has it. An app
 * calls it once its first screen shows, then preloads its routes, whose
 * `import()` then reads the cache with no network. A background `import()`
 * would be worse: Chromium never retries a dynamic import that failed, so one
 * dropped request would break that view until a reload.
 */
export const fetchRouteChunks = (): Promise<void> =>
  Promise.all(listedChunks().map(({ path }) => fetchChunk(path))).then(
    () => undefined
  );

/**
 * Waits for the chunks of one split route, named by its file under
 * `src/routes/` without the extension, as `_authenticated/reports`; a split route
 * calls it in `beforeLoad`, so opening it before the background fetch ends
 * joins that fetch instead of importing over the network. It resolves once
 * each chunk is cached, or the server answered 404 because a newer build
 * removed it; the import then fails into the update prompt. A name the build
 * didn't list, as on a dev server, waits on nothing.
 */
export const fetchRouteChunk = (routeFile: string): Promise<void> =>
  Promise.all(
    listedChunks()
      .filter((chunk) => chunk.routeFile === routeFile)
      .map(({ path }) => fetchChunk(path))
  ).then(() => undefined);
