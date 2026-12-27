import * as Clock from 'effect/Clock';
import * as Deferred from 'effect/Deferred';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as MutableRef from 'effect/MutableRef';
import * as Option from 'effect/Option';
import * as Queue from 'effect/Queue';
import * as Schedule from 'effect/Schedule';
import * as Stream from 'effect/Stream';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpClient from 'effect/http/HttpClient';
import * as HttpClientResponse from 'effect/http/HttpClientResponse';

import {
  VERSION_MANIFEST_FILE_NAME,
  VersionManifestSchema,
} from './version-manifest';
import {
  VERSION_SKEW_SUSPECTED_EVENT,
  isPossibleVersionSkew,
} from './version-skew';

/** The build the version manifest names now; a failed check counts as no news. */
export const fetchDeployedBuildId = HttpClient.get(
  `/${VERSION_MANIFEST_FILE_NAME}`
).pipe(
  Effect.flatMap(HttpClientResponse.filterStatusOk),
  Effect.flatMap(HttpClientResponse.schemaBodyJson(VersionManifestSchema)),
  Effect.map((manifest) => Option.some(manifest.buildId)),
  Effect.orElseSucceed(() => Option.none<string>()),
  Effect.provideService(FetchHttpClient.RequestInit, { cache: 'no-store' })
);

export type DeployedBuildIdCheckOptions = {
  /**
   * Reuses a recent result that finished within this window instead of issuing
   * another HTTP request. Concurrent callers always share an in-flight request.
   */
  readonly cooldownMs?: number;
  /**
   * When true, a recent failed check (`Option.none()`) does not satisfy the
   * cooldown, so a recovery event such as a trusted `online` retries at once.
   */
  readonly retryOnFailure?: boolean;
};

export type DeployedBuildIdFetcher = (
  options?: DeployedBuildIdCheckOptions
) => Effect.Effect<Option.Option<string>, never, HttpClient.HttpClient>;

const POLL_INTERVAL = '1 minute';
const SKEW_RECHECK_INTERVAL = '10 seconds';
const SKEW_RECHECKS = 18;
const SKEW_RECHECK_WINDOW = '3 minutes';
const WATCH_CHECK_COOLDOWN_MS = Duration.toMillis(Duration.seconds(5));
/** How long a manifest request may hang before timing out and clearing in-flight state. */
const MANIFEST_REQUEST_TIMEOUT = Duration.seconds(3);

/**
 * Creates a scoped manifest fetcher shared by `reloadWhenUnnoticed` and
 * `watchForAppUpdates`: concurrent callers await the same in-flight HTTP
 * request (bounded by `MANIFEST_REQUEST_TIMEOUT`), and callers that pass
 * `cooldownMs` reuse a recent result instead of issuing back-to-back duplicate
 * fetches when wake events arrive in a burst.
 */
export const makeDeployedBuildIdFetcher = Effect.fnUntraced(function* () {
  const scope = yield* Effect.scope;
  const inFlight = MutableRef.make<
    Option.Option<Deferred.Deferred<Option.Option<string>>>
  >(Option.none());
  const lastCheck = MutableRef.make<
    Option.Option<{
      readonly result: Option.Option<string>;
      readonly completedAt: number;
    }>
  >(Option.none());

  const fetch: DeployedBuildIdFetcher = Effect.fnUntraced(function* (
    options?: DeployedBuildIdCheckOptions
  ) {
    const active = MutableRef.get(inFlight);
    if (Option.isSome(active)) return yield* Deferred.await(active.value);

    const cooldownMs = options?.cooldownMs ?? 0;
    if (cooldownMs > 0) {
      const previous = MutableRef.get(lastCheck);
      if (Option.isSome(previous)) {
        const now = yield* Clock.currentTimeMillis;
        const isWithinCooldown = now - previous.value.completedAt < cooldownMs;
        const isReusable =
          Option.isSome(previous.value.result) ||
          options?.retryOnFailure !== true;
        const canReusePrevious = isWithinCooldown && isReusable;
        if (canReusePrevious) return previous.value.result;
      }
    }

    const deferred = Deferred.makeUnsafe<Option.Option<string>>();
    MutableRef.set(inFlight, Option.some(deferred));
    yield* fetchDeployedBuildId.pipe(
      Effect.timeoutOption(MANIFEST_REQUEST_TIMEOUT),
      Effect.map(Option.flatten),
      Effect.zipWith(Clock.currentTimeMillis, (result, completedAt) => ({
        result,
        completedAt,
      })),
      Effect.tap(({ result, completedAt }) =>
        Effect.sync(() => {
          MutableRef.set(lastCheck, Option.some({ result, completedAt }));
          MutableRef.set(inFlight, Option.none());
        })
      ),
      Effect.tap(({ result }) => Deferred.succeed(deferred, result)),
      Effect.onInterrupt(() =>
        Effect.sync(() => {
          const current = MutableRef.get(inFlight);
          const isStillActive =
            Option.isSome(current) && current.value === deferred;
          if (isStillActive) MutableRef.set(inFlight, Option.none());
          Deferred.doneUnsafe(deferred, Effect.succeedNone);
        })
      ),
      Effect.forkIn(scope, { startImmediately: true })
    );
    return yield* Deferred.await(deferred);
  });

  return fetch;
});

