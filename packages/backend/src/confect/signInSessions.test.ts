import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import schema from './_generated/convexSchema';

const modules = import.meta.glob('../convex/**/*.{ts,js}');

const REFRESH_COOKIE = '__Host-app-refresh-token';
const MARKER_COOKIE = 'workos-has-session';
/** `WORKOS_CLIENT_ID` in `vitest.config.ts`. */
const CLIENT_ID = 'client_test';

const workOSFetch = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('WORKOS_API_KEY', 'sk_test_sign_in_sessions');
  vi.stubEnv('WORKOS_WEBHOOK_SECRET', 'test_webhook_secret');
  vi.stubGlobal('fetch', workOSFetch);
  workOSFetch.mockReset();
  workOSFetch.mockRejectedValue(new Error('Unexpected WorkOS call'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const workOSReplies = (status: number, body: Record<string, unknown>) =>
  workOSFetch.mockResolvedValueOnce(Response.json(body, { status }));

const sentToWorkOS = async (index = 0) => {
  const call = workOSFetch.mock.calls[index];
  if (!call) throw new Error(`WorkOS got no call ${index}`);
  const request = new Request(...call);
  const body: unknown = await request.json();
  return { url: request.url, body };
};

/** AuthKit's own call: same-origin JSON, with the browser's cookies. */
const authenticate = (
  body: Record<string, unknown>,
  {
    cookie,
    headers = {},
  }: { cookie?: string; headers?: Record<string, string> } = {}
) =>
  convexTest(schema, modules).fetch('/user_management/authenticate', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
      ...(cookie ? { cookie: `${REFRESH_COOKIE}=${cookie}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });

const setCookies = (response: Response) =>
  new Map(
    response.headers.getSetCookie().map((line) => {
      const [pair = '', ...attributes] = line.split(/;\s*/);
      const [name = '', value = ''] = pair.split('=');
      return [
        name,
        { value, attributes: attributes.map((a) => a.toLowerCase()) },
      ];
    })
  );

const codeExchange = {
  grant_type: 'authorization_code',
  client_id: CLIENT_ID,
  code: 'code_test',
  code_verifier: 'verifier_test',
};

const renewal = {
  grant_type: 'refresh_token',
  client_id: CLIENT_ID,
  organization_id: 'org_test',
};

const signedIn = (refreshToken: string, accessToken = 'access_test') => ({
  user: { id: 'user_test' },
  access_token: accessToken,
  refresh_token: refreshToken,
  organization_id: 'org_test',
});

describe('signing in', () => {
  it('keeps the refresh token in an HttpOnly cookie and out of the reply', async () => {
    workOSReplies(200, signedIn('refresh_first'));

    const response = await authenticate(codeExchange);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: { id: 'user_test' },
      access_token: 'access_test',
      organization_id: 'org_test',
    });
    const cookies = setCookies(response);
    expect(cookies.get(REFRESH_COOKIE)?.value).toBe('refresh_first');
    expect(cookies.get(REFRESH_COOKIE)?.attributes).toEqual(
      expect.arrayContaining([
        'httponly',
        'secure',
        'samesite=strict',
        'path=/',
      ])
    );
    expect(cookies.get(MARKER_COOKIE)?.value).toBe(CLIENT_ID);
    expect(cookies.get(MARKER_COOKIE)?.attributes).not.toContain('httponly');
  });

  it('exchanges the code with WorkOS as a confidential client', async () => {
    workOSReplies(200, signedIn('refresh_first'));

    await authenticate(codeExchange);

    expect(await sentToWorkOS()).toEqual({
      url: 'https://api.workos.com/user_management/authenticate',
      body: { ...codeExchange, client_secret: 'sk_test_sign_in_sessions' },
    });
  });

  it('passes a refused code on and sets no cookie', async () => {
    workOSReplies(400, { error: 'invalid_grant', error_description: 'No.' });

    const response = await authenticate(codeExchange);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'invalid_grant',
      error_description: 'No.',
    });
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe('renewing', () => {
  it('sends the cookie token to WorkOS and rotates the cookie', async () => {
    workOSReplies(200, signedIn('refresh_second', 'access_second'));

    const response = await authenticate(renewal, { cookie: 'refresh_first' });

    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('refresh_token');
    expect((await sentToWorkOS()).body).toEqual({
      ...renewal,
      refresh_token: 'refresh_first',
      client_secret: 'sk_test_sign_in_sessions',
    });
    expect(setCookies(response).get(REFRESH_COOKIE)?.value).toBe(
      'refresh_second'
    );
  });

  it('answers a browser with no cookie as WorkOS would, without calling it', async () => {
    const response = await authenticate(renewal);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'invalid_request',
      error_description: 'Missing refresh token.',
    });
    expect(workOSFetch).not.toHaveBeenCalled();
    expect(setCookies(response).get(MARKER_COOKIE)?.attributes).toContain(
      'max-age=0'
    );
  });

  it.each([400, 501])(
    'drops the cookies when WorkOS refuses the token with a %i AuthKit does not retry',
    async (status) => {
      workOSReplies(status, {
        error: 'invalid_grant',
        error_description: 'Session has already ended.',
      });

      const response = await authenticate(renewal, {
        cookie: 'refresh_ended',
      });

      expect(response.status).toBe(status);
      const cookies = setCookies(response);
      expect(cookies.get(REFRESH_COOKIE)?.value).toBe('');
      expect(cookies.get(REFRESH_COOKIE)?.attributes).toContain('max-age=0');
      expect(cookies.get(MARKER_COOKIE)?.attributes).toContain('max-age=0');
    }
  );

  it.each([
    [501, false],
    [503, true],
  ])(
    'treats a %i error page that is not JSON by its status',
    async (status, keepsCookie) => {
      workOSFetch.mockResolvedValueOnce(
        new Response('<html>error</html>', { status })
      );

      const response = await authenticate(renewal, { cookie: 'refresh_first' });

      expect(response.status).toBe(status);
      expect(setCookies(response).has(REFRESH_COOKIE)).toBe(!keepsCookie);
    }
  );

  it.each([429, 503])(
    'keeps the cookie through a %i, so AuthKit retries',
    async (status) => {
      workOSReplies(status, { error: 'busy' });

      const response = await authenticate(renewal, { cookie: 'refresh_first' });

      expect(response.status).toBe(status);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  );

  it('answers a retryable 502 and keeps the cookie when WorkOS is unreachable', async () => {
    workOSFetch.mockRejectedValueOnce(new TypeError('network down'));

    const response = await authenticate(renewal, { cookie: 'refresh_first' });

    expect(response.status).toBe(502);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe('refusing', () => {
  it.each([
    ['a cross-site request', { 'sec-fetch-site': 'cross-site' }],
    [
      'a same-site request from another app host',
      { 'sec-fetch-site': 'same-site' },
    ],
    ['a form-encoded body', { 'content-type': 'text/plain' }],
  ])('refuses %s without calling WorkOS', async (_, headers) => {
    const response = await authenticate(renewal, {
      cookie: 'refresh_first',
      headers,
    });

    expect(response.status).toBe(403);
    expect(workOSFetch).not.toHaveBeenCalled();
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('refuses another application', async () => {
    const response = await authenticate(
      { ...renewal, client_id: 'client_other' },
      { cookie: 'refresh_first' }
    );

    expect(response.status).toBe(400);
    expect(workOSFetch).not.toHaveBeenCalled();
  });
});

describe('WorkOS pages', () => {
  it('sends sign-in on to WorkOS with the same query', async () => {
    const response = await convexTest(schema, modules).fetch(
      '/user_management/authorize?client_id=client_test&state=%7B%7D'
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://api.workos.com/user_management/authorize?client_id=client_test&state=%7B%7D'
    );
  });

  it('drops the cookies on sign-out before WorkOS ends the session', async () => {
    const response = await convexTest(schema, modules).fetch(
      '/user_management/sessions/logout?session_id=session_test&return_to=https%3A%2F%2Fdev.example%2Fsignout-callback',
      { headers: { cookie: `${REFRESH_COOKIE}=refresh_first` } }
    );

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://api.workos.com/user_management/sessions/logout?session_id=session_test&return_to=https%3A%2F%2Fdev.example%2Fsignout-callback'
    );
    const cookies = setCookies(response);
    expect(cookies.get(REFRESH_COOKIE)?.attributes).toContain('max-age=0');
    expect(cookies.get(MARKER_COOKIE)?.attributes).toContain('max-age=0');
  });

  it('refuses a sign-out started by another site and keeps the cookies', async () => {
    const response = await convexTest(schema, modules).fetch(
      '/user_management/sessions/logout?session_id=session_test',
      { headers: { 'sec-fetch-site': 'cross-site' } }
    );

    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});
