import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as FiberHandle from 'effect/FiberHandle';
import * as MutableRef from 'effect/MutableRef';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Result from 'effect/Result';
import * as Schema from 'effect/Schema';
import type * as HttpClient from 'effect/http/HttpClient';

import {
  APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT,
  type AutomaticReloadBlocker,
  type AutomaticReloadDecidedDetail,
  type AutomaticReloadDetail,
  type AutomaticReloadSkipReason,
  type AutomaticReloadSkippedDetail,
  type AutomaticReloadTrigger,
} from './app-update-events';
import type { DeployedBuildIdFetcher } from './app-update-watch';

/** This tab's record of every build it reloaded onto by itself. */
const AUTOMATIC_RELOAD_KEY = 'app-updates:automatic-reload';

const ReloadedOntoSchema = Schema.fromJsonString(Schema.Array(Schema.String));

/**
 * How many reloads one page starts onto the same build: the first, and one
 * more when the page is still here as it comes back, the browser having held
 * the first back or dropped it.
 */
const ATTEMPTS_PER_BUILD = 2;

/**
 * How long a page that reloaded while visible ignores taps and keys before it
 * cancels the reload and takes them again.
 */
const LEAVING_GRACE = Duration.seconds(10);

/** What a page ignores once it has started to reload while someone may be looking. */
const INPUT_EVENTS = ['pointerdown', 'touchstart', 'click', 'keydown'] as const;

const ignoreInput = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/**
 * Ignores taps and keys while a page someone may be looking at reloads, so none
 * starts work the next page never sends. A page still here after
 * `LEAVING_GRACE` cancels the reload, so it can't cut off a save started once
 * taps work again, and runs `onStayed`.
 */
export const ignoreInputWhileLeaving = (onStayed: () => void) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      for (const type of INPUT_EVENTS)
        window.addEventListener(type, ignoreInput, true);
    }),
    () =>
      Effect.sync(() => {
        for (const type of INPUT_EVENTS)
          window.removeEventListener(type, ignoreInput, true);
      })
  ).pipe(
    Effect.andThen(Effect.sleep(LEAVING_GRACE)),
    Effect.andThen(
      Effect.sync(() => {
        window.stop();
        onStayed();
      })
    ),
    Effect.scoped
  );

/**
 * Reloads the page onto a newer build at a moment the person won't notice.
 * When the page comes back on screen, is restored from the back/forward cache
 * or loads from its history (Back, Forward, a restored tab, which may be the
 * old build out of the HTTP cache), it checks the version manifest itself; when
 * it goes to the background with a newer build known, it checks again. It
 * reloads when the manifest names a build other than `buildId` and `blocker`
 * names nothing a reload would lose; otherwise it stays until the next of
 * those moments. A tab reloads by itself at most once onto each deployed
 * build: a page that loaded after doing so and is still older stays. Every
 * reload, skip and decision is announced on `window`.
 *
 * `showPrompt` offers the reload instead whenever the page stays on an old
 * build. Returns `onUpdateFound`, for the update watch to call with the build
 * the manifest names: a hidden page reloads at once, a page checking on its
 * own offers the reload only once it decides to stay, and a leaving page
 * never does.
 */
