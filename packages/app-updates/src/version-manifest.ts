import * as Schema from 'effect/Schema';

/** The `versionManifest` Vite plugin writes it at the site root, and the update watch fetches it. */
export const VERSION_MANIFEST_FILE_NAME = 'version.json';

export const VersionManifestSchema = Schema.Struct({ buildId: Schema.String });
