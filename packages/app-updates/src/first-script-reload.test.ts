// @vitest-environment jsdom
// Runs the very script the plugin puts in `index.html`; only `fetch` and
// `location.reload` are stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { firstScriptReload } from './vite';

const ORIGIN = window.location.origin;

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal('fetch', fetchMock);
const reload = vi.fn();

/** Drops what the last page showed and listened to. */
const leavePage = () => {
  const { calls } = vi.mocked(window.addEventListener).mock;
  for (const [type, listener, options] of calls)
    window.removeEventListener(type, listener, options);
  document.body.replaceChildren();
};

/** Loads a page of `buildId` and returns what fails one of its scripts. */
const loadPage = (buildId: string) => {
  leavePage();
  const [tag] = firstScriptReload(buildId).transformIndexHtml.handler();
  // oxlint-disable-next-line typescript/no-implied-eval, typescript/no-unsafe-call -- The subject is source text; running it proves it needs nothing from outside itself.
  new Function(String(tag?.children))();
  return async (src: string, type = 'module') => {
    const script = document.createElement('script');
    script.type = type;
    // Set apart from `src`, as jsdom would otherwise go and fetch it.
    Object.defineProperty(script, 'src', { value: src });
    document.body.append(script);
    script.dispatchEvent(new Event('error'));
    // Lets the check's `fetch` settle.
    await new Promise((resolve) => setTimeout(resolve));
  };
};

const FIRST_SCRIPT = `${ORIGIN}/assets/index-old.js`;
const reloadButton = () => document.querySelector('button');

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockImplementation(async () =>
    Response.json({ buildId: 'build-next' })
  );
  vi.spyOn(window, 'addEventListener');
  vi.spyOn(window, 'location', 'get').mockReturnValue({
    origin: ORIGIN,
    reload,
  } as unknown as Location);
});

afterEach(() => {
  leavePage();
  vi.restoreAllMocks();
  fetchMock.mockReset();
  reload.mockReset();
});

describe('a page whose first script is gone', () => {
  it('reloads by itself once, then asks with one button', async () => {
    await loadPage('build-old')(FIRST_SCRIPT);
    expect(reload).toHaveBeenCalledOnce();
    expect(reloadButton()).toBeNull();

    // The old page came back.
    await loadPage('build-old')(FIRST_SCRIPT);
    expect(reload).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('button')).toHaveLength(1);

    reloadButton()?.click();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reloads again for a later build', async () => {
    await loadPage('build-old')(FIRST_SCRIPT);
    await loadPage('build-next')(FIRST_SCRIPT);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('asks instead when the tab cannot remember a reload', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await loadPage('build-old')(FIRST_SCRIPT);
    expect(reload).not.toHaveBeenCalled();
    expect(reloadButton()).not.toBeNull();
  });

  it('stays as it is while the server does not answer', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await loadPage('build-old')(FIRST_SCRIPT);
    expect(reload).not.toHaveBeenCalled();
    expect(reloadButton()).toBeNull();
  });
});

it("leaves a script that isn't the app's own alone", async () => {
  const fail = loadPage('build-old');
  await fail('chrome-extension://abc/page.js');
  await fail(`${ORIGIN}/analytics/recorder.js`, 'text/javascript');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});

it('adds nothing to a build without an ID', () => {
  expect(firstScriptReload(undefined).transformIndexHtml.handler()).toEqual([]);
});
