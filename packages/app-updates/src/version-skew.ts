import * as Ref from '@confect/core/Ref';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

/** The update watch checks for a newer build when it hears this. */
export const VERSION_SKEW_SUSPECTED_EVENT =
  'app-updates:version-skew-suspected';

// The Convex client opens every failed call's message this way, as in
// `[CONVEX M(users:update)] [Request ID: …] Server Error`.
const CONVEX_FAILURE_PREFIX = '[CONVEX ';

/**
 * Whether an outdated tab could have caused `error`: Convex refused the call,
 * or answered with an error or a value this build's schemas cannot read.
 * Production redacts the reason to "Server Error", so a renamed function and a
 * bug in a handler look the same here; the version manifest tells them apart.
 * Confect rejects with the same `SchemaError` whether this build failed to
 * encode the args or to decode the reply, so both count; an encode bug then
 * offers a reload only while a newer build is live.
 */
export const isPossibleVersionSkew = (error: unknown): boolean =>
  Schema.isSchemaError(error) ||
  Ref.isConvexError(error) ||
  (Predicate.isError(error) && error.message.startsWith(CONVEX_FAILURE_PREFIX));

/**
 * Reports a backend call that failed outside its declared errors. When an
 * outdated tab could have caused it, the update watch checks for a newer build
 * at once, and the prompt shows if there is one. Unhandled rejections are
 * heard without it.
 */
export function reportPossibleVersionSkew(error: unknown): void {
  if (!isPossibleVersionSkew(error)) return;

  window.dispatchEvent(new Event(VERSION_SKEW_SUSPECTED_EVENT));
}
