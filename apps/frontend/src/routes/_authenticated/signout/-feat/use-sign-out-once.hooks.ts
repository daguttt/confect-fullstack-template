import { useEffect, useRef } from 'react';

import { useAuth } from '@workos-inc/authkit-react';

/** Keep this absolute URL equal to a configured WorkOS sign-out URI. */
function getSignOutCallbackUrl(): string {
  return new URL('/signout-callback', window.location.origin).href;
}

/**
 * Starts WorkOS sign-out once per mount. AuthKit removes local session data
 * before navigation, so Strict Mode's replay would call `signOut` again without
 * a token.
 *
 * `_authenticated` guarantees that AuthKit has loaded an active session here.
 */
export function useSignOutOnce(): void {
  const { signOut } = useAuth();
  const hasStartedSignOutRef = useRef(false);

  useEffect(() => {
    if (hasStartedSignOutRef.current) return;

    hasStartedSignOutRef.current = true;
    const returnTo = getSignOutCallbackUrl();
    // WorkOS returns a sign-out only to a registered Sign-out URI or the
    // homepage, both on localhost for a worktree. On its Tailscale Serve
    // address the session ends in the background and the page goes to the
    // callback itself.
    const isOnTailnetDevServer =
      import.meta.env.DEV && window.location.hostname.endsWith('.ts.net');
    if (isOnTailnetDevServer) {
      void signOut({ returnTo, navigate: false })
        .catch(() => undefined)
        .then(() => window.location.assign(returnTo));
      return;
    }
    signOut({ returnTo });
  }, [signOut]);
}
