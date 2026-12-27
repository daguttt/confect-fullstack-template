# Working in a Linked Git Worktree

The linked worktree setup provisions isolated Convex and WorkOS development environments for this checkout. The Convex deployment expires five days after it is created, and the WorkOS environment is a disposable unclaimed environment scoped to this worktree.

## Verification

You are allowed and encouraged to verify changes end-to-end with computer use or Chrome in addition to automated tests. The environment is isolated, so you may sign in, navigate through the application, create test data, and exercise the workflows needed to validate your changes.

Start the application in a persistent terminal session with streamed logs:

```bash
pnpm dev:agent
```

Leave the command running while you verify the application. The streamed output keeps frontend, backend, and dependency logs readable without interacting with the Turborepo TUI. Stop the session with `Ctrl-C` after verification.

For backend-only work, use `pnpm dev:backend:agent`. Both commands start the Confect codegen watcher alongside the Convex development server.

The setup summary prints the frontend URL. You can also find its port in the root `.env.local` file as `VITE_DEV_SERVER_PORT`; open `http://localhost:<VITE_DEV_SERVER_PORT>/` for browser or computer-use verification.

### On another device through Tailscale

When this machine is on a tailnet, `pnpm setup:worktree` also serves the frontend with Tailscale Serve at `https://<machine>.<tailnet>.ts.net:<VITE_DEV_SERVER_PORT>` and prints that address, so a phone or another computer on the tailnet can open it. Without Tailscale, setup says why it skipped phone access and the frontend stays on localhost; nothing else changes.

One-time setup:

1. Install Tailscale on this machine, run `sudo tailscale up`, then `sudo tailscale set --operator=$USER` so setup can manage Serve without sudo.
2. In the Tailscale admin console's DNS page, turn on MagicDNS and HTTPS Certificates. The machine name is published in public certificate logs.
3. Install the Tailscale app on the phone and sign in to the same tailnet.

Rerun `pnpm setup:worktree` in an existing worktree to add its address.

- Setup registers the address as a further AuthKit redirect URI and CORS origin, beside localhost, and records `FRONTEND_TAILNET_HOST` in the root `.env.local` once Serve accepts it. It never replaces a Serve route it did not make.
- Serve proxies to `127.0.0.1:<port>`, where Vite listens; a LAN address does not reach the frontend. `pnpm dev:agent` prints `http://localhost:<port>/` as `Local` and the tailnet address as `Network`.
- On the tailnet address, the dev server's sign-out ends the WorkOS session in the background and goes to `/signout-callback` on that address, because WorkOS would return it to the homepage on localhost.
- Teardown stops the address only where `.env.local` records it and Serve still proxies the port, and keeps one another worktree also records. If it cannot ask Tailscale, it stops before changing anything; start Tailscale and retry, or delete `FRONTEND_TAILNET_HOST` from `.env.local` to skip it.

### First-party sign-in with `vite preview`

The dev server keeps the AuthKit refresh token in `localStorage`. A production build keeps it in an HttpOnly cookie on its own host, as deployed builds do ([ADR 0006](../adr/0006-renew-sign-in-through-the-apps-own-host.md)). To test that path, stop the dev server, then build and preview on the worktree's port:

```bash
NODE_ENV=production pnpm -F @repo/frontend build
pnpm -F @repo/frontend preview --host 127.0.0.1 --port <VITE_DEV_SERVER_PORT>
```

`preview.proxy` forwards `/user_management/*` to the worktree's `CONVEX_SITE_URL`. The cookie is `Secure`, so sign in on the Tailscale HTTPS address. Sign-out from a preview goes through WorkOS and lands on localhost, as described below.

### Sign-out lands through the app homepage URL

Neither the WorkOS CLI nor its API can provision a Sign-out URI in an unclaimed environment, so WorkOS still rejects the `return_to` the application asks for. What it does accept from an API key is the app homepage URL, and that is where it sends the browser whenever `return_to` is absent or not a permitted Sign-out URI. `pnpm setup:worktree` therefore sets the homepage to `http://localhost:<port>/signout-callback`, so the fallback lands on the application's sign-out callback screen, which sends the browser to the landing page once AuthKit reports no user.

