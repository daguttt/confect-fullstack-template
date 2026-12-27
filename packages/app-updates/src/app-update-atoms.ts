import { Atom } from 'effect/reactivity';

/** Set once a newer build is live or a route chunk failed to load; stays set until the page reloads. */
export const appUpdateAvailableAtom = Atom.make(false).pipe(
  Atom.keepAlive,
  Atom.withLabel('appUpdateAvailable')
);

/** How many error screens on show offer the newer build themselves (see `useErrorScreenUpdate`); the toast stays away while any does. */
export const offeringErrorScreensAtom = Atom.make(0).pipe(
  Atom.keepAlive,
  Atom.withLabel('offeringErrorScreens')
);
