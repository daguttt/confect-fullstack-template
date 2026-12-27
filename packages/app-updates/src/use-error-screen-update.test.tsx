// An error screen that offers the newer build itself, beside the real prompt
// and a real <Toaster />: only `fetch` and `location.reload` are stubbed.
import { RegistryProvider } from '@effect/atom-react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@repo/ui';
import { installToasterCleanup } from '@repo/ui/testing';

import {
  APP_UPDATE_AUTOMATIC_RELOAD_EVENT,
  APP_UPDATE_RELOAD_EVENT,
  AppUpdatePrompt,
  type AutomaticReloadBlocker,
  useErrorScreenUpdate,
} from './index';

const UPDATE_MESSAGE = 'A new version of Acme is available.';

let deployedBuildId = 'build-next';
vi.stubGlobal(
  'fetch',
  vi.fn<typeof fetch>(async () => Response.json({ buildId: deployedBuildId }))
);

const reload = vi.fn();
let blocker: AutomaticReloadBlocker | null = null;

/** Lets a check's fetch settle, then Sonner publish, or animate a dismissed toast away. */
const settle = async () => {
  await act(() => vi.advanceTimersByTimeAsync(300));
  await act(() => vi.advanceTimersByTimeAsync(300));
};

function ErrorScreen({ buildId }: { buildId: string }) {
  const update = useErrorScreenUpdate({ buildId, blocker: () => blocker });
  return update.isUpdateAvailable ? (
    <button onClick={update.reload}>Reload the screen</button>
  ) : (
    <p>Something went wrong</p>
  );
}

function App({ buildId, isBroken }: { buildId: string; isBroken: boolean }) {
  return (
    <RegistryProvider>
      <Toaster />
      <AppUpdatePrompt appName="Acme" buildId={buildId} />
      {isBroken ? <ErrorScreen buildId={buildId} /> : <p>Page</p>}
    </RegistryProvider>
  );
}

/** Loads the app as `buildId`; the returned function breaks or mends its page. */
const loadPage = async (buildId = 'build-current') => {
  const { rerender } = render(<App buildId={buildId} isBroken={false} />);
  await settle();
  return async (isBroken: boolean) => {
    rerender(<App buildId={buildId} isBroken={isBroken} />);
    await settle();
  };
};

/** What Vite fires when a route's chunk is gone. */
const failChunk = async () => {
  fireEvent(window, new Event('vite:preloadError', { cancelable: true }));
  await settle();
};

const offer = () => screen.queryByRole('button', { name: 'Reload the screen' });
const toast = () => screen.queryByText(UPDATE_MESSAGE);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // jsdom has no navigation to cancel.
  vi.spyOn(window, 'stop').mockImplementation(() => undefined);
  deployedBuildId = 'build-next';
  blocker = null;
  sessionStorage.clear();
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'visible',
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

afterEach(async () => {
  cleanup();
  // Ends the input block of a reload that, stubbed, never left.
  await vi.advanceTimersByTimeAsync(10_000);
  vi.useRealTimers();
  vi.restoreAllMocks();
  reload.mockReset();
});
installToasterCleanup();

describe('an error screen that offers the newer build', () => {
  it('reloads the page by itself once a missing chunk meets a newer build', async () => {
    const triggers: Array<unknown> = [];
    const onReload = (event: Event) =>
      triggers.push((event as CustomEvent).detail);
    window.addEventListener(APP_UPDATE_AUTOMATIC_RELOAD_EVENT, onReload);
    const setIsBroken = await loadPage();

    await failChunk();
    expect(reload).not.toHaveBeenCalled();
    await setIsBroken(true);

    expect(reload).toHaveBeenCalledOnce();
    expect(triggers).toEqual([{ trigger: 'errorScreen' }]);
    window.removeEventListener(APP_UPDATE_AUTOMATIC_RELOAD_EVENT, onReload);
  });

  it('takes no taps or keys while the reload is on its way, and cancels one that never arrives', async () => {
    const onTap = vi.fn();
    const onKey = vi.fn();
    render(<input aria-label="Search" onClick={onTap} onKeyDown={onKey} />);
    const useSearch = () => {
      fireEvent.click(screen.getByRole('textbox'));
      return fireEvent.keyDown(screen.getByRole('textbox'), { key: 'R' });
    };
    const setIsBroken = await loadPage();
    await failChunk();
    await setIsBroken(true);
    expect(reload).toHaveBeenCalledOnce();

    expect(useSearch()).toBe(false);
    expect(onTap).not.toHaveBeenCalled();
    expect(onKey).not.toHaveBeenCalled();

    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(window.stop).toHaveBeenCalledOnce();
    useSearch();
    expect(onTap).toHaveBeenCalledOnce();
    expect(onKey).toHaveBeenCalledOnce();
    expect(offer()).toBeTruthy();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('stays while the build it runs is the one deployed', async () => {
    deployedBuildId = 'build-current';
    const setIsBroken = await loadPage();

    await failChunk();
    await setIsBroken(true);

    expect(reload).not.toHaveBeenCalled();
    expect(offer()).toBeNull();
  });

  it('asks instead of reloading again when the reload brought the same build back', async () => {
    const setIsBroken = await loadPage();
    await failChunk();
    await setIsBroken(true);
    cleanup();

    const setIsBrokenAgain = await loadPage();
    await failChunk();
    await setIsBrokenAgain(true);

    expect(reload).toHaveBeenCalledOnce();
    expect(offer()).toBeTruthy();
  });

  it('reloads by itself again for a deploy after the one it moved onto', async () => {
    const setIsBroken = await loadPage();
    await failChunk();
    await setIsBroken(true);
    cleanup();

    deployedBuildId = 'build-after-next';
    const setIsBrokenAgain = await loadPage('build-next');
    await failChunk();
    await setIsBrokenAgain(true);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it.each(['saving', 'unsaved_input', 'dialog_open'] as const)(
    'asks, without the toast, while a reload would lose something (%s)',
    async (reason) => {
      blocker = reason;
      const reloads: Array<unknown> = [];
      const onReload = (event: Event) =>
        reloads.push((event as CustomEvent).detail);
      window.addEventListener(APP_UPDATE_RELOAD_EVENT, onReload);
      const setIsBroken = await loadPage();
      await failChunk();
      expect(toast()).toBeTruthy();

      await setIsBroken(true);

      expect(reload).not.toHaveBeenCalled();
      expect(offer()).toBeTruthy();
      expect(toast()).toBeNull();
      // Another chunk failing under the screen brings no toast back.
      await failChunk();
      expect(toast()).toBeNull();

      fireEvent.click(offer()!);
      expect(reload).toHaveBeenCalledOnce();
      expect(reloads).toEqual([{ source: 'errorScreen' }]);
      window.removeEventListener(APP_UPDATE_RELOAD_EVENT, onReload);
    }
  );

  it('asks when the tab cannot remember a reload', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const setIsBroken = await loadPage();
    await failChunk();
    await setIsBroken(true);

    expect(reload).not.toHaveBeenCalled();
    expect(offer()).toBeTruthy();
  });

  it('hands the offer back to the toast when the person leaves the screen', async () => {
    blocker = 'unsaved_input';
    const setIsBroken = await loadPage();
    await failChunk();
    await setIsBroken(true);
    expect(toast()).toBeNull();

    await setIsBroken(false);

    expect(toast()).toBeTruthy();
  });
});
