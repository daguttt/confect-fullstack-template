// The prompt's automatic reload, through `AppUpdatePrompt`: only `fetch`,
// `location.reload` and the page's visibility are stubbed.
import { RegistryProvider } from '@effect/atom-react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import * as Predicate from 'effect/Predicate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@repo/ui';
import { installToasterCleanup } from '@repo/ui/testing';

import {
  APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
  APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT,
  AppUpdatePrompt,
  type AutomaticReloadBlocker,
  type AutomaticReloadDetail,
  type AutomaticReloadSkippedDetail,
} from './index';

const CURRENT_BUILD_ID = 'build-current';
const UPDATE_MESSAGE = 'A new version of Acme is available.';

/** The build `/version.json` names; `null` answers as if the network were down. */
let deployedBuildId: string | null = 'build-next';
// Effect's fetch client keeps the first stub, so each test varies `deployedBuildId`.
const fetchMock = vi.fn<typeof fetch>(async () => {
  if (Predicate.isNull(deployedBuildId)) throw new TypeError('Failed to fetch');
  return Response.json({ buildId: deployedBuildId });
});
vi.stubGlobal('fetch', fetchMock);

let visibility: DocumentVisibilityState = 'visible';
const reload = vi.fn();
let blocker: AutomaticReloadBlocker | null = null;

/** Lets the watch start or a check's fetch settle, and Sonner publish. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(100));

const turn = async (state: DocumentVisibilityState) => {
  visibility = state;
  fireEvent(document, new Event('visibilitychange', { bubbles: true }));
  await settle();
};

const renderPrompt = async ({
  isAutomatic = true,
}: { isAutomatic?: boolean } = {}) => {
  render(
    <RegistryProvider>
      <Toaster />
      <AppUpdatePrompt
        appName="Acme"
        buildId={CURRENT_BUILD_ID}
        automaticReload={isAutomatic ? { blocker: () => blocker } : undefined}
      />
    </RegistryProvider>
  );
  await settle();
};

/** Has the page learn of the newer build while someone looks at it. */
const learnOfNewerBuild = async () => {
  fireEvent.focus(window);
  await settle();
};

