import { ConvexReactClient } from 'convex/react';
import * as Predicate from 'effect/Predicate';

import { env } from '#/env';

const cache: { client: ConvexReactClient | null } = { client: null };

/** Shares one connection, created lazily so importing layers does not open a socket in tests. */
export function getConvexClient(): ConvexReactClient {
  if (Predicate.isNotNull(cache.client)) return cache.client;

  const client = new ConvexReactClient(env.VITE_CONVEX_URI, {
    initialAuthTokenReuse: true,
  });
  cache.client = client;

  return client;
}
