import { Component, type ReactNode, useEffect } from 'react';

import * as Predicate from 'effect/Predicate';
import { RefreshCw } from 'lucide-react';

import { Button } from '@repo/ui';

import { reloadOntoNewBuild } from './app-update-events';
import { appUpdateMessage } from './app-update-prompt.components';
import { useIsAppUpdateAvailable } from './use-is-app-update-available.hooks';
import { reportPossibleVersionSkew } from './version-skew';

type AppErrorBoundaryProps = { appName: string; children: ReactNode };

type AppErrorBoundaryState = { caught: { error: unknown } | null };

/**
 * Shows a recovery screen in place of `children` when they throw while
 * rendering, as a query reply an outdated tab cannot decode does. With a newer
 * build live it offers a reload; otherwise it offers to render them again.
 * For an app with no router error screens of its own to catch it first.
 */
export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  override state: AppErrorBoundaryState = { caught: null };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { caught: { error } };
  }

  override render() {
    if (Predicate.isNull(this.state.caught)) return this.props.children;
    return (
      <AppErrorScreen
        appName={this.props.appName}
        error={this.state.caught.error}
        onTryAgain={() => this.setState({ caught: null })}
      />
    );
  }
}

function AppErrorScreen({
  appName,
  error,
  onTryAgain,
}: {
  appName: string;
  error: unknown;
  onTryAgain: () => void;
}) {
  // Once a newer build is live, a reload takes the place of trying again.
  const isAppUpdateAvailable = useIsAppUpdateAvailable();

  useEffect(() => reportPossibleVersionSkew(error), [error]);

  const { message, retryLabel, onRetry } = isAppUpdateAvailable
    ? {
        message: `${appUpdateMessage(appName)} Reload to get it.`,
        retryLabel: 'Reload',
        onRetry: () => reloadOntoNewBuild('errorScreen'),
      }
    : {
        message: `Something interrupted ${appName}. Try again, or reload the page if it keeps happening.`,
        retryLabel: 'Try again',
        onRetry: onTryAgain,
      };

  return (
    <main
      aria-labelledby="app-error-title"
      className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-4 p-6 text-center"
    >
      <h1 id="app-error-title" className="text-2xl font-bold">
        Something went wrong
      </h1>
      <p className="text-muted-foreground">{message}</p>
      <Button className="h-12 w-full" onClick={onRetry}>
        <RefreshCw aria-hidden />
        {retryLabel}
      </Button>
    </main>
  );
}