const announced = () => {
  const reloads: Array<AutomaticReloadDetail> = [];
  const skips: Array<AutomaticReloadSkippedDetail> = [];
  const onReload = (event: Event) =>
    reloads.push((event as CustomEvent<AutomaticReloadDetail>).detail);
  const onSkip = (event: Event) =>
    skips.push((event as CustomEvent<AutomaticReloadSkippedDetail>).detail);
  window.addEventListener(APP_UPDATE_AUTOMATIC_RELOAD_EVENT, onReload);
  window.addEventListener(APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT, onSkip);
  return { reloads, skips };
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // jsdom has no navigation to cancel.
  vi.spyOn(window, 'stop').mockImplementation(() => undefined);
  visibility = 'visible';
  deployedBuildId = 'build-next';
  blocker = null;
  sessionStorage.clear();
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  // The update check resolves `/version.json` against the origin and path.
  const { href, origin, pathname } = window.location;
  vi.spyOn(window, 'location', 'get').mockReturnValue({
    href,
    origin,
    pathname,
    reload,
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  reload.mockReset();
  fetchMock.mockClear();
});
installToasterCleanup();

describe('when the page goes to the background', () => {
  it('reloads onto the newer build once the manifest still names it', async () => {
    const { reloads } = announced();
    await renderPrompt();
    await learnOfNewerBuild();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();

    await turn('hidden');

    expect(reloads).toEqual([{ trigger: 'background' }]);
    expect(reload).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stays while a reload would lose something, and reloads at the next moment once nothing would', async () => {
    const { reloads, skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    blocker = 'unsaved_input';
    await turn('hidden');
    expect(reload).not.toHaveBeenCalled();

    blocker = null;
    await turn('visible');

    expect(skips).toEqual([{ trigger: 'background', reason: 'unsaved_input' }]);
    expect(reloads).toEqual([{ trigger: 'wake' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays when something starts while it checks the manifest', async () => {
    const { skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    visibility = 'hidden';
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    blocker = 'saving';
    await settle();

    expect(reload).not.toHaveBeenCalled();
    expect(skips).toEqual([{ trigger: 'background', reason: 'saving' }]);
  });

  it('stays when the manifest cannot be reached, or names this build again', async () => {
    const { skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    deployedBuildId = null;
    await turn('hidden');
    await turn('visible');
    deployedBuildId = CURRENT_BUILD_ID;
    await turn('hidden');

    expect(reload).not.toHaveBeenCalled();
    expect(skips).toEqual([
      { trigger: 'background', reason: 'unconfirmed' },
      { trigger: 'wake', reason: 'unconfirmed' },
      { trigger: 'background', reason: 'unconfirmed' },
    ]);
  });

  it('never undoes a navigation away from the page', async () => {
    await renderPrompt();
    await learnOfNewerBuild();

    fireEvent(window, new Event('pagehide'));
    await turn('hidden');

    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads onto a build deployed after the one it first learned of', async () => {
    const { reloads, skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    deployedBuildId = 'build-after-next';
    await turn('hidden');

    expect(skips).toEqual([]);
    expect(reloads).toEqual([{ trigger: 'background' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('tries again when the page comes back still here, as when the browser held the reload back', async () => {
    const { reloads } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    await turn('hidden');
    await turn('visible');

    expect(reloads).toEqual([{ trigger: 'background' }, { trigger: 'wake' }]);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('cancels a reload still pending as the page comes back, and stays while a save started since', async () => {
    const { reloads, skips } = announced();
    const cancelled = vi.fn();
    window.addEventListener(
      APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT,
      cancelled
    );
    await renderPrompt();
    await learnOfNewerBuild();
    await turn('hidden');

    blocker = 'saving';
    await turn('visible');

    expect(window.stop).toHaveBeenCalledOnce();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(reloads).toEqual([{ trigger: 'background' }]);
    expect(skips).toEqual([{ trigger: 'wake', reason: 'saving' }]);
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('offers the reload when something starts while the fresh check after a cancelled reload is out', async () => {
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    await turn('hidden');

    visibility = 'visible';
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    blocker = 'saving';
    await settle();

    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('offers nothing when the fresh check after a cancelled reload finds this build deployed again', async () => {
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    await turn('hidden');

    deployedBuildId = CURRENT_BUILD_ID;
    await turn('visible');

    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();
  });

  it('offers the reload when a wake reload it cancels on return is held by its fresh check', async () => {
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();

    await turn('hidden');
    blocker = 'dialog_open';
    await turn('visible');

    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('never lets the timer of a reload cancelled on return stop a later one', async () => {
    const { reloads } = announced();
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    expect(reloads).toEqual([{ trigger: 'wake' }]);

    await turn('hidden');
    blocker = 'dialog_open';
    await turn('visible');
    blocker = null;
    await turn('hidden');
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(reloads).toEqual([{ trigger: 'wake' }, { trigger: 'background' }]);
    // Once, as the page came back, before the later reload started; never
    // by the first reload's timer, which would cancel the later one.
    expect(window.stop).toHaveBeenCalledOnce();
    const [stoppedAt] = vi.mocked(window.stop).mock.invocationCallOrder;
    expect(stoppedAt).toBeLessThan(reload.mock.invocationCallOrder[1] ?? 0);
  });

  it('tries only once more, however often the browser holds its reload back', async () => {
    const { skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    await turn('hidden');
    await turn('visible');
    await turn('hidden');
    await turn('visible');

    expect(reload).toHaveBeenCalledTimes(2);
    // The second hide finds the page still leaving from its wake reload.
    expect(skips).toEqual([{ trigger: 'wake', reason: 'already_reloaded' }]);
  });
});

describe('when the page comes back', () => {
  it('reloads without a prompt when the check it makes on waking finds a newer build', async () => {
    const { reloads } = announced();
    await renderPrompt();

    await turn('hidden');
    await turn('visible');

    expect(reloads).toEqual([{ trigger: 'wake' }]);
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();
  });

  it('reloads in the background when the page hides again before its wake check answers', async () => {
    const { reloads } = announced();
    await renderPrompt();
    await turn('hidden');

    // Both changes land before either manifest request answers.
    visibility = 'visible';
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    visibility = 'hidden';
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    await settle();

    expect(reloads).toEqual([{ trigger: 'background' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('says nothing but its decision when the build it runs is still the deployed one', async () => {
    const { reloads, skips } = announced();
    const decisions: Array<boolean> = [];
    window.addEventListener(
      APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
      (event) =>
        decisions.push(
          (event as CustomEvent<{ isReloading: boolean }>).detail.isReloading
        )
    );
    deployedBuildId = CURRENT_BUILD_ID;
    blocker = 'dialog_open';
    await renderPrompt();

    await turn('hidden');
    await turn('visible');

    expect(decisions).toEqual([false]);
    expect(reloads).toEqual([]);
    expect(skips).toEqual([]);
    expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();
  });

  it('offers the reload when it stays on waking to a newer build', async () => {
    blocker = 'unsaved_input';
    await renderPrompt();
    await turn('hidden');

    await turn('visible');

    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('only offers the reload when the newer build turns up long after the page came back', async () => {
    deployedBuildId = CURRENT_BUILD_ID;
    await renderPrompt();
    await turn('hidden');
    await turn('visible');

    deployedBuildId = 'build-next';
    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('ignores taps once it starts to reload, as one could start a save the next page never sends', async () => {
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    const tap = vi.fn();
    document.body.addEventListener('click', tap);

    fireEvent.click(document.body);

    expect(reload).toHaveBeenCalledOnce();
    expect(tap).not.toHaveBeenCalled();
  });

  it('cancels a reload still not under way after ten seconds, then takes taps again and offers the reload', async () => {
    const cancelled = vi.fn();
    window.addEventListener(
      APP_UPDATE_AUTOMATIC_RELOAD_CANCELLED_EVENT,
      cancelled
    );
    await renderPrompt();
    await turn('hidden');
    await turn('visible');
    const tap = vi.fn();
    document.body.addEventListener('click', tap);

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    fireEvent.click(document.body);

    expect(window.stop).toHaveBeenCalledOnce();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(tap).toHaveBeenCalledOnce();
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });
  it('says it is checking before the app hears the page wake, and then whether it stays', async () => {
    const heard: Array<string> = [];
    const hear = (event: Event) => heard.push(event.type);
    document.addEventListener('visibilitychange', hear);
    for (const type of [
      APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT,
      APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
      APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
      APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT,
    ])
      window.addEventListener(type, hear);
    await renderPrompt();
    await learnOfNewerBuild();
    await turn('hidden');
    deployedBuildId = null;
    heard.length = 0;

    await turn('visible');

    expect(heard).toEqual([
      APP_UPDATE_AUTOMATIC_RELOAD_CHECKING_EVENT,
      'visibilitychange',
      APP_UPDATE_AUTOMATIC_RELOAD_SKIPPED_EVENT,
      APP_UPDATE_AUTOMATIC_RELOAD_DECIDED_EVENT,
    ]);
    document.removeEventListener('visibilitychange', hear);
  });

  it('shares a single manifest fetch across automatic reload, visibilitychange, focus and synthetic online on wake', async () => {
    deployedBuildId = CURRENT_BUILD_ID;
    await renderPrompt();
    await turn('hidden');
    fetchMock.mockClear();

    visibility = 'visible';
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    fireEvent.focus(window);
    await settle();
    fireEvent(window, new Event('online'));
    await settle();

    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('when the browser restores the page from the back/forward cache', () => {
  /** Restores the page, firing `visibilitychange` and `pageshow` in `order`. */
  const restore = async (order: 'visibility first' | 'pageshow first') => {
    const pageShow = () =>
      fireEvent(
        window,
        new PageTransitionEvent('pageshow', { persisted: true })
      );
    if (order === 'visibility first') {
      await turn('visible');
      pageShow();
      return settle();
    }
    visibility = 'visible';
    pageShow();
    await turn('visible');
  };

  it.each(['visibility first', 'pageshow first'] as const)(
    'reloads it once, with %s',
    async (order) => {
      const { reloads } = announced();
      await renderPrompt();
      await learnOfNewerBuild();
      fireEvent(window, new Event('pagehide'));
      await turn('hidden');

      await restore(order);

      expect(reloads).toEqual([{ trigger: 'restored' }]);
      expect(reload).toHaveBeenCalledOnce();
    }
  );

  it('reloads it when the check it makes then finds a newer build', async () => {
    const { reloads } = announced();
    deployedBuildId = CURRENT_BUILD_ID;
    await renderPrompt();
    fireEvent(window, new Event('pagehide'));
    await turn('hidden');

    deployedBuildId = 'build-next';
    await restore('visibility first');

    expect(reloads).toEqual([{ trigger: 'restored' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('checks once it is shown when the browser restores it into a hidden tab', async () => {
    const { reloads } = announced();
    await renderPrompt();
    await learnOfNewerBuild();
    fireEvent(window, new Event('pagehide'));
    await turn('hidden');

    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    await settle();
    expect(reload).not.toHaveBeenCalled();
    await turn('visible');

    expect(reloads).toEqual([{ trigger: 'wake' }]);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('a page the browser loads from its history, as Back does', () => {
  /** What the browser reports for a load by Back, Forward or a restored tab. */
  const loadFromHistory = () =>
    vi
      .spyOn(performance, 'getEntriesByType')
      .mockReturnValue([
        { type: 'back_forward' } as unknown as PerformanceNavigationTiming,
      ]);

  it('checks at once and reloads when it is the old build out of the cache', async () => {
    const { reloads } = announced();
    loadFromHistory();

    await renderPrompt();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(reloads).toEqual([{ trigger: 'restored' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('waits for its usual checks without `automaticReload`', async () => {
    loadFromHistory();

    await renderPrompt({ isAutomatic: false });

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('a tab that already reloaded by itself', () => {
  it('never reloads again onto the same build, and offers the reload instead', async () => {
    const { skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();
    await turn('hidden');
    expect(reload).toHaveBeenCalledOnce();
    // The reload brought back a page still older than the manifest.
    cleanup();
    reload.mockReset();

    await renderPrompt();
    await turn('visible');
    await turn('hidden');
    await turn('visible');

    expect(reload).not.toHaveBeenCalled();
    expect(skips).toEqual([
      { trigger: 'wake', reason: 'already_reloaded' },
      { trigger: 'background', reason: 'already_reloaded' },
      { trigger: 'wake', reason: 'already_reloaded' },
    ]);
    expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
  });

  it('never reloads onto a build another page in the tab reloaded onto after this one loaded', async () => {
    const { skips } = announced();
    await renderPrompt();
    await learnOfNewerBuild();

    // As a page this one came back to from the back/forward cache would find.
    sessionStorage.setItem(
      'app-updates:automatic-reload',
      JSON.stringify(['build-next'])
    );
    await turn('hidden');

    expect(reload).not.toHaveBeenCalled();
    expect(skips).toEqual([
      { trigger: 'background', reason: 'already_reloaded' },
    ]);
  });

  it('reloads by itself again once an even newer build goes live', async () => {
    await renderPrompt();
    await learnOfNewerBuild();
    await turn('hidden');
    cleanup();
    reload.mockReset();

    deployedBuildId = 'build-after-next';
    visibility = 'visible';
    await renderPrompt();
    await learnOfNewerBuild();
    await turn('hidden');

    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays when it cannot remember, because sessionStorage is blocked', async () => {
    const { skips } = announced();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    await renderPrompt();
    await learnOfNewerBuild();

    await turn('hidden');

    expect(reload).not.toHaveBeenCalled();
    expect(skips).toEqual([
      { trigger: 'background', reason: 'no_session_storage' },
    ]);
  });
});

it('never reloads by itself without `automaticReload`', async () => {
  const { reloads, skips } = announced();
  await renderPrompt({ isAutomatic: false });

  await turn('hidden');
  await turn('visible');
  await turn('hidden');
  fireEvent(window, new Event('pagehide'));
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
  await turn('visible');

  expect(reload).not.toHaveBeenCalled();
  expect(reloads).toEqual([]);
  expect(skips).toEqual([]);
  expect(screen.getByText(UPDATE_MESSAGE)).toBeTruthy();
});
