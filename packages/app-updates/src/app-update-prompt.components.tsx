import { useEffect, useEffectEvent } from 'react';

import { useAtom, useAtomValue } from '@effect/atom-react';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Str from 'effect/String';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';

import { toast } from '@repo/ui';

import {
  appUpdateAvailableAtom,
  offeringErrorScreensAtom,
} from './app-update-atoms';
import {
  APP_UPDATE_PROMPT_SHOWN_EVENT,
  type AutomaticReloadBlocker,
  reloadOntoNewBuild,
} from './app-update-events';
import {
  makeDeployedBuildIdFetcher,
  watchForAppUpdates,
} from './app-update-watch';
import { reloadWhenUnnoticed } from './automatic-reload';

const APP_UPDATE_TOAST_ID = 'app-update';

/** The prompt's sentence; error screens that offer the same reload say it too. */
export const appUpdateMessage = (appName: string) =>
  `A new version of ${appName} is available.`;

const showAppUpdateToast = (appName: string) => {
  toast(appUpdateMessage(appName), {
    id: APP_UPDATE_TOAST_ID,
    duration: Infinity,
    action: { label: 'Reload', onClick: () => reloadOntoNewBuild('toast') },
  });
  window.dispatchEvent(new Event(APP_UPDATE_PROMPT_SHOWN_EVENT));
};

/**
 * Offers a reload, in a toast and on error screens, once a newer build goes
 * live, and again on every lazy chunk that fails to load after that, except
 * while the page is hidden for a navigation (`pagehide` until `pageshow`).
 * Before then, a failed chunk only makes it check sooner. A blank or missing
 * `buildId`, as on a dev server, leaves it off. Renders nothing; mount it once,
 * beside the app's `<Toaster />`. The toast stays away while an error screen
 * offers the reload itself (`useErrorScreenUpdate`), and comes back after it.
 *
 * With `automaticReload`, the page also reloads onto the newer build by
 * itself when it goes to the background, when it comes back, and when the
 * browser restores it from the back/forward cache or loads it again from its
 * history, as Back does, unless `blocker` names something a reload would lose
 * (see `findReloadBlocker`). A page that reloads as it comes back shows no
 * toast. Off when left out.
 */
export function AppUpdatePrompt({
  appName,
  buildId,
  automaticReload,
}: {
  appName: string;
  buildId: string | undefined;
  automaticReload?: {
    readonly blocker: () => AutomaticReloadBlocker | null;
  };
}) {
  const [isUpdateAvailable, setIsUpdateAvailable] = useAtom(
    appUpdateAvailableAtom
  );
  const isOfferedOnErrorScreen = useAtomValue(offeringErrorScreensAtom) > 0;
  const isAutomatic = Predicate.isNotUndefined(automaticReload);
  const findBlocker = useEffectEvent(() => automaticReload?.blocker() ?? null);

  const showToast = useEffectEvent(() => {
    if (isOfferedOnErrorScreen) return;
    showAppUpdateToast(appName);
  });
  const restoreToast = useEffectEvent(() => {
    if (isUpdateAvailable) showToast();
  });

  useEffect(() => {
    if (!isOfferedOnErrorScreen) return;
    toast.dismiss(APP_UPDATE_TOAST_ID);
    return () => restoreToast();
  }, [isOfferedOnErrorScreen]);

  useEffect(() => {
    if (Predicate.isUndefined(buildId)) return;
    if (Str.isEmpty(buildId)) return;

    const interrupt = Effect.runCallback(
      Effect.gen(function* () {
        const showPrompt = () => {
          setIsUpdateAvailable(true);
          showToast();
        };
        const fetchBuildId = yield* makeDeployedBuildIdFetcher();
        const automatic = isAutomatic
          ? Option.some(
              yield* reloadWhenUnnoticed({
                buildId,
                blocker: findBlocker,
                showPrompt,
                fetchBuildId,
              })
            )
          : Option.none();
        return yield* watchForAppUpdates({
          buildId,
          fetchBuildId,
          onUpdateAvailable: (deployedBuildId) =>
            Option.match(automatic, {
              onNone: showPrompt,
              onSome: ({ onUpdateFound }) => onUpdateFound(deployedBuildId),
            }),
        });
      }).pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer))
    );

    return () => interrupt();
  }, [buildId, isAutomatic, setIsUpdateAvailable]);

  return null;
}
