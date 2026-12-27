// Runs the real Sonner store and a real <Toaster />; only `fetch` is stubbed.
import { RegistryProvider } from '@effect/atom-react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ConvexError } from 'convex/values';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@repo/ui';
import { installToasterCleanup } from '@repo/ui/testing';

import {
  APP_UPDATE_PROMPT_SHOWN_EVENT,
  APP_UPDATE_RELOAD_EVENT,
  AppUpdatePrompt,
  type AppUpdateReloadDetail,
  reportPossibleVersionSkew,
} from './index';

const CURRENT_BUILD_ID = 'build-current';
const UPDATE_MESSAGE = 'A new version of Acme is available.';

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);

const serveBuild = (buildId: string) =>
  fetchMock.mockImplementation(async () => Response.json({ buildId }));

/** Lets the watch start or a check's fetch settle, and Sonner publish. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(100));

const renderPrompt = async (buildId: string | undefined) => {
  render(
    <RegistryProvider>
      <Toaster />
      <AppUpdatePrompt appName="Acme" buildId={buildId} />
    </RegistryProvider>
  );
  await settle();
};

/** What the Convex client rejects with when the deployment refused the call; production redacts the reason. */
const convexServerError = new Error(
  '[CONVEX M(users:update)] [Request ID: 7f3a] Server Error\n  Called by client'
);

const expectNoUpdatePrompt = () => {
  expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();
  expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);
};

const focusWindow = async () => {
  fireEvent.focus(window);
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'visible',
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});
installToasterCleanup();

describe('AppUpdatePrompt', () => {
  it('offers a reload once the deployed build differs from this one', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();

    const [url, init] = fetchMock.mock.lastCall ?? [];
    expect(url).toEqual(new URL('/version.json', window.location.origin));
    expect(init?.cache).toBe('no-store');
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('announces that it showed, and that the person took the reload, before reloading', async () => {
    const reload = vi.fn();
    const shown = vi.fn();
    const reloads: Array<AppUpdateReloadDetail> = [];
    window.addEventListener(APP_UPDATE_PROMPT_SHOWN_EVENT, shown);
    window.addEventListener(APP_UPDATE_RELOAD_EVENT, (event) => {
      reloads.push((event as CustomEvent<AppUpdateReloadDetail>).detail);
      expect(reload).not.toHaveBeenCalled();
    });
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();
    // Stubbed only now: the update check reads the real location.
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      reload,
    } as unknown as Location);
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    expect(shown).toHaveBeenCalledOnce();
    expect(reloads).toEqual([{ source: 'toast' }]);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('checks a minute after it starts without any event', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('stays quiet while the deployed build is this one', async () => {
    serveBuild(CURRENT_BUILD_ID);
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();

    expect(fetchMock).toHaveBeenCalledOnce();
    expectNoUpdatePrompt();
  });

  it.each([
    { name: 'missing', buildId: undefined },
    { name: 'blank', buildId: '' },
  ])('never checks when the build id is $name', async ({ buildId }) => {
    serveBuild('build-next');
    await renderPrompt(buildId);

    await focusWindow();

    expect(fetchMock).not.toHaveBeenCalled();
    expectNoUpdatePrompt();
  });

  it.each([
    {
      name: 'the request fails',
      respond: async () => {
        throw new TypeError('Failed to fetch');
      },
    },
    {
      name: 'the response is not 2xx',
      respond: async () =>
        Response.json({ buildId: 'build-next' }, { status: 503 }),
    },
    {
      name: 'the body is not JSON',
      respond: async () => new Response('<!doctype html><html></html>'),
    },
    {
      name: 'the JSON has no build id',
      respond: async () => Response.json({ version: 'build-next' }),
    },
  ])('ignores a check when $name', async ({ respond }) => {
    fetchMock.mockImplementation(respond);
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();

    expect(fetchMock).toHaveBeenCalledOnce();
    expectNoUpdatePrompt();
  });

  it('ignores untrusted online events such as synthetic wake reconnects', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    fireEvent(window, new Event('online'));
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expectNoUpdatePrompt();
  });

  it('checks on a trusted online event, even right after a failed offline check', async () => {
    const onlineListeners: Array<(event: Event) => void> = [];
    const originalAdd = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) => {
      const isOnlineFunctionListener =
        type === 'online' && typeof listener === 'function';
      if (isOnlineFunctionListener) onlineListeners.push(listener);
      originalAdd(type, listener, options);
    }) as typeof window.addEventListener);
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Failed to fetch');
    });
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();
    expect(fetchMock).toHaveBeenCalledOnce();
    expectNoUpdatePrompt();

    serveBuild('build-next');
    const trustedOnline = { type: 'online', isTrusted: true } as Event;
    for (const listener of onlineListeners) listener(trustedOnline);
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('coalesces a burst of visibilitychange and focus events into one manifest fetch until the cooldown passes', async () => {
    serveBuild(CURRENT_BUILD_ID);
    await renderPrompt(CURRENT_BUILD_ID);

    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    fireEvent.focus(window);
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();

    fireEvent.focus(window);
    await settle();
    expect(fetchMock).toHaveBeenCalledOnce();

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    serveBuild('build-next');
    await focusWindow();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('clears a hung manifest request after its timeout so a later check starts a fresh fetch', async () => {
    const onlineListeners: Array<(event: Event) => void> = [];
    const originalAdd = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) => {
      const isOnlineFunctionListener =
        type === 'online' && typeof listener === 'function';
      if (isOnlineFunctionListener) onlineListeners.push(listener);
      originalAdd(type, listener, options);
    }) as typeof window.addEventListener);
    fetchMock.mockImplementationOnce(() => new Promise(() => undefined));
    await renderPrompt(CURRENT_BUILD_ID);

    await focusWindow();
    expect(fetchMock).toHaveBeenCalledOnce();
    expectNoUpdatePrompt();

    await act(() => vi.advanceTimersByTimeAsync(3_000));
    serveBuild('build-next');
    const trustedOnline = { type: 'online', isTrusted: true } as Event;
    for (const listener of onlineListeners) listener(trustedOnline);
    await settle();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });
});

