// Runs the real Sonner store and a real <Toaster />; only `fetch` is stubbed.
import { RegistryProvider } from '@effect/atom-react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@repo/ui';
import { installToasterCleanup } from '@repo/ui/testing';

import { AppErrorBoundary, AppUpdatePrompt } from './index';

const CURRENT_BUILD_ID = 'build-current';

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);

const serveBuild = (buildId: string) =>
  fetchMock.mockImplementation(async () => Response.json({ buildId }));

const settle = () => act(() => vi.advanceTimersByTimeAsync(100));

/** What `useQuery` throws while rendering when the reply does not fit this build. */
const undecodableReply = Effect.runSync(
  Effect.flip(Schema.decodeUnknownEffect(Schema.String)(42))
);

/** Throws `failure` while rendering, as `useQuery` does when its reply fails. */
function Page({ failure }: { failure: Option.Option<unknown> }) {
  if (Option.isSome(failure)) throw failure.value;
  return <p>Page</p>;
}

/** The app's root: the page inside the boundary, beside the prompt. */
function App({ failure }: { failure: Option.Option<unknown> }) {
  return (
    <RegistryProvider>
      <AppErrorBoundary appName="Acme">
        <Page failure={failure} />
      </AppErrorBoundary>
      <Toaster />
      <AppUpdatePrompt appName="Acme" buildId={CURRENT_BUILD_ID} />
    </RegistryProvider>
  );
}

/** Renders the app with a healthy page; the returned function renders it again with `failure`, as a later query reply does. */
const renderApp = async () => {
  const { rerender } = render(<App failure={Option.none()} />);
  await settle();
  return async (failure: Option.Option<unknown>) => {
    rerender(<App failure={failure} />);
    await settle();
  };
};

const errorScreen = () =>
  within(screen.getByRole('main', { name: 'Something went wrong' }));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'visible',
  });
  // React reports every error a boundary catches; it is the expected path here.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});
installToasterCleanup();

describe('AppErrorBoundary', () => {
  it('offers a reload instead of a blank screen when a reply this build cannot read meets a newer build', async () => {
    serveBuild('build-next');
    const renderPage = await renderApp();

    await renderPage(Option.some(undecodableReply));

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(
      errorScreen().getByText(
        'A new version of Acme is available. Reload to get it.'
      )
    ).toBeTruthy();
    expect(errorScreen().getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('offers to try again while this build is the deployed one, and renders the app again', async () => {
    serveBuild(CURRENT_BUILD_ID);
    const renderPage = await renderApp();
    await renderPage(Option.some(undecodableReply));

    expect(
      errorScreen().getByText(
        'Something interrupted Acme. Try again, or reload the page if it keeps happening.'
      )
    ).toBeTruthy();

    await renderPage(Option.none());
    fireEvent.click(errorScreen().getByRole('button', { name: 'Try again' }));
    await settle();

    expect(screen.getByText('Page')).toBeTruthy();
  });

  it('does not check for a newer build over a bug in this page', async () => {
    serveBuild('build-next');
    const renderPage = await renderApp();

    await renderPage(
      Option.some(
        new TypeError("Cannot read properties of undefined (reading 'name')")
      )
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      errorScreen().getByRole('button', { name: 'Try again' })
    ).toBeTruthy();
  });
});