export const reloadWhenUnnoticed = Effect.fnUntraced(function* ({
  buildId,
  blocker,
  showPrompt,
  fetchBuildId,
}: {
  buildId: string;
  blocker: () => AutomaticReloadBlocker | null;
  showPrompt: () => void;
  fetchBuildId: DeployedBuildIdFetcher;
}) {
  const listenOnWindow = (type: string, listener: (event: Event) => void) =>
    // Capturing on `window`, so a check started as the page comes back comes
    // before the app's own listeners, such as the one that reconnects Convex.
    Effect.acquireRelease(
      Effect.sync(() => window.addEventListener(type, listener, true)),
      () => Effect.sync(() => window.removeEventListener(type, listener, true))
    );
  // A new attempt takes the place of one still checking the manifest.
  const runAttempt = yield* FiberHandle.makeRuntime<HttpClient.HttpClient>();
  const runGrace = yield* FiberHandle.makeRuntime<never>();

  // Read at each attempt, as another page in this tab (one this page came
  // back to from the back/forward cache) may have written since.
  const readReloadedOnto = () =>
    Result.try(() =>
      Option.getOrElse(
        Schema.decodeUnknownOption(ReloadedOntoSchema)(
          sessionStorage.getItem(AUTOMATIC_RELOAD_KEY)
        ),
        (): ReadonlyArray<string> => []
      )
    );
  // This page's own attempts, which its record of the tab also holds: one
  // whose reload never left may still try again.
  const attemptsHere = MutableRef.make<ReadonlyArray<string>>([]);
  const newerBuild = MutableRef.make(Option.none<string>());
  // From `pagehide` until `pageshow`: leaving, or held in the back/forward cache.
  const isAfterPageHide = MutableRef.make(false);
  // Whether this time on screen has had its check; a restore fires both
  // `visibilitychange` and `pageshow`, in either order.
  const hasCheckedSinceShown = MutableRef.make(false);
  const isChecking = MutableRef.make(false);
  const isLeaving = MutableRef.make(false);
  // Whether the update watch found the newer build while a check was out.
  const isPromptHeld = MutableRef.make(false);

  const announceSkip = (
    trigger: AutomaticReloadTrigger,
    reason: AutomaticReloadSkipReason
  ) =>
    window.dispatchEvent(
      new CustomEvent<AutomaticReloadSkippedDetail>(
        APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT,
        { detail: { trigger, reason } }
      )
    );

  const isStillTheMoment = (trigger: AutomaticReloadTrigger) =>
    trigger === 'background'
      ? document.visibilityState === 'hidden' &&
        !MutableRef.get(isAfterPageHide)
      : document.visibilityState === 'visible';

  /** Reloads onto `deployedBuildId` unless something holds it; says whether the page is leaving. */
  const reload = (
    trigger: AutomaticReloadTrigger,
    deployedBuildId: string
  ): boolean => {
    // A check that answers after another one started the reload.
    if (MutableRef.get(isLeaving)) return true;
    const triesHere = MutableRef.get(attemptsHere).filter(
      (each) => each === deployedBuildId
    ).length;
    const reloadedOnto = readReloadedOnto();
    const reason = Result.match(reloadedOnto, {
      onFailure: (): AutomaticReloadSkipReason => 'no_session_storage',
      onSuccess: (reloaded) => {
        const isTriedElsewhere =
          reloaded.includes(deployedBuildId) && triesHere === 0;
        const isTriedEnough =
          isTriedElsewhere || triesHere >= ATTEMPTS_PER_BUILD;
        return isTriedEnough ? 'already_reloaded' : blocker();
      },
    });
    if (Predicate.isNotNull(reason)) {
      announceSkip(trigger, reason);
      return false;
    }
    const remembered = [
      ...new Set([
        ...Result.getOrElse(reloadedOnto, () => []),
        deployedBuildId,
      ]),
    ];
    const isRemembered = Result.isSuccess(
      Result.try(() =>
        sessionStorage.setItem(
          AUTOMATIC_RELOAD_KEY,
          Schema.encodeSync(ReloadedOntoSchema)(remembered)
        )
      )
    );
    if (!isRemembered) {
      announceSkip(trigger, 'no_session_storage');
      return false;
    }

    MutableRef.set(attemptsHere, [
      ...MutableRef.get(attemptsHere),
      deployedBuildId,
    ]);
    MutableRef.set(isLeaving, true);
    // A hidden page takes no input; one shown may get a tap before it goes.
    if (trigger !== 'background')
      runGrace(
        ignoreInputWhileLeaving(() => {
          MutableRef.set(isLeaving, false);
          window.dispatchEvent(
            new Event(APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT)
          );
          showPrompt();
        })
      );
    window.dispatchEvent(
      new CustomEvent<AutomaticReloadDetail>(
        APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
        { detail: { trigger } }
      )
    );
    window.location.reload();
    return true;
  };

  /**
   * Checks the manifest, then reloads onto the build it names when that is
   * not this one, unless the moment passed meanwhile. In the background only
   * a page that knows of a newer build checks, and a held reload counts as a
   * skip only once a newer build is known. With `tellsApp`, the check is
   * announced and always ends in `APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT`.
   */
  const check = (trigger: AutomaticReloadTrigger, tellsApp: boolean) => {
    if (MutableRef.get(isLeaving)) return;
    if (!isStillTheMoment(trigger)) return;
    const isNewerBuildKnown = Option.isSome(MutableRef.get(newerBuild));
    const isNothingToDo = trigger === 'background' && !isNewerBuildKnown;
    if (isNothingToDo) return;
    // Known to be held already: the app's own wake listeners needn't wait.
    const knownReason = isNewerBuildKnown ? blocker() : null;
    if (Predicate.isNotNull(knownReason))
      return announceSkip(trigger, knownReason);

    // `isNewlyFound`: this check found the newer build before the watch did.
    const decide = (isReloading: boolean, isNewlyFound = false) => {
      MutableRef.set(isChecking, false);
      const isPromptDue =
        !isReloading &&
        (MutableRef.getAndSet(isPromptHeld, false) || isNewlyFound);
      if (isPromptDue) showPrompt();
      if (!tellsApp) return;
      window.dispatchEvent(
        new CustomEvent<AutomaticReloadDecidedDetail>(
          APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
          { detail: { isReloading } }
        )
      );
    };
    MutableRef.set(isChecking, true);
    if (tellsApp)
      window.dispatchEvent(
        new Event(APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT)
      );
    runAttempt(
      fetchBuildId().pipe(
        Effect.map((deployed) => {
          const deployedBuildId = Option.getOrNull(deployed);
          const isNewer =
            Predicate.isNotNull(deployedBuildId) && deployedBuildId !== buildId;
          const isNewlyFound =
            isNewer && Option.isNone(MutableRef.get(newerBuild));
          if (isNewer) MutableRef.set(newerBuild, Option.some(deployedBuildId));
          // Hidden again before the answer: it now counts as the background.
          if (!isStillTheMoment(trigger)) {
            const isLeavingNow =
              isNewer &&
              isStillTheMoment('background') &&
              reload('background', deployedBuildId);
            return decide(isLeavingNow, isNewlyFound);
          }
          if (isNewer)
            return decide(reload(trigger, deployedBuildId), isNewlyFound);
          // Down, or rolled back to the build this page runs.
          if (Option.isSome(MutableRef.get(newerBuild)))
            announceSkip(trigger, 'unconfirmed');
          // Rolled back: this page is current, so it offers nothing.
          const isCurrent = deployedBuildId === buildId;
          if (isCurrent) MutableRef.set(isPromptHeld, false);
          return decide(false);
        })
      )
    );
  };

  const onShown = (trigger: AutomaticReloadTrigger, tellsApp = true) => {
    if (document.visibilityState !== 'visible') return;
    if (MutableRef.get(hasCheckedSinceShown)) return;
    MutableRef.set(hasCheckedSinceShown, true);
    check(trigger, tellsApp);
  };

  yield* listenOnWindow('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // Still here after starting a reload: the browser held it back or
      // dropped it. Cancel it, so it can't cut off a save started from now
      // on, and decide afresh; the check is announced first, so the app's
      // wake listeners still wait for its decision.
      const wasLeaving = MutableRef.get(isLeaving);
      if (wasLeaving) {
        window.stop();
        // Ends the input block and its timer.
        runGrace(Effect.void);
        MutableRef.set(isLeaving, false);
      }
      onShown(MutableRef.get(isAfterPageHide) ? 'restored' : 'wake');
      if (!wasLeaving) return;
      // The reload stood in for the prompt; it is due again if the page stays.
      const isCheckOut = MutableRef.get(isChecking);
      if (isCheckOut) MutableRef.set(isPromptHeld, true);
      const hasStayed = !isCheckOut && !MutableRef.get(isLeaving);
      if (hasStayed) showPrompt();
      window.dispatchEvent(
        new Event(APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT)
      );
      return;
    }
    MutableRef.set(hasCheckedSinceShown, false);
    // A page that is navigating away, or entering the back/forward cache,
    // has fired `pagehide` already; a reload would undo the navigation.
    check('background', false);
  });
  yield* listenOnWindow('pagehide', () => {
    MutableRef.set(isAfterPageHide, true);
    MutableRef.set(hasCheckedSinceShown, false);
  });
  yield* listenOnWindow('pageshow', (event) => {
    MutableRef.set(isAfterPageHide, false);
    const isRestored =
      Predicate.hasProperty(event, 'persisted') && event.persisted === true;
    if (isRestored) onShown('restored');
  });

  const isHistoryLoad = performance
    .getEntriesByType('navigation')
    .some(
      (entry) =>
        Predicate.hasProperty(entry, 'type') && entry.type === 'back_forward'
    );
  // Not a wake, so the app's own listeners aren't told.
  if (isHistoryLoad) onShown('restored', false);

  return {
    onUpdateFound: (deployedBuildId: string) => {
      if (MutableRef.get(isLeaving)) return;
      const isFirst = Option.isNone(MutableRef.get(newerBuild));
      if (isFirst) MutableRef.set(newerBuild, Option.some(deployedBuildId));
      // A check still out on screen decides, and offers the reload if it stays.
      const isDecidingOnScreen =
        MutableRef.get(isChecking) && document.visibilityState === 'visible';
      if (isDecidingOnScreen) return MutableRef.set(isPromptHeld, true);
      // Found by a check still out when the page hid.
      const isLeavingHere =
        isFirst &&
        isStillTheMoment('background') &&
        reload('background', deployedBuildId);
      if (!isLeavingHere) showPrompt();
    },
  };
});