describe('a lazy chunk that fails to load', () => {
  /** Fires the event Vite's preload helper dispatches when a lazy chunk fails to load. */
  const failChunkLoad = async () => {
    const event = new Event('vite:preloadError', { cancelable: true });
    fireEvent(window, event);
    await settle();
    return event;
  };

  it('stops the page reloading by itself and stays quiet while this build is the deployed one', async () => {
    serveBuild(CURRENT_BUILD_ID);
    await renderPrompt(CURRENT_BUILD_ID);

    const event = await failChunkLoad();

    expect(event.defaultPrevented).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expectNoUpdatePrompt();
  });

  it('offers a reload once the deployed build differs from this one', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    await failChunkLoad();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('keeps checking while the newer build is not live yet', async () => {
    serveBuild(CURRENT_BUILD_ID);
    await renderPrompt(CURRENT_BUILD_ID);

    await failChunkLoad();
    expectNoUpdatePrompt();

    serveBuild('build-next');
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('offers the reload again once a newer build is known, without another check', async () => {
    const shown = vi.fn();
    window.addEventListener(APP_UPDATE_PROMPT_SHOWN_EVENT, shown);
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);
    await focusWindow();

    await failChunkLoad();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(shown).toHaveBeenCalledTimes(2);
    window.removeEventListener(APP_UPDATE_PROMPT_SHOWN_EVENT, shown);
  });

  it('ignores it once the page is going away', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    fireEvent(window, new Event('pagehide'));
    const event = await failChunkLoad();
    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(event.defaultPrevented).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expectNoUpdatePrompt();
  });

  it('heeds it again once the page comes back from the back/forward cache', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    fireEvent(window, new Event('pagehide'));
    fireEvent(window, new Event('pageshow'));
    await failChunkLoad();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });
});

describe('a backend call an outdated tab could have failed', () => {
  it.each([
    { name: 'the deployment refused the call', error: convexServerError },
    {
      name: 'the error is not one the function declares',
      error: new ConvexError({ _tag: 'Users/NewlyDeclaredError' }),
    },
    {
      name: 'the reply does not fit this build',
      error: Effect.runSync(
        Effect.flip(Schema.decodeUnknownEffect(Schema.String)(42))
      ),
    },
  ])('checks for a newer build at once when $name', async ({ error }) => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    reportPossibleVersionSkew(error);
    await settle();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('checks for a newer build at once when the rejection goes unhandled', async () => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    // What the browser fires for a rejection nobody handled.
    fireEvent(
      window,
      Object.assign(new Event('unhandledrejection'), {
        reason: convexServerError,
      })
    );
    await settle();

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it('keeps checking while the newer build is not live yet', async () => {
    serveBuild(CURRENT_BUILD_ID);
    await renderPrompt(CURRENT_BUILD_ID);

    reportPossibleVersionSkew(convexServerError);
    await settle();
    expectNoUpdatePrompt();

    serveBuild('build-next');
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(screen.getAllByText(UPDATE_MESSAGE)).toHaveLength(1);
  });

  it.each([
    { name: 'a declared refusal', error: { _tag: 'Users/RefusedError' } },
    { name: 'a lost connection', error: new TypeError('Failed to fetch') },
    {
      name: 'a bug in this page',
      error: new TypeError(
        "Cannot read properties of undefined (reading 'name')"
      ),
    },
  ])('does not check for $name', async ({ error }) => {
    serveBuild('build-next');
    await renderPrompt(CURRENT_BUILD_ID);

    reportPossibleVersionSkew(error);
    fireEvent(
      window,
      Object.assign(new Event('unhandledrejection'), { reason: error })
    );
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expectNoUpdatePrompt();
  });
});