/**
 * Calls `onUpdateAvailable` with the build the manifest names once a newer
 * build goes live, then again on every lazy chunk that fails to load, until
 * interrupted. It stops checking for a newer build after the first call. It
 * cancels every `vite:preloadError`, so TanStack Router's lazy route component
 * never reloads the page by itself.
 * Before a newer build is known, a failed chunk only starts a few minutes of
 * frequent checks, like a backend call an outdated tab could have failed,
 * reported or left unhandled: the browser also aborts a chunk when the page
 * goes away, and so does a dropped request. A chunk that fails between
 * `pagehide` and `pageshow` counts for nothing, even once a newer build is
 * known.
 */
export const watchForAppUpdates = Effect.fn('watchForAppUpdates')(function* ({
  buildId,
  onUpdateAvailable,
  fetchBuildId,
}: {
  buildId: string;
  onUpdateAvailable: (deployedBuildId: string) => void;
  fetchBuildId: DeployedBuildIdFetcher;
}) {
  const listenOnWindow = (type: string, listener: (event: Event) => void) =>
    Effect.acquireRelease(
      Effect.sync(() => window.addEventListener(type, listener)),
      () => Effect.sync(() => window.removeEventListener(type, listener))
    );

  // Safari on iOS fires `pagehide`, never `beforeunload`, on a reload or a
  // `location.assign`. Coming back from the back/forward cache revives the page.
  const isPageHidden = MutableRef.make(false);
  yield* listenOnWindow('pagehide', () => MutableRef.set(isPageHidden, true));
  yield* listenOnWindow('pageshow', () => MutableRef.set(isPageHidden, false));

  const newerBuildLive = MutableRef.make(Option.none<string>());
  const chunkLoadFailures = yield* Queue.unbounded<void>();
  yield* listenOnWindow('vite:preloadError', (event) => {
    event.preventDefault();
    if (MutableRef.get(isPageHidden)) return;
    const newerBuild = MutableRef.get(newerBuildLive);
    if (Option.isSome(newerBuild)) return onUpdateAvailable(newerBuild.value);
    Queue.offerUnsafe(chunkLoadFailures, undefined);
  });

  // Checks at once, then often for a few minutes: `convex deploy` pushes the
  // new functions, and Vercel the new chunks, before Vercel publishes the
  // manifest that names their build.
  const skewChecks = Stream.mergeAll(
    [
      Stream.fromEventListener(window, VERSION_SKEW_SUSPECTED_EVENT),
      Stream.fromEventListener<PromiseRejectionEvent>(
        window,
        'unhandledrejection'
      ).pipe(Stream.filter((event) => isPossibleVersionSkew(event.reason))),
      Stream.fromQueue(chunkLoadFailures),
    ],
    { concurrency: 'unbounded' }
  ).pipe(
    Stream.rechunk(1),
    // A suspicion while a run is going adds nothing.
    Stream.throttle({
      cost: (suspicions) => suspicions.length,
      units: 1,
      duration: SKEW_RECHECK_WINDOW,
      strategy: 'enforce',
    }),
    // Unbounded so the throttle sees each suspicion as it arrives, not once the run ends.
    Stream.flatMap(
      () =>
        Stream.concat(
          Stream.succeed(undefined),
          Stream.fromSchedule(Schedule.spaced(SKEW_RECHECK_INTERVAL)).pipe(
            Stream.take(SKEW_RECHECKS)
          )
        ),
      { concurrency: 'unbounded' }
    )
  );
  // A hidden tab skips every check; turning visible starts one. Synthetic
  // `online` events (such as `reconnectOnWake`'s) are ignored so waking does
  // not pile extra manifest requests on top of `visibilitychange` and `focus`.
  const checkRequests = Stream.mergeAll(
    [
      Stream.fromSchedule(Schedule.spaced(POLL_INTERVAL)).pipe(
        Stream.as('routine' as const)
      ),
      Stream.fromEventListener(document, 'visibilitychange').pipe(
        Stream.as('routine' as const)
      ),
      Stream.fromEventListener(window, 'focus').pipe(
        Stream.as('routine' as const)
      ),
      Stream.fromEventListener<Event>(window, 'online').pipe(
        Stream.filter((event) => event.isTrusted),
        Stream.as('online' as const)
      ),
      skewChecks.pipe(Stream.as('skew' as const)),
    ],
    { concurrency: 'unbounded' }
  ).pipe(Stream.filter(() => document.visibilityState === 'visible'));
  const newerBuildDeployed = checkRequests.pipe(
    Stream.mapEffect((trigger) => {
      if (trigger === 'skew') return fetchBuildId();
      if (trigger === 'online')
        return fetchBuildId({
          cooldownMs: WATCH_CHECK_COOLDOWN_MS,
          retryOnFailure: true,
        });
      return fetchBuildId({ cooldownMs: WATCH_CHECK_COOLDOWN_MS });
    }),
    Stream.map(
      Option.filter((deployedBuildId: string) => deployedBuildId !== buildId)
    ),
    Stream.filter(Option.isSome),
    Stream.map((deployed) => deployed.value),
    Stream.runHead,
    Effect.andThen((deployed) =>
      Effect.sync(() => {
        MutableRef.set(newerBuildLive, deployed);
        if (Option.isSome(deployed)) onUpdateAvailable(deployed.value);
      })
    )
  );

  yield* newerBuildDeployed;
  return yield* Effect.never;
}, Effect.scoped);