This homepage points at a callback route only because the environment is disposable. Staging and production register their own Sign-out URIs and must keep their real homepage URLs.

The landing page is a convenience. Sign-out is still verified by its durable signals:

- the browser reaches `api.workos.com/user_management/sessions/logout`, not the application's callback directly;
- `GET /user_management/users/<id>/sessions` no longer lists the session as active;
- the AuthKit root stays on the authentication page instead of silently returning a code to `/callback`; and
- `workos:refresh-token:<clientId>` is gone from `localStorage` — read it from a static path such as `/favicon.ico`, since loading an application route restarts the AuthKit client.

## Development accounts

`developmentSeeder:seed` creates these accounts in the worktree's WorkOS environment and syncs them into Convex:

| Access | Email               | Password              |
| ------ | ------------------- | --------------------- |
| Agent  | `agent@example.org` | `dev-account-agent&1` |
| Human  | `human@example.org` | `dev-account-human&1` |

Sign in with email and password on the AuthKit page. Add accounts in `packages/backend/src/confect/modules/developmentSeeder/domain/accounts.ts` once the app has roles; keep them idempotent, because setup reseeds on every run.

## Environment lifecycle

`pnpm setup:worktree` installs dependencies, provisions and selects the isolated Convex deployment, provisions an unclaimed WorkOS environment, serves the frontend on the tailnet when it can, configures its login callbacks, CORS origins, and app homepage URL, creates or recovers its webhook endpoint, runs Confect codegen, pushes the generated backend, and runs `developmentSeeder:seed`. It is implemented in `packages/scripts/src/worktree/setup.ts`.

Environment values and credentials are written to the ignored root `.env.local` file (mode `0600`) and to the selected Convex deployment. There is no manifest file: everything the teardown needs is in `.env.local` (`WORKOS_LOCAL_ENV_NAME`, and `FRONTEND_TAILNET_HOST` with `VITE_DEV_SERVER_PORT` when setup served the frontend on the tailnet), and the rest is derived from the git dir. Do not copy credentials into tracked files or reuse them outside this worktree.

The WorkOS API key exists only in the response that created it — it cannot be re-read or rotated. Setup persists it to `.env.local` immediately, so a failed run can be re-run and will resume from those credentials instead of provisioning a second environment.

Before removing the linked worktree, stop any running development command (`pnpm dev:agent` or `pnpm dev:backend:agent`) and run:

```bash
pnpm teardown:worktree --yes
```

Use `pnpm teardown:worktree --dry-run` first when you need to inspect the exact plan. Teardown stops the worktree's Tailscale Serve address when setup recorded one, deletes its Convex deployment, forgets its WorkOS environment from the local CLI registry and deletes `.env.local`. It deletes the deployment through the Convex Platform API with the login in `~/.convex/config.json`, and only when Convex reports a dev deployment with the worktree's own `dev/worktree-<id>` reference that is not the project default, so a selection copied from the main checkout is left alone. A failed deletion leaves `.env.local` in place for a rerun. The WorkOS environment is not destroyed: it stays unclaimed and is abandoned. Running teardown twice succeeds both times.

The two halves can still outlive each other. The Convex deployment reference is derived from the git dir, so `deployment select` finds the same populated deployment on every run, while the WorkOS credentials live only in `.env.local`. When `.env.local` is lost without a teardown, or teardown left the deployment because Convex did not report it as this worktree's, re-running setup pairs the surviving deployment with a _fresh_ WorkOS environment, and every local `externalId` points at a retired one. The seeder reconciles that drift rather than failing on it: `users.upsertFromWorkOS` matches the development accounts by email and repoints them at whatever the current environment holds.

If the worktree was already removed, its WorkOS environment name is gone with its `.env.local` and cannot be resolved. Run `pnpm teardown:worktree gc` to review local WorkOS CLI profiles alongside the worktrees that still exist, then run `pnpm teardown:worktree gc --prune` to forget every profile no readable live worktree claims. Setup and GC share the registry lock, and setup persists a fresh claim before releasing it, so pruning is safe while another worktree is being provisioned.

The WorkOS CLI registry is machine-wide, so `gc --prune` also treats profiles provisioned by other repositories on this machine as unclaimed. Review the `gc` report before pruning when another project uses the same worktree tooling.
