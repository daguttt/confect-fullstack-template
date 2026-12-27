import './index.css';

import { StrictMode } from 'react';

import { RegistryProvider } from '@effect/atom-react';
import { AuthKitProvider } from '@workos-inc/authkit-react';
import { ConvexProviderWithAuth } from 'convex/react';
import { Duration } from 'effect';
import { createRoot } from 'react-dom/client';

import { Toaster, tw, useIsMobile } from '@repo/ui';

import * as AppUpdates from '#modules/app-updates';
import * as Authentication from '#modules/authentication';
import * as CommonUI from '#modules/common-ui';
import * as ConfectClient from '#modules/confect-client';

import { App } from './App';
import { env } from './env';

const convex = ConfectClient.getConvexClient();

// A build calls AuthKit's API on its own host, which keeps the refresh token
// in an HttpOnly cookie no page script can read. The dev server keeps it in
// localStorage, on localhost and on a tailnet address alike.
const authKitApi = import.meta.env.DEV
  ? { devMode: true }
  : {
      devMode: false,
      apiHostname: window.location.hostname,
      port: window.location.port ? Number(window.location.port) : undefined,
      https: window.location.protocol === 'https:',
    };

/*
  Sonner takes a single position rather than a media query, so the mobile
  placement needs a component to read the viewport from. `bottom-right` is
  Sonner's own default, restated here because the ternary has to name both.

  `theme` is pinned to light because the app has no dark mode yet. Left to
  decide for itself, Sonner reads the OS `prefers-color-scheme` and renders a
  dark toast over the light app. When dark mode lands, this is where the
  resolved app theme goes.

  The 48px clearance keeps mobile toasts below the page header. Sonner switches
  from `offset` to `mobileOffset` at 600px, while the app treats widths below
  768px as mobile, so both offsets must match. Sonner's unlayered 13px rule
  requires the important font utility.
*/
const MOBILE_TOAST_OFFSET = { top: 48 };

function AppToaster() {
  const isMobile = useIsMobile();

  return (
    <Toaster
      richColors
      theme="light"
      position={isMobile ? 'top-center' : 'bottom-right'}
      offset={isMobile ? MOBILE_TOAST_OFFSET : undefined}
      mobileOffset={isMobile ? MOBILE_TOAST_OFFSET : undefined}
      toastOptions={{
        classNames: { toast: isMobile ? tw`text-base!` : undefined },
      }}
    />
  );
}

// Render the app
const rootElement = document.getElementById('root')!;
if (!rootElement.innerHTML) {
  const root = createRoot(rootElement);
  root.render(
    <StrictMode>
      {/*
        The default context registry's 400 ms idle TTL is short enough that an
        ordinary remount could land on either side of it, making atom state loss
        timing-dependent.
      */}
      <RegistryProvider defaultIdleTTL={Duration.toMillis('5 minutes')}>
        <AuthKitProvider
          clientId={env.VITE_WORKOS_CLIENT_ID}
          redirectUri={`${window.location.origin}/callback`}
          {...authKitApi}
        >
          <ConvexProviderWithAuth
            client={convex}
            useAuth={Authentication.useConvexAuthFromWorkOS}
          >
            {/* Catches what the router's own error screens cannot. */}
            <AppUpdates.AppErrorBoundary appName={CommonUI.APP_NAME}>
              <App convex={convex} />
            </AppUpdates.AppErrorBoundary>
            <AppToaster />
            <AppUpdates.AppUpdatePrompt
              appName={CommonUI.APP_NAME}
              buildId={env.VITE_BUILD_ID}
            />
          </ConvexProviderWithAuth>
        </AuthKitProvider>
      </RegistryProvider>
    </StrictMode>
  );
}
