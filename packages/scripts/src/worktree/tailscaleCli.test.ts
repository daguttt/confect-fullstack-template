import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as PlatformError from 'effect/PlatformError';

import * as TailscaleCli from './tailscaleCli.ts';
import * as TestSpawner from './testSpawner.ts';

const withRecorded = <A, E>(
  use: (
    cli: TailscaleCli.TailscaleCli['Service'],
    calls: Array<TestSpawner.RecordedInvocation>
  ) => Effect.Effect<A, E>,
  response: TestSpawner.RecordedResponse = {}
) => {
  const calls: Array<TestSpawner.RecordedInvocation> = [];
  return Effect.gen(function* () {
    return yield* use(yield* TailscaleCli.TailscaleCli, calls);
  }).pipe(
    Effect.provide(
      TailscaleCli.TailscaleCli.layer.pipe(
        Layer.provide(TestSpawner.recordedSpawnerLayer(() => response, calls))
      )
    )
  );
};

const status = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    BackendState: 'Running',
    Self: { DNSName: 'box.tail1.ts.net.', HostName: 'box' },
    CertDomains: ['box.tail1.ts.net'],
    ...overrides,
  });

it.effect('names the machine on a tailnet that issues certificates', () =>
  withRecorded(
    (cli) =>
      Effect.gen(function* () {
        expect(yield* cli.tailnetHost).toBe('box.tail1.ts.net');
      }),
    { stdout: status() }
  )
);

for (const [why, response, reason] of [
  [
    'is logged out',
    { stdout: status({ BackendState: 'NeedsLogin', CertDomains: null }) },
    'tailscale up',
  ],
  [
    'has no HTTPS certificates',
    { stdout: status({ CertDomains: null }) },
    'HTTPS Certificates',
  ],
  ['has a stopped daemon', { exitCode: 1, stderr: 'not running' }, 'exit 1'],
  [
    'is not installed',
    {
      spawnError: PlatformError.systemError({
        _tag: 'NotFound',
        module: 'ChildProcess',
        method: 'spawn',
      }),
    },
    'not installed',
  ],
] as const)
  it.effect(`explains why there is no tailnet host when Tailscale ${why}`, () =>
    withRecorded(
      (cli) =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(cli.tailnetHost);
          expect(error.message).toContain(reason);
        }),
      response
    )
  );

it.effect('serves the dev server port in the background', () =>
  withRecorded((cli, calls) =>
    Effect.gen(function* () {
      yield* cli.serve(6123);
      expect(calls[0]?.args).toStrictEqual([
        'serve',
        '--bg',
        '--yes',
        '--https=6123',
        'http://127.0.0.1:6123',
      ]);
    })
  )
);

const serveStatus = (proxy: string) =>
  JSON.stringify({
    TCP: { '6123': { HTTPS: true } },
    Web: { 'box.tail1.ts.net:6123': { Handlers: { '/': { Proxy: proxy } } } },
  });

for (const [route, stdout] of [
  ['dev-server', serveStatus('http://127.0.0.1:6123')],
  ['other', serveStatus('http://127.0.0.1:9000')],
  ['none', '{}'],
  [
    'other',
    JSON.stringify({ Foreground: { session: { TCP: { '6123': {} } } } }),
  ],
] as const)
  it.effect(`reads a ${route} route on the port`, () =>
    withRecorded(
      (cli) =>
        Effect.gen(function* () {
          expect(yield* cli.serveRoute('box.tail1.ts.net', 6123)).toBe(route);
        }),
      { stdout }
    )
  );

it.effect('lists every port Serve holds, foreground sessions included', () =>
  withRecorded(
    (cli) =>
      Effect.gen(function* () {
        expect([...(yield* cli.servedPorts)]).toStrictEqual([6123, 6923]);
      }),
    {
      stdout: JSON.stringify({
        TCP: { '6123': { HTTPS: true } },
        Foreground: { session: { TCP: { '6923': { HTTPS: true } } } },
      }),
    }
  )
);

it.effect('stops only the root mount it served', () =>
  withRecorded((cli, calls) =>
    Effect.gen(function* () {
      yield* cli.serveOff(6123);
      expect(calls[0]?.args).toStrictEqual([
        'serve',
        '--https=6123',
        '--set-path=/',
        'off',
      ]);
    })
  )
);
