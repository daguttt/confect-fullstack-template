import { useAtomValue } from '@effect/atom-react';

import { appUpdateAvailableAtom } from './app-update-atoms';

/** Lets an error screen offer a reload instead of a retry that would fail the same way. */
export const useIsAppUpdateAvailable = () =>
  useAtomValue(appUpdateAvailableAtom);
