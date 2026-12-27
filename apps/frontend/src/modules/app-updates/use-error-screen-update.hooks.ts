import { useConvex } from 'convex/react';

import * as AppUpdates from '@repo/app-updates';

import { env } from '#/env';

/**
 * For a route's error screen, which takes the place of the page that failed.
 * Once a newer build is live the page reloads onto it by itself, once, unless
 * a save is on its way or the layout around the screen holds typed text or an
 * open dialog. The screen offers `reload` whenever `isUpdateAvailable`, and
 * the update toast stays away meanwhile.
 */
export const useErrorScreenUpdate = () => {
  const convex = useConvex();
  return AppUpdates.useErrorScreenUpdate({
    buildId: env.VITE_BUILD_ID,
    blocker: () => AppUpdates.findReloadBlocker(convex),
  });
};
