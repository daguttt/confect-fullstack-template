import { useEffect, useEffectEvent } from 'react';

import { useAtomSet } from '@effect/atom-react';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';
import * as Result from 'effect/Result';

import { offeringErrorScreensAtom } from './app-update-atoms';
import {
  APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
  type AutomaticReloadBlocker,
  type AutomaticReloadDetail,
  reloadOntoNewBuild,
} from './app-update-events';
import { ignoreInputWhileLeaving } from './automatic-reload';
import { RELOADED_FROM_KEY } from './reloaded-from-key';
import { useIsAppUpdateAvailable } from './use-is-app-update-available.hooks';

/**
 * Whether this tab may still reload away from `buildId` by itself, recording
 * that it did: once per build, and never when `sessionStorage` is blocked.
 */
const claimReloadFrom = (buildId: string): boolean =>
  Result.getOrElse(
    Result.try(() => {
      const key = `${RELOADED_FROM_KEY}:${buildId}`;
      if (Predicate.isNotNull(sessionStorage.getItem(key))) return false;
      sessionStorage.setItem(key, '1');
      return true;
    }),
    () => false
  );

/**
 * For an error screen that takes the place of a page this build can no longer
 * show, as when a deploy removed its chunk. Once a newer build is live, the
 * page reloads onto it by itself, unless `blocker` names something a reload
 * would lose (see `findReloadBlocker`) or this tab already reloaded away from
 * `buildId` and still runs it. Taps and keys do nothing while it leaves, and a
 * reload that hasn't arrived after ten seconds is cancelled. The screen shows
 * the offer, with `reload` on its one button, whenever `isUpdateAvailable`; the
 * prompt's toast stays away while the screen is up.
 */
export function useErrorScreenUpdate({
  buildId,
  blocker,
}: {
  buildId: string | undefined;
  blocker: () => AutomaticReloadBlocker | null;
}) {
  const isUpdateAvailable = useIsAppUpdateAvailable();
  const setOfferingScreens = useAtomSet(offeringErrorScreensAtom);
  const findBlocker = useEffectEvent(blocker);

  useEffect(() => {
    setOfferingScreens((count) => count + 1);
    return () => setOfferingScreens((count) => count - 1);
  }, [setOfferingScreens]);

  useEffect(() => {
    if (!isUpdateAvailable) return;
    if (Predicate.isUndefined(buildId)) return;
    if (Predicate.isNotNull(findBlocker())) return;
    if (!claimReloadFrom(buildId)) return;
    // Outlives this screen: the reload does too, if the person goes Back.
    Effect.runFork(
      ignoreInputWhileLeaving(() =>
        window.dispatchEvent(
          new Event(APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT)
        )
      )
    );
    window.dispatchEvent(
      new CustomEvent<AutomaticReloadDetail>(
        APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
        { detail: { trigger: 'errorScreen' } }
      )
    );
    window.location.reload();
  }, [isUpdateAvailable, buildId]);

  return {
    isUpdateAvailable,
    reload: () => reloadOntoNewBuild('errorScreen'),
  };
}
