// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://box.tail1.ts.net:5175/signout" }
// A worktree's dev server opened through its Tailscale Serve address.
import { cleanup, render } from '@testing-library/react';
import { useAuth } from '@workos-inc/authkit-react';
import { afterEach, expect, it, vi } from 'vitest';

import { useSignOutOnce } from './use-sign-out-once.hooks';

vi.mock('@workos-inc/authkit-react', () => ({ useAuth: vi.fn() }));

afterEach(cleanup);

function SignOutHarness() {
  useSignOutOnce();

  return null;
}

// WorkOS would return a sign-out from a tailnet address to localhost.
it('ends the session without leaving the tailnet address for WorkOS', () => {
  const signOut = vi.fn(() => Promise.resolve());
  vi.mocked(useAuth).mockImplementation((() => ({ signOut })) as never);

  render(<SignOutHarness />);

  expect(signOut).toHaveBeenCalledExactlyOnceWith({
    returnTo: 'https://box.tail1.ts.net:5175/signout-callback',
    navigate: false,
  });
});
