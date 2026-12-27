// @vitest-environment jsdom
// Runs the real update watch and Sonner store; only `fetch` and the page's reload are stubbed.
import type { ReactNode } from 'react';

import { RegistryProvider } from '@effect/atom-react';
import { act, render, screen } from '@testing-library/react';
import { ConvexProvider, type ConvexReactClient } from 'convex/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@repo/ui';
import { installToasterCleanup } from '@repo/ui/testing';

import * as CommonUI from '#modules/common-ui';

import { AppUpdatePrompt } from './index';

const CURRENT_BUILD_ID = 'build-current';
const UPDATE_MESSAGE = `A new version of ${CommonUI.APP_NAME} is available.`;

vi.mock('#/env', async (importOriginal) => {
  const original = await importOriginal<typeof import('#/env')>();
  return {
    ...original,
    env: { ...original.env, VITE_BUILD_ID: 'build-current' },
  };
});

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);

/** Lets the watch start or a check's fetch settle, and Sonner publish. */
const settle = () => act(() => vi.advanceTimersByTimeAsync(100));

/** The app's root: the prompt beside the toaster, and the screen below them. */
function App({ screenBelow }: { screenBelow?: ReactNode }) {
  return (
    <RegistryProvider>
      <Toaster />
      <AppUpdatePrompt appName={CommonUI.APP_NAME} buildId={CURRENT_BUILD_ID} />
      {screenBelow}
    </RegistryProvider>
  );
}

installToasterCleanup();

describe('the default route error screen', () => {
  const reload = vi.fn();
  const reset = vi.fn();
  let hasInflightRequests = false;
  const convex = {
    connectionState: () => ({ hasInflightRequests }),
  } as unknown as ConvexReactClient;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sessionStorage.clear();
    // jsdom has no navigation to cancel.
    vi.spyOn(window, 'stop').mockImplementation(() => undefined);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    hasInflightRequests = false;
    const { href, origin, pathname } = window.location;
    vi.spyOn(window, 'location', 'get').mockReturnValue({
      href,
      origin,
      pathname,
      reload,
    } as unknown as Location);
  });
  afterEach(async () => {
    // Ends the input block of a reload that, stubbed, never left.
    await vi.advanceTimersByTimeAsync(10_000);
    vi.restoreAllMocks();
    vi.useRealTimers();
    reload.mockReset();
    reset.mockReset();
    fetchMock.mockReset();
  });

  /** Fails the route once the app has started, with `deployedBuildId` live. */
  const failRoute = async (deployedBuildId: string) => {
    fetchMock.mockImplementation(async () =>
      Response.json({ buildId: deployedBuildId })
    );
    const { rerender } = render(<App />);
    await settle();
    rerender(
      <App
        screenBelow={
          <ConvexProvider client={convex}>
            <CommonUI.DefaultRouteErrorComponent
              error={new Error('[CONVEX M(users:update)] Server Error')}
              reset={reset}
            />
          </ConvexProvider>
        }
      />
    );
    await settle();
  };

  it('offers to try again while the tab runs the live build', async () => {
    await failRoute(CURRENT_BUILD_ID);

    screen.getByRole('button', { name: 'Try again' }).click();

    expect(reset).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reloads by itself when a newer build is live and nothing would be lost', async () => {
    await failRoute('build-next');

    expect(reload).toHaveBeenCalledOnce();
  });

  it('asks once, on the screen alone, while a save is on its way', async () => {
    hasInflightRequests = true;

    await failRoute('build-next');

    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText('A new version is ready')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.queryByText(UPDATE_MESSAGE)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Reload' })).toHaveLength(1);
  });
});
