import path from 'node:path';

import babel from '@rolldown/plugin-babel';
import { createEnv } from '@t3-oss/env-core';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import type { DotenvPopulateInput } from 'dotenv-expand';
import { expand } from 'dotenv-expand';
import * as Predicate from 'effect/Predicate';
import { defineConfig, loadEnv } from 'vite';

import { firstScriptReload, versionManifest } from '@repo/app-updates/vite';

import * as Env from './src/modules/env/index.ts';

const rootMonorepoDir = path.resolve(import.meta.dirname, '../..');
const DEFAULT_VITE_DEV_SERVER_PORT = 5173;

const definedProcessEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] =>
      Predicate.isNotUndefined(entry[1])
    )
  );

function expandProcessEnv(prefix = 'VITE_') {
  const parsed = Object.fromEntries(
    Object.entries(definedProcessEnv()).filter(
      (entry): entry is [string, string] =>
        entry[0].startsWith(prefix) && Predicate.isNotUndefined(entry[1])
    )
  );
  const processEnv: DotenvPopulateInput = definedProcessEnv();

  expand({ parsed, processEnv });

  for (const [key, value] of Object.entries(parsed)) {
    process.env[key] = value;
  }

  return parsed;
}

export default defineConfig(({ command, mode }) => {
  const loadedEnv = loadEnv(mode, rootMonorepoDir, '');
  const runtimeEnv = {
    ...loadedEnv,
    ...expandProcessEnv(),
  };

  const env = createEnv({
    runtimeEnv,
    clientPrefix: 'VITE_',
    client: Env.clientSchema,
    server: Env.buildSchema,
    emptyStringAsUndefined: true,
  });

  // A redeploy of one commit can ship different chunks, so the deployment joins the commit.
  const buildId = (() => {
    const commitSha = env.VERCEL_GIT_COMMIT_SHA;
    if (command !== 'build') return undefined;
    if (Predicate.isUndefined(commitSha)) return undefined;
    return Predicate.isUndefined(env.VERCEL_DEPLOYMENT_ID)
      ? commitSha
      : `${commitSha}-${env.VERCEL_DEPLOYMENT_ID}`;
  })();

  const port = env.VITE_DEV_SERVER_PORT ?? DEFAULT_VITE_DEV_SERVER_PORT;
  // The tailnet host `pnpm setup:worktree` recorded once Tailscale Serve
  // proxied this port.
  const tailnetHost: string | undefined =
    loadedEnv.FRONTEND_TAILNET_HOST || undefined;
  // The worktree's Convex deployment, whose HTTP actions serve AuthKit's API.
  const convexSiteUrl: string | undefined =
    loadedEnv.CONVEX_SITE_URL || undefined;

  return {
    envDir: rootMonorepoDir,
    // A worktree's Tailscale Serve address, `https://<machine>.ts.net:<port>`,
    // proxies to 127.0.0.1 and holds the same port on the tailnet address, so
    // the dev server listens on 127.0.0.1 alone and accepts that host too.
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      allowedHosts: ['.ts.net'],
    },
    // `vite preview` serves a production build, which calls AuthKit's API on
    // its own host, so forward it to the backend as the deployed host does.
    preview: Predicate.isUndefined(convexSiteUrl)
      ? {}
      : {
          proxy: {
            '/user_management/': { target: convexSiteUrl, changeOrigin: true },
          },
        },
    resolve: {
      alias: {
        '#modules': path.resolve(import.meta.dirname, 'src/modules'),
        '#routes': path.resolve(import.meta.dirname, 'src/routes'),
        '#': path.resolve(import.meta.dirname, 'src'),
      },
    },
    plugins: [
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
        routeFileIgnorePrefix: '-',
      }),
      react({
        include:
          /\/(apps\/frontend|packages\/(ui|app-updates))\/src\/.*\.[jt]sx?$/,
      }),
      babel({
        plugins: command === 'serve' ? ['@locator/babel-jsx/dist'] : [],
        presets: [reactCompilerPreset()],
      }),
      tailwindcss(),
      versionManifest(buildId),
      firstScriptReload(buildId),
      // Prints the addresses AuthKit accepts: localhost rather than the
      // 127.0.0.1 the server binds, and the worktree's Tailscale Serve address.
      {
        name: 'print-sign-in-addresses',
        apply: 'serve',
        configureServer(server) {
          const printUrls = server.printUrls.bind(server);
          server.printUrls = () => {
            const tailnetUrls = Predicate.isUndefined(tailnetHost)
              ? []
              : [`https://${tailnetHost}:${port}/`];
            server.resolvedUrls = {
              local: [`http://localhost:${port}/`],
              network: tailnetUrls,
              networkInterfaceNames: tailnetUrls.map(() => 'Tailscale Serve'),
            };
            printUrls();
          };
        },
      },
    ],
  };
});
