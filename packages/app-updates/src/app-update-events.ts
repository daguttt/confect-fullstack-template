// What the reload prompt tells the page about itself, as `window` events, so an
// app can count how often a newer build is offered and taken without this
// package knowing who listens.

/** Fired on `window` each time the reload prompt shows. */
export const APP_UPDATE_PROMPT_SHOWN_EVENT = 'app-updates:prompt-shown';

/** Fired on `window` right before the page reloads onto a newer build because the person asked. */
export const APP_UPDATE_RELOAD_EVENT = 'app-updates:reload';

/** Fired on `window` right before the page reloads onto a newer build by itself. */
export const APP_UPDATE_AUTOMATIC_RELOAD_EVENT = 'app-updates:automatic-reload';

/**
 * Fired on `window` when the page, back on screen or restored from the
 * back/forward cache, checks the version manifest to decide whether to reload
 * by itself. It comes before the app's own listeners hear the page turn
 * visible or come back, so they can wait for
 * `APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT`, which always follows unless the
 * page hides again first.
 */
export const APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT =
  'app-updates:automatic-reload-checking';

/** Fired on `window` when that check decides: `isReloading` says whether the page is leaving. */
export const APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT =
  'app-updates:automatic-reload-decided';

export type AutomaticReloadDecidedDetail = {
  readonly isReloading: boolean;
};

/**
 * Fired on `window` when the page cancels a reload of its own that never got
 * under way: one started on screen still pending after ten seconds, or any
 * still pending as the page comes back on screen, where it decides afresh.
 */
export const APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT =
  'app-updates:automatic-reload-cancelled';

/** Fired on `window` when the page could have reloaded by itself but didn't. */
export const APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT =
  'app-updates:automatic-reload-skipped';

/** Where the person took the reload: the prompt's toast or an error screen. */
export type AppUpdateReloadSource = 'toast' | 'errorScreen';

export type AppUpdateReloadDetail = {
  readonly source: AppUpdateReloadSource;
};

/**
 * The moment the page reloads by itself: it went to the background, it came
 * back, the browser restored it from the back/forward cache, or an error
 * screen took the page's place (`useErrorScreenUpdate`).
 */
export const AUTOMATIC_RELOAD_TRIGGERS = [
  'background',
  'wake',
  'restored',
  'errorScreen',
] as const;

export type AutomaticReloadTrigger = (typeof AUTOMATIC_RELOAD_TRIGGERS)[number];

/**
 * What a reload would lose right now, as the app tells it: a save still on
 * its way, something typed or picked and not saved, or a dialog or sheet open
 * over the screen.
 */
export type AutomaticReloadBlocker = 'saving' | 'unsaved_input' | 'dialog_open';

/**
 * Why the page stayed: a reload would lose something; the version manifest
 * didn't confirm a newer build right then (the network is down, or it names
 * this build again); this tab already reloaded by itself onto the build the
 * manifest names and still loaded an older one; or the tab can't remember
 * whether it did, because `sessionStorage` is blocked.
 */
export type AutomaticReloadSkipReason =
  | AutomaticReloadBlocker
  | 'unconfirmed'
  | 'already_reloaded'
  | 'no_session_storage';

export type AutomaticReloadDetail = {
  readonly trigger: AutomaticReloadTrigger;
};

export type AutomaticReloadSkippedDetail = {
  readonly trigger: AutomaticReloadTrigger;
  readonly reason: AutomaticReloadSkipReason;
};

/** Reloads the page onto the newer build, announcing it first. */
export const reloadOntoNewBuild = (source: AppUpdateReloadSource) => {
  window.dispatchEvent(
    new CustomEvent<AppUpdateReloadDetail>(APP_UPDATE_RELOAD_EVENT, {
      detail: { source },
    })
  );
  window.location.reload();
};
