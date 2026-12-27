/**
 * Tailscale Serve gives a worktree's dev server an HTTPS tailnet address,
 * `https://<machine>.<tailnet>.ts.net:<port>`, so a phone on the tailnet can
 * open it. The address reuses the dev server's port number.
 */
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import * as Spawner from 'effect/process/ChildProcessSpawner';

import * as CliRunner from './cliRunner.ts';

export { TailscaleCli, TailscaleCliError };

const TAILSCALE_CLI = 'tailscale';

class TailscaleCliError extends Schema.TaggedError<TailscaleCliError>()(
  'TailscaleCliError',
  { message: Schema.String }
) {}

/** Serve proxies to 127.0.0.1, where the dev server listens. */
const localTarget = (port: number) => `http://127.0.0.1:${port}`;

const StatusSchema = Schema.fromJsonString(
  Schema.Struct({
    BackendState: Schema.String,
    Self: Schema.optionalKey(
      Schema.NullOr(Schema.Struct({ DNSName: Schema.String }))
    ),
    CertDomains: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  })
);

const ServeStatusSchema = Schema.fromJsonString(
  Schema.Struct({
    TCP: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    // A foreground `tailscale serve` session's listeners, by session.
    Foreground: Schema.optionalKey(
      Schema.Record(
        Schema.String,
        Schema.Struct({
          TCP: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
        })
      )
    ),
    Web: Schema.optionalKey(
      Schema.Record(
        Schema.String,
        Schema.Struct({
          Handlers: Schema.optionalKey(
            Schema.Record(
              Schema.String,
              Schema.Struct({ Proxy: Schema.optionalKey(Schema.String) })
            )
          ),
        })
      )
    ),
  })
);

class TailscaleCli extends Context.Service<
  TailscaleCli,
  {
    /** This machine's MagicDNS name, when it can serve HTTPS on the tailnet. */
    readonly tailnetHost: Effect.Effect<string, TailscaleCliError>;
    /** Proxies the tailnet address to the dev server, across reboots. */
    readonly serve: (port: number) => Effect.Effect<void, TailscaleCliError>;
    /**
     * What Serve does on this port: nothing, proxy `/` to the dev server as
     * `serve` sets up, or anything else, such as another app's route.
     */
    readonly serveRoute: (
      host: string,
      port: number
    ) => Effect.Effect<'none' | 'dev-server' | 'other', TailscaleCliError>;
    /** Every port Serve holds on the tailnet, whoever set it up. */
    readonly servedPorts: Effect.Effect<ReadonlySet<number>, TailscaleCliError>;
    /** Stops only the root mount `serve` created on this port. */
    readonly serveOff: (port: number) => Effect.Effect<void, TailscaleCliError>;
  }
>()('@repo/scripts/worktree/TailscaleCli') {
  static readonly layer: Layer.Layer<
    TailscaleCli,
    never,
    Spawner.ChildProcessSpawner
  > = Layer.effect(
    TailscaleCli,
    Effect.gen(function* () {
      const runCli = yield* CliRunner.make;

      const run = Effect.fn('runTailscaleCli')(function* (
        args: ReadonlyArray<string>
      ) {
        const result = yield* runCli({ command: TAILSCALE_CLI, args }).pipe(
          Effect.mapError(
            () =>
              new TailscaleCliError({
                message: 'The Tailscale CLI is not installed.',
              })
          )
        );
        if (result.exitCode !== 0)
          return yield* new TailscaleCliError({
            message:
              `tailscale ${args.join(' ')} failed (exit ${result.exitCode}). ${result.stderr.trim()}`.trim(),
          });
        return result.stdout;
      });

      const undecodable = (args: string) => () =>
        new TailscaleCliError({
          message: `tailscale ${args} returned an unrecognised response.`,
        });

      const tailnetHost = Effect.gen(function* () {
        const status = yield* Schema.decodeEffect(StatusSchema)(
          yield* run(['status', '--json'])
        ).pipe(Effect.mapError(undecodable('status --json')));
        if (status.BackendState !== 'Running')
          return yield* new TailscaleCliError({
            message: `Tailscale is ${status.BackendState}. Run \`sudo tailscale up\` to join the tailnet.`,
          });
        const host = status.Self?.DNSName.replace(/\.$/, '') ?? '';
        const hasCertificate = status.CertDomains?.includes(host) === true;
        if (!hasCertificate)
          return yield* new TailscaleCliError({
            message:
              'The tailnet has no HTTPS certificates. Turn on MagicDNS and HTTPS Certificates in the Tailscale admin console.',
          });
        return host;
      });

      const serveStatus = Effect.gen(function* () {
        return yield* Schema.decodeEffect(ServeStatusSchema)(
          yield* run(['serve', 'status', '--json'])
        ).pipe(Effect.mapError(undecodable('serve status --json')));
      });

      // Background routes and foreground sessions both hold their ports.
      const servedPorts = Effect.map(
        serveStatus,
        (served) =>
          new Set(
            [
              served.TCP,
              ...Object.values(served.Foreground ?? {}).map(
                (session) => session.TCP
              ),
            ].flatMap((listeners) => Object.keys(listeners ?? {}).map(Number))
          )
      );

      return TailscaleCli.of({
        tailnetHost,
        servedPorts,
        // A tailnet without Serve makes the CLI wait for it to be enabled.
        serve: Effect.fn('tailscaleServe')(function* (port) {
          yield* run([
            'serve',
            '--bg',
            '--yes',
            `--https=${port}`,
            localTarget(port),
          ]).pipe(
            Effect.timeoutOrElse({
              duration: '30 seconds',
              orElse: () =>
                Effect.fail(
                  new TailscaleCliError({
                    message:
                      'tailscale serve did not finish. Enable Serve for the tailnet in the Tailscale admin console.',
                  })
                ),
            })
          );
        }),
        serveRoute: Effect.fn('tailscaleServeRoute')(function* (host, port) {
          const served = yield* serveStatus;
          const isForeground = Object.values(served.Foreground ?? {}).some(
            (session) => Predicate.isNotUndefined(session.TCP?.[String(port)])
          );
          const proxy = served.Web?.[`${host}:${port}`]?.Handlers?.['/']?.Proxy;
          if (isForeground) return 'other';
          if (proxy === localTarget(port)) return 'dev-server';
          return Predicate.isUndefined(served.TCP?.[String(port)])
            ? 'none'
            : 'other';
        }),
        serveOff: Effect.fn('tailscaleServeOff')(function* (port) {
          yield* run(['serve', `--https=${port}`, '--set-path=/', 'off']);
        }),
      });
    })
  );
}
