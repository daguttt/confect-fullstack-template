import { Outlet, createRootRouteWithContext } from '@tanstack/react-router';
import type { ConvexReactClient } from 'convex/react';

export const Route = createRootRouteWithContext<{
  convex: ConvexReactClient;
}>()({
  component: RootLayout,
});

function RootLayout() {
  return <Outlet />;
}
