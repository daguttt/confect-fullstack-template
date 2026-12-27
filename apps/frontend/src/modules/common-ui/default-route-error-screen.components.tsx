import { useEffect } from 'react';

import type { ErrorComponentProps } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import { CircleAlert, RefreshCw } from 'lucide-react';

import { Button, cn } from '@repo/ui';

import { env } from '#/env';

import * as AppUpdates from '#modules/app-updates';

import { APP_NAME } from './app-name.constant';

type DefaultRouteErrorScreenProps = {
  debugMessage?: string;
  icon: LucideIcon;
  tone: 'failure' | 'neutral';
  title: string;
  message: string;
  retryLabel: string;
  onRetry: () => void;
};

export function DefaultRouteErrorComponent({
  error,
  reset,
}: ErrorComponentProps) {
  // With a newer build live, this tab's old code is the likely cause, so the page reloads.
  const { isUpdateAvailable, reload } = AppUpdates.useErrorScreenUpdate();

  useEffect(() => AppUpdates.reportPossibleVersionSkew(error), [error]);

  return (
    <DefaultRouteErrorScreen
      debugMessage={getErrorMessage(error)}
      {...(isUpdateAvailable
        ? {
            icon: RefreshCw,
            tone: 'neutral',
            title: 'A new version is ready',
            message: `Reload to keep using ${APP_NAME}.`,
            retryLabel: 'Reload',
            onRetry: reload,
          }
        : {
            icon: CircleAlert,
            tone: 'failure',
            title: 'Something went wrong',
            message:
              'An unexpected error interrupted this page. Try again, or refresh the page if the problem continues.',
            retryLabel: 'Try again',
            onRetry: reset,
          })}
    />
  );
}

function DefaultRouteErrorScreen({
  debugMessage,
  icon: Icon,
  tone,
  title,
  message,
  retryLabel,
  onRetry,
}: DefaultRouteErrorScreenProps) {
  const shouldShowDeveloperDetails = env.DEV && Boolean(debugMessage);

  return (
    <main className="fixed inset-0 z-50 grid min-h-dvh place-items-center overflow-hidden bg-background px-6 text-foreground">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_28%,hsl(var(--destructive)/0.12),transparent_28%),radial-gradient(circle_at_20%_84%,hsl(var(--primary)/0.12),transparent_26%)]" />
      <div className="pointer-events-none absolute top-1/2 left-1/2 h-136 w-136 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-border/70" />
      <section
        className="relative flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-border/70 bg-card/90 px-7 py-9 text-center shadow-2xl shadow-black/10 backdrop-blur-xl sm:px-10 sm:py-11"
        aria-labelledby="default-route-error-title"
      >
        <div
          className={cn(
            'relative grid size-16 place-items-center rounded-2xl ring-8',
            tone === 'failure'
              ? 'bg-destructive/10 text-destructive ring-destructive/5'
              : 'bg-primary/10 text-primary ring-primary/5'
          )}
        >
          <Icon className="size-9" strokeWidth={1.8} aria-hidden="true" />
        </div>
        <div className="space-y-3">
          <h1 id="default-route-error-title" className="text-lg tracking-tight">
            {title}
          </h1>
          <p className="leading-6 text-balance text-muted-foreground">
            {message}
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
          <Button type="button" size="lg" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            {retryLabel}
          </Button>
        </div>

        {shouldShowDeveloperDetails ? (
          <details className="w-full rounded-2xl bg-muted/50 px-4 py-3 text-left text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium">
              Developer details
            </summary>
            <pre className="mt-3 max-h-36 overflow-auto wrap-break-word whitespace-pre-wrap">
              {debugMessage}
            </pre>
          </details>
        ) : null}
      </section>
    </main>
  );
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return undefined;
}
