// @vitest-environment jsdom
import {
  LoginRequiredError,
  createClient,
  getClaims,
} from '@workos-inc/authkit-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function accessToken(organizationId: string, name: string) {
  const encode = (value: unknown) =>
    btoa(
      String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value)))
    )
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');

  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    sid: 'session_test',
    iat: 1_000,
    exp: 4_600,
    org_id: organizationId,
    org_name: name,
  })}.test-signature`;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('AuthKit client compatibility', () => {
  it('preserves UTF-8 organization claims', () => {
    expect(
      getClaims<{ org_name: string }>(accessToken('org_test', 'Peñón 🐾'))
        .org_name
    ).toBe('Peñón 🐾');
  });

  it('exchanges a login code, refreshes, switches organization and ends the session', async () => {
    const initialToken = accessToken('org_first', 'Peñón 🐾');
    const refreshedToken = accessToken('org_first', 'Peñón refreshed');
    const switchedToken = accessToken('org_second', '第二のリゾート');
    const response = (token: string, organizationId: string) =>
      Response.json({
        user: { id: 'user_test', first_name: 'José' },
        access_token: token,
        refresh_token: 'refresh_test',
        organization_id: organizationId,
      });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected network request'))
      .mockResolvedValueOnce(response(initialToken, 'org_first'))
      .mockResolvedValueOnce(response(refreshedToken, 'org_first'))
      .mockResolvedValueOnce(response(switchedToken, 'org_second'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const request = (index: number) => {
      const call = fetchMock.mock.calls[index];
      if (!call) throw new Error(`Missing request ${index}`);
      return new Request(...call);
    };
    vi.stubGlobal('fetch', fetchMock);
    history.replaceState(null, '', '/callback?code=test_code&keep=yes');
    sessionStorage.setItem('workos:code-verifier', 'test_verifier');

    const client = await createClient('client_test', {
      devMode: true,
      redirectUri: `${location.origin}/callback`,
    });

    try {
      expect(client.getUser()).toMatchObject({
        id: 'user_test',
        firstName: 'José',
      });
      expect(await client.getAccessToken()).toBe(initialToken);
      expect(location.search).toBe('?keep=yes');
      expect(sessionStorage.getItem('workos:code-verifier')).toBeNull();
      expect(await request(0).json()).toEqual({
        code: 'test_code',
        client_id: 'client_test',
        grant_type: 'authorization_code',
        code_verifier: 'test_verifier',
      });

      expect(await client.getAccessToken({ forceRefresh: true })).toBe(
        refreshedToken
      );
      expect(await request(1).json()).toMatchObject({
        grant_type: 'refresh_token',
        organization_id: 'org_first',
        refresh_token: 'refresh_test',
      });

      await client.switchToOrganization({ organizationId: 'org_second' });
      expect(getClaims(await client.getAccessToken())).toMatchObject({
        org_id: 'org_second',
        org_name: '第二のリゾート',
      });
      expect(await request(2).json()).toMatchObject({
        organization_id: 'org_second',
      });

      await client.signOut({ navigate: false });
      expect(request(3).url).toBe(
        'https://api.workos.com/user_management/sessions/logout?session_id=session_test'
      );
      expect(
        localStorage.getItem('workos:refresh-token:client_test')
      ).toBeNull();
      expect(client.getUser()).toBeNull();
      await expect(client.getAccessToken()).rejects.toBeInstanceOf(
        LoginRequiredError
      );
      expect(fetchMock).toHaveBeenCalledTimes(4);
    } finally {
      client.dispose();
    }
  });

  it('signs in, renews and signs out through the app host without holding the refresh token', async () => {
    const response = (token: string) =>
      Response.json({
        user: { id: 'user_test', first_name: 'José' },
        access_token: token,
        organization_id: 'org_first',
      });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected network request'))
      .mockResolvedValueOnce(response(accessToken('org_first', 'First')))
      .mockResolvedValueOnce(response(accessToken('org_first', 'Renewed')))
      .mockResolvedValueOnce(response(accessToken('org_first', 'Reloaded')));
    const request = (index: number) => {
      const call = fetchMock.mock.calls[index];
      if (!call) throw new Error(`Missing request ${index}`);
      return new Request(...call);
    };
    vi.stubGlobal('fetch', fetchMock);
    const appHost = {
      devMode: false,
      apiHostname: 'app.example.test',
      https: true,
      redirectUri: `${location.origin}/callback`,
    };
    history.replaceState(null, '', '/callback?code=test_code');
    sessionStorage.setItem('workos:code-verifier', 'test_verifier');

    const client = await createClient('client_test', appHost);
    try {
      expect(request(0).url).toBe(
        'https://app.example.test/user_management/authenticate'
      );
      expect(request(0).credentials).toBe('include');

      await client.getAccessToken({ forceRefresh: true });
      expect(request(1).url).toBe(
        'https://app.example.test/user_management/authenticate'
      );
      expect(request(1).credentials).toBe('include');
      expect(await request(1).json()).toEqual({
        client_id: 'client_test',
        grant_type: 'refresh_token',
        organization_id: 'org_first',
      });
      expect(Object.keys(localStorage)).toEqual([]);

      const signInUrl = new URL(await client.getSignInUrl());
      expect(`${signInUrl.origin}${signInUrl.pathname}`).toBe(
        'https://app.example.test/user_management/authorize'
      );
    } finally {
      client.dispose();
    }

    // A reload renews from the cookie when the readable marker names this client.
    history.replaceState(null, '', '/');
    document.cookie = 'workos-has-session=client_test';
    const reloaded = await createClient('client_test', appHost);
    try {
      expect(request(2).url).toBe(
        'https://app.example.test/user_management/authenticate'
      );
      expect(reloaded.getUser()).toMatchObject({ id: 'user_test' });
      reloaded.signOut({ navigate: false }).catch(() => undefined);
      expect(request(3).url).toMatch(
        /^https:\/\/app\.example\.test\/user_management\/sessions\/logout\?session_id=session_test/
      );
    } finally {
      document.cookie = 'workos-has-session=; max-age=0';
      reloaded.dispose();
    }
  });
});
