// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);

const REPORTS = '/assets/reports-a.js';
const REPORTS_ERROR = '/assets/reports-error-c.js';
const DASHBOARD = '/assets/dashboard-b.js';

/** Lists route chunks in `index.html`'s head, as the `routeChunks` Vite plugin does. */
const listRouteChunks = (
  chunks: Readonly<Record<string, string | ReadonlyArray<string>>>
) => {
  const meta = document.createElement('meta');
  meta.name = 'route-chunks';
  meta.content = Object.entries(chunks)
    .flatMap(([routeFile, paths]) =>
      [paths].flat().map((path) => `${routeFile}=${path}`)
    )
    .join(' ');
  document.head.append(meta);
};

/** The address a `fetch` call asked for. */
const urlOf = (input: RequestInfo | URL): string => {
  if (input instanceof Request) return input.url;
  return input instanceof URL ? input.href : input;
};

/** How many times each path was asked for. */
const requestsByPath = () =>
  fetchMock.mock.calls.reduce<Record<string, number>>((counts, [input]) => {
    const { pathname } = new URL(urlOf(input), 'http://localhost');
    return { ...counts, [pathname]: (counts[pathname] ?? 0) + 1 };
  }, {});

/** A fresh page's route chunk helpers, as each page shares one fetch per chunk. */
const loadPage = async () => {
  vi.resetModules();
  return import('./route-chunks');
};

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  document.head.replaceChildren();
});

describe('fetchRouteChunks', () => {
  it('fetches every route chunk index.html lists', async () => {
    listRouteChunks({
      '_authenticated/reports': REPORTS,
      '_authenticated/dashboard': DASHBOARD,
    });
    fetchMock.mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunks } = await loadPage();

    await fetchRouteChunks();

    expect(requestsByPath()).toEqual({ [REPORTS]: 1, [DASHBOARD]: 1 });
  });

  it('fetches each chunk of a route split into several, as one with its own error screen', async () => {
    listRouteChunks({ '_authenticated/reports': [REPORTS, REPORTS_ERROR] });
    fetchMock.mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunks } = await loadPage();

    await fetchRouteChunks();

    expect(requestsByPath()).toEqual({ [REPORTS]: 1, [REPORTS_ERROR]: 1 });
  });

  it('tries a chunk the network dropped again, until it arrives', async () => {
    listRouteChunks({ '_authenticated/reports': REPORTS });
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunks } = await loadPage();

    const fetched = fetchRouteChunks();
    await vi.advanceTimersByTimeAsync(10_000);
    await fetched;

    expect(requestsByPath()).toEqual({ [REPORTS]: 3 });
  });

  it('tries a chunk again while the server is busy', async () => {
    listRouteChunks({ '_authenticated/reports': REPORTS });
    fetchMock
      .mockResolvedValueOnce(new Response('Busy', { status: 503 }))
      .mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunks } = await loadPage();

    const fetched = fetchRouteChunks();
    await vi.advanceTimersByTimeAsync(10_000);
    await fetched;

    expect(requestsByPath()).toEqual({ [REPORTS]: 2 });
  });

  it('leaves a chunk the server no longer has, as a newer build removed it', async () => {
    listRouteChunks({
      '_authenticated/reports': REPORTS,
      '_authenticated/dashboard': DASHBOARD,
    });
    fetchMock.mockImplementation(async (input) =>
      urlOf(input).includes('reports')
        ? new Response('Not found', { status: 404 })
        : new Response('export {}')
    );
    const { fetchRouteChunks } = await loadPage();

    await fetchRouteChunks();

    expect(requestsByPath()).toEqual({ [REPORTS]: 1, [DASHBOARD]: 1 });
  });

  it('fetches nothing on a page that lists no route chunks, as a dev server', async () => {
    const { fetchRouteChunks } = await loadPage();

    await fetchRouteChunks();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchRouteChunk', () => {
  it('joins the background fetch of its chunk instead of fetching it again', async () => {
    listRouteChunks({
      '_authenticated/reports': REPORTS,
      '_authenticated/dashboard': DASHBOARD,
    });
    fetchMock.mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunk, fetchRouteChunks } = await loadPage();

    await Promise.all([
      fetchRouteChunks(),
      fetchRouteChunk('_authenticated/reports'),
    ]);
    await fetchRouteChunk('_authenticated/reports');

    expect(requestsByPath()).toEqual({ [REPORTS]: 1, [DASHBOARD]: 1 });
  });

  it('fetches every chunk of its route', async () => {
    listRouteChunks({
      '_authenticated/reports': [REPORTS, REPORTS_ERROR],
      '_authenticated/dashboard': DASHBOARD,
    });
    fetchMock.mockImplementation(async () => new Response('export {}'));
    const { fetchRouteChunk } = await loadPage();

    await fetchRouteChunk('_authenticated/reports');

    expect(requestsByPath()).toEqual({ [REPORTS]: 1, [REPORTS_ERROR]: 1 });
  });

  it('waits only on its own chunk while another keeps failing', async () => {
    listRouteChunks({
      '_authenticated/reports': REPORTS,
      '_authenticated/dashboard': DASHBOARD,
    });
    fetchMock.mockImplementation(async (input) => {
      if (urlOf(input).includes('dashboard'))
        throw new TypeError('Failed to fetch');
      return new Response('export {}');
    });
    const { fetchRouteChunk, fetchRouteChunks } = await loadPage();

    void fetchRouteChunks();
    const opened = vi.fn();
    void fetchRouteChunk('_authenticated/reports').then(opened);
    await vi.advanceTimersByTimeAsync(0);

    expect(opened).toHaveBeenCalled();
  });

  it('waits on nothing for a route the build did not list, as a renamed route file', async () => {
    listRouteChunks({ '_authenticated/dashboard': DASHBOARD });
    const { fetchRouteChunk } = await loadPage();

    await fetchRouteChunk('_authenticated/reports');

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
