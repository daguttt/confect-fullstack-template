# Renew Sign-In Through the App's Own Host

With `devMode` off, AuthKit's browser client (`@workos-inc/authkit-js` 0.20.5) keeps the refresh token in memory and renews through a cookie on `api.workos.com`. That cookie is third-party to the app unless the project pays for a WorkOS custom Authentication API domain, so browsers withhold it: a tab is sent back through sign-in when its access token expires, and so is every reload or new tab. `devMode` avoids this by keeping the refresh token in `localStorage`, where any script on the page can read it.

A deployed build instead calls AuthKit's API on its own host. AuthKit's `apiHostname` is the page's host, and the host forwards `/user_management/*` to the Convex deployment's HTTP actions:

- `POST /user_management/authenticate` exchanges the sign-in code, or renews, with WorkOS as a confidential client, using the deployment's `WORKOS_API_KEY`. The refresh token WorkOS returns goes into an `HttpOnly` cookie, `__Host-app-refresh-token` (`Secure`, `SameSite=Strict`, `Path=/`, no `Domain`), and is removed from the reply the page reads. A renewal reads the token from that cookie. A readable `workos-has-session` cookie holding only the client ID tells AuthKit on a page load that there is a session to renew.
- `GET /user_management/authorize` redirects to WorkOS's own, with the same query.
- `GET /user_management/sessions/logout` deletes both cookies, then redirects to WorkOS's logout, which ends the session.

The cookie is first-party, so third-party cookie rules do not apply to it. A reload or a new tab renews from it and opens signed in, and no page script can read the refresh token.

## Where the host forwards it

- **Production and staging:** `apps/frontend/vercel.json`, once the project has a Convex deployment to name. See [Adding the rewrite](#adding-the-rewrite).
- **PR previews:** the workflow writes the same rewrite to the preview's own backend into its prebuilt routes, and checks that the backend answers it.
- **`vite preview` in a worktree:** `preview.proxy` forwards it to the worktree's `CONVEX_SITE_URL`. Test sign-in on the Tailscale HTTPS address, because the cookie is `Secure`.
- **The dev server** keeps `devMode` on and the refresh token in `localStorage`.

## Adding the rewrite

The template ships without this rewrite because it has no deployment URL to point at. **Until a project adds it, a deployed build gets `index.html` for `/user_management/*` and cannot sign in.** Use the deployment's `.convex.site` URL, not `.convex.cloud`.

In the `routes` of `apps/frontend/vercel.json`, add this entry after `{ "handle": "filesystem" }` and before the `/index.html` fallback:

```json
{
    "src": "^/user_management/(.*)$",
    "dest": "https://<production-deployment>.convex.site/user_management/$1",
    "check": true
}
```

If one Vercel project serves both staging and production, add one entry per deployment and limit each to its host:

```json
{
    "src": "^/user_management/(.*)$",
    "dest": "https://<staging-deployment>.convex.site/user_management/$1",
    "has": [{ "type": "host", "value": "staging\\.example\\.com" }],
    "check": true
}
```

## Why it holds

- **CSRF.** The cookie is `SameSite=Strict` and host-only. The authenticate endpoint refuses a body that is not `application/json`, which a cross-origin page can only send after a CORS preflight it never passes, and refuses a request whose `Sec-Fetch-Site` is present and not `same-origin`. It refuses any client ID but the deployment's `WORKOS_CLIENT_ID`. The sign-out endpoint refuses a request another site started.
- **Two tabs renewing at once.** AuthKit takes a Web Lock across the origin's tabs before it renews, so renewals run one after another and each sends the cookie as the last one left it. The endpoint stores whatever refresh token WorkOS returns.
- **Sign-out.** It deletes both cookies before WorkOS ends the session, so the browser cannot renew whatever WorkOS answers. Another open tab keeps its in-memory access token until it expires; its next renewal finds no cookie and it goes to sign-in.
- **A dead session.** A renewal WorkOS refuses, or one with no cookie, deletes both cookies, so AuthKit signs the tab out. A timeout, a rate limit, or a server error keeps the cookie and answers a status AuthKit retries.

## Considered options

- **A WorkOS custom Authentication API domain.** It does the same with no code, but it is a paid add-on.
- **`devMode` on in every build.** Free, but it leaves the refresh token in `localStorage`.
- **A Vercel Function on the app's host.** It would need its own runtime, settings, and tests beside the backend that already holds `WORKOS_API_KEY` and `WORKOS_CLIENT_ID`.

## Consequences

- `vercel.json` names each Convex deployment. Moving the app to another deployment means changing it there too.
- A host no rewrite covers, such as a raw `*.vercel.app` URL when the rewrites are limited by host, cannot sign in.
- The refresh token passes through Vercel to the backend on a sign-in or renewal. The backend must never log it.
- A script injected into the app could still start a sign-in of its own and exchange the code with WorkOS directly. This protects the token the app holds, not every way a running script can get one.
