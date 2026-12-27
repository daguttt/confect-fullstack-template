import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import type { Plugin } from 'vite';

import { reloadOnceWithoutFirstScript } from './first-script-reload.ts';
import { RELOADED_FROM_KEY } from './reloaded-from-key.ts';
import { ROUTE_CHUNKS_META_NAME } from './route-chunks-meta.ts';
import {
  VERSION_MANIFEST_FILE_NAME,
  VersionManifestSchema,
} from './version-manifest.ts';

/**
 * Compiles `buildId` in as `import.meta.env.VITE_BUILD_ID`, for the app to
 * pass to `AppUpdatePrompt`, and writes the version manifest that names it at
 * the site root. Pass `undefined` for a dev server or a local build: the
 * manifest is left out and the prompt stays off.
 */
export const versionManifest = (buildId: string | undefined): Plugin => ({
  name: 'version-manifest',
  config: () => ({
    define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(buildId ?? '') },
  }),
  generateBundle() {
    if (Predicate.isUndefined(buildId)) return;
    this.emitFile({
      type: 'asset',
      fileName: VERSION_MANIFEST_FILE_NAME,
      source: JSON.stringify(
        Schema.encodeSync(VersionManifestSchema)({ buildId })
      ),
    });
  },
});

/**
 * Puts a script in `index.html` that reloads the page once when a deploy
 * removed its first script before it loaded, which leaves the tab blank with
 * no app code to notice. Takes the build ID `versionManifest` takes; with
 * `undefined` it adds nothing.
 */
export const firstScriptReload = (buildId: string | undefined) =>
  ({
    name: 'first-script-reload',
    transformIndexHtml: {
      // Before Vite adds the entry script and stylesheet, so this comes first.
      order: 'pre',
      handler: () => {
        if (Predicate.isUndefined(buildId)) return [];
        const recordKey = JSON.stringify(`${RELOADED_FROM_KEY}:${buildId}`);
        return [
          {
            tag: 'script',
            children: `(${reloadOnceWithoutFirstScript.toString()})(${recordKey})`,
            injectTo: 'head' as const,
          },
        ];
      },
    },
  }) satisfies Plugin;

/**
 * Lists the chunks TanStack Router's `autoCodeSplitting` made for routes in a
 * `<meta>` in `index.html`, each by its route file under `src/routes/`, for
 * `fetchRouteChunks` and `fetchRouteChunk`.
 */
export const routeChunks = (): Plugin => ({
  name: 'route-chunks',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, { bundle }) => {
      const entries = Object.values(bundle ?? {}).flatMap((output) => {
        if (output.type !== 'chunk') return [];
        // As `/…/src/routes/_authenticated/reports.tsx?tsr-split=component`.
        const routeFile = output.facadeModuleId?.match(
          /\/src\/routes\/(.+)\.[jt]sx?\?tsr-split=/
        )?.[1];
        const isRouteChunk =
          output.isDynamicEntry && Predicate.isNotUndefined(routeFile);
        return isRouteChunk ? [`${routeFile}=/${output.fileName}`] : [];
      });
      return [
        {
          tag: 'meta',
          attrs: { name: ROUTE_CHUNKS_META_NAME, content: entries.join(' ') },
          injectTo: 'head',
        },
      ];
    },
  },
});
