import { describe, expect, layer } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Layer from 'effect/Layer';
import * as Ref from 'effect/Ref';
import * as TestConsole from 'effect/testing/TestConsole';

import * as ConvexPlatform from '../convexPlatform.ts';
import * as Domain from '../domain.ts';
import * as Lock from '../lock.ts';
import type * as Repo from '../repo.ts';
import * as TailscaleCli from '../tailscaleCli.ts';
import * as TestProviders from '../testProviders.ts';
import * as TestSpawner from '../testSpawner.ts';
import * as WorkosCli from '../workosCli.ts';
import * as Teardown from './teardown.ts';

// A machine without Tailscale, unless a test provides a tailnet.
const fixtureLayer = Layer.merge(
  TestProviders.worktreeFixtureLayer,
  Layer.succeed(TailscaleCli.TailscaleCli)(TestProviders.fakeTailscaleCli())
);

layer(fixtureLayer)('teardownWorktree', (it) => {
  describe('Tailscale Serve', () => {
    const HOST = 'box.tail1.ts.net';

    /** Records that setup served this worktree's frontend on port 5175. */
    const writeServedState = Effect.fnUntraced(function* (
      worktree: Repo.WorktreeContext
    ) {
      const fileSystem = yield* FileSystem.FileSystem;
      yield* fileSystem.writeFileString(
        worktree.envFilePath,
        `WORKOS_LOCAL_ENV_NAME=unclaimed-existing\nVITE_DEV_SERVER_PORT=5175\n${Domain.FRONTEND_TAILNET_HOST_KEY}=${HOST}\n`
      );
    });

    /** A tailnet where Serve proxies 5175, recording the ports teardown stops. */
    const tailnet = (
      stopped: Array<number>,
      options: { readonly cannotCheck?: boolean } = {}
    ) =>
      TestProviders.fakeTailscaleCli({
        serveRoute: (_host, port) =>
          options.cannotCheck === true
            ? Effect.fail(
                new TailscaleCli.TailscaleCliError({
                  message: 'Tailscale is Stopped.',
                })
              )
            : Effect.succeed(port === 5175 ? 'dev-server' : 'none'),
        serveOff: (port) =>
          Effect.sync(() => {
            stopped.push(port);
          }),
      });

    const runTeardown = (
      worktree: Repo.WorktreeContext,
      tailscale: TailscaleCli.TailscaleCli['Service'],
      options: { readonly dryRun: boolean } = { dryRun: false }
    ) =>
      Teardown.teardownWorktree(worktree, options).pipe(
        Effect.provideService(TailscaleCli.TailscaleCli, tailscale),
        Effect.provideService(
          WorkosCli.WorkosCli,
          TestProviders.fakeWorkosCli()
        ),
        Effect.provideService(
          Lock.WorkosRegistryLock,
          TestProviders.unlockedRegistry
        ),
        Effect.provideService(
          ConvexPlatform.ConvexPlatform,
          TestProviders.fakeConvexPlatform()
        ),
        Effect.provide(
          TestSpawner.recordedSpawnerLayer(() => ({
            stdout: `worktree ${worktree.mainEnvFilePath.replace(/\/\.env\.local$/, '')}\n\nworktree ${worktree.repoRoot}\n`,
          }))
        )
      );

    it.effect('stops the address that proxies the frontend', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const stopped: Array<number> = [];
          yield* writeServedState(worktree);

          yield* runTeardown(worktree, tailnet(stopped));

          expect(stopped).toStrictEqual([5175]);
          expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(false);
        })
      )
    );

    it.effect('keeps Serve running in a dry run', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const stopped: Array<number> = [];
          yield* writeServedState(worktree);

          yield* runTeardown(worktree, tailnet(stopped), { dryRun: true });

          expect(stopped).toStrictEqual([]);
        })
      )
    );

    it.effect('keeps an address another worktree also records', () =>
      TestProviders.withWorktreeFixture((worktree, envFile) =>
        Effect.gen(function* () {
          const stopped: Array<number> = [];
          yield* writeServedState(worktree);
          yield* envFile.upsert(worktree.mainEnvFilePath, [
            ['VITE_DEV_SERVER_PORT', '5175'],
            [Domain.FRONTEND_TAILNET_HOST_KEY, HOST],
          ]);

          yield* runTeardown(worktree, tailnet(stopped));

          expect(stopped).toStrictEqual([]);
        })
      )
    );

    it.effect(
      'changes nothing when it cannot check the address setup recorded',
      () =>
        TestProviders.withWorktreeFixture((worktree) =>
          Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            const stopped: Array<number> = [];
            yield* writeServedState(worktree);

            const error = yield* Effect.flip(
              runTeardown(worktree, tailnet(stopped, { cannotCheck: true }))
            );

            expect(error.message).toContain('Nothing was changed.');
            expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(true);
          })
        )
    );

    it.effect('keeps the record for a rerun when Serve does not stop', () =>
      TestProviders.withWorktreeFixture((worktree, envFile) =>
        Effect.gen(function* () {
          yield* writeServedState(worktree);

          const error = yield* Effect.flip(
            runTeardown(worktree, {
              ...tailnet([]),
              serveOff: () =>
                Effect.fail(
                  new TailscaleCli.TailscaleCliError({
                    message: 'access denied',
                  })
                ),
            })
          );

          expect(error.message).toContain('access denied');
          const values = yield* envFile.read(worktree.envFilePath);
          expect(values.get(Domain.FRONTEND_TAILNET_HOST_KEY)).toBe(HOST);
          expect(values.get('WORKOS_LOCAL_ENV_NAME')).toBe(
            'unclaimed-existing'
          );
        })
      )
    );

    it.effect('leaves a port another app has since taken over', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const stopped: Array<number> = [];
          yield* writeServedState(worktree);

          yield* runTeardown(worktree, {
            ...tailnet(stopped),
            serveRoute: () => Effect.succeed('other'),
          });

          expect(stopped).toStrictEqual([]);
          expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(false);
        })
      )
    );
  });

  describe('local teardown', () => {
    it.effect('makes no registry or filesystem writes during dry-run', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const removed = yield* Ref.make<Array<string>>([]);
          yield* fileSystem.writeFileString(
            worktree.envFilePath,
            'WORKOS_LOCAL_ENV_NAME=unclaimed-existing\n'
          );

          yield* Teardown.teardownWorktree(worktree, { dryRun: true }).pipe(
            Effect.provideService(
              WorkosCli.WorkosCli,
              TestProviders.fakeWorkosCli({
                envRemove: (name) =>
                  Ref.update(removed, (names) => [...names, name]),
              })
            ),
            Effect.provideService(
              Lock.WorkosRegistryLock,
              TestProviders.unlockedRegistry
            ),
            Effect.provideService(
              ConvexPlatform.ConvexPlatform,
              TestProviders.fakeConvexPlatform()
            )
          );

          expect(yield* Ref.get(removed)).toStrictEqual([]);
          expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(true);
        })
      )
    );

    it.effect('succeeds when repeated and forgets the profile once', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const removed = yield* Ref.make<Array<string>>([]);
          const workosCli = TestProviders.fakeWorkosCli({
            envRemove: (name) =>
              Ref.update(removed, (names) => [...names, name]),
          });
          yield* fileSystem.writeFileString(
            worktree.envFilePath,
            'WORKOS_LOCAL_ENV_NAME=unclaimed-existing\n'
          );

          const run = Teardown.teardownWorktree(worktree, {
            dryRun: false,
          }).pipe(
            Effect.provideService(WorkosCli.WorkosCli, workosCli),
            Effect.provideService(
              Lock.WorkosRegistryLock,
              TestProviders.unlockedRegistry
            ),
            Effect.provideService(
              ConvexPlatform.ConvexPlatform,
              TestProviders.fakeConvexPlatform()
            )
          );
          yield* run;
          yield* run;

          expect(yield* Ref.get(removed)).toStrictEqual(['unclaimed-existing']);
          expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(false);
          expect(
            (yield* TestConsole.logLines).filter(
              (line) => line === '[teardown-worktree] Deleted .env.local'
            )
          ).toHaveLength(1);
        }).pipe(Effect.provide(Layer.fresh(TestConsole.layer)))
      )
    );

    it.effect(
      'survives the CLI reporting the absent environment on stderr',
      () =>
        TestProviders.withWorktreeFixture((worktree) =>
          Effect.gen(function* () {
            const fileSystem = yield* FileSystem.FileSystem;
            yield* fileSystem.writeFileString(
              worktree.envFilePath,
              'WORKOS_LOCAL_ENV_NAME=unclaimed-gone\n'
            );

            const spawnerLayer = TestSpawner.recordedSpawnerLayer(() => ({
              stdout: '',
              stderr:
                '{"error":{"code":"not_found","message":"Environment unclaimed-gone not found. Run `workos env list` to see configured environments."}}',
              exitCode: 1,
            }));

            yield* Teardown.teardownWorktree(worktree, {
              dryRun: false,
            }).pipe(
              Effect.provideService(
                Lock.WorkosRegistryLock,
                TestProviders.unlockedRegistry
              ),
              Effect.provideService(
                ConvexPlatform.ConvexPlatform,
                TestProviders.fakeConvexPlatform()
              ),
              Effect.provide(
                WorkosCli.WorkosCli.layer.pipe(Layer.provide(spawnerLayer))
              )
            );

            expect(yield* fileSystem.exists(worktree.envFilePath)).toBe(false);
          })
        )
    );
  });

  describe('Convex deployment', () => {
    /**
     * Tears down a worktree that selected `selection`, against a Convex that
     * reports `remote` for it, and returns the names it deleted.
     */
    const deletedBy = (options: {
      readonly selection?: string;
      readonly mainSelection?: string;
      readonly remote?: Partial<ConvexPlatform.Deployment>;
      readonly dryRun?: boolean;
      readonly failDelete?: boolean;
    }) =>
      TestProviders.withWorktreeFixture((worktree, envFile) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const deleted = yield* Ref.make<Array<string>>([]);
          yield* envFile.upsert(worktree.envFilePath, [
            ['CONVEX_DEPLOYMENT', options.selection ?? 'dev:calm-otter-1'],
          ]);
          if (options.mainSelection)
            yield* envFile.upsert(worktree.mainEnvFilePath, [
              ['CONVEX_DEPLOYMENT', options.mainSelection],
            ]);

          const result = yield* Teardown.teardownWorktree(worktree, {
            dryRun: options.dryRun ?? false,
          }).pipe(
            Effect.provideService(
              WorkosCli.WorkosCli,
              TestProviders.fakeWorkosCli()
            ),
            Effect.provideService(
              Lock.WorkosRegistryLock,
              TestProviders.unlockedRegistry
            ),
            Effect.provideService(
              ConvexPlatform.ConvexPlatform,
              TestProviders.fakeConvexPlatform({
                findDeployment: (name) =>
                  Effect.succeedSome({
                    name,
                    reference: 'dev/worktree-test-worktree',
                    deploymentType: 'dev',
                    isDefault: false,
                    ...options.remote,
                  }),
                deleteDeployment: (name) =>
                  options.failDelete
                    ? Effect.fail(
                        new ConvexPlatform.ConvexPlatformError({
                          message: 'platform unavailable',
                        })
                      )
                    : Ref.update(deleted, (names) => [...names, name]),
              })
            ),
            Effect.result
          );

          return {
            result,
            deleted: yield* Ref.get(deleted),
            envFileExists: yield* fileSystem.exists(worktree.envFilePath),
          };
        })
      );

    it.effect('deletes the deployment that carries its reference', () =>
      Effect.gen(function* () {
        const run = yield* deletedBy({});
        expect(run.deleted).toStrictEqual(['calm-otter-1']);
        expect(run.envFileExists).toBe(false);
      })
    );

    it.effect('deletes its deployment selected by bare name', () =>
      Effect.gen(function* () {
        const run = yield* deletedBy({ selection: 'calm-otter-1' });
        expect(run.deleted).toStrictEqual(['calm-otter-1']);
      })
    );

    it.effect('deletes its deployment selected with a trailing comment', () =>
      Effect.gen(function* () {
        const run = yield* deletedBy({
          selection: 'dev:calm-otter-1 # team: acme, project: pets',
        });
        expect(run.deleted).toStrictEqual(['calm-otter-1']);
      })
    );

    it.effect('deletes nothing during dry-run', () =>
      Effect.gen(function* () {
        const run = yield* deletedBy({ dryRun: true });
        expect(run.deleted).toStrictEqual([]);
        expect(run.envFileExists).toBe(true);
      })
    );

    for (const [why, options] of [
      ['carries another reference', { remote: { reference: 'dev' } }],
      ['was promoted to production', { remote: { deploymentType: 'prod' } }],
      ['is the project default', { remote: { isDefault: true } }],
      [
        'is selected by the main checkout',
        { mainSelection: 'dev:calm-otter-1' },
      ],
      [
        'is selected by the main checkout by bare name',
        { mainSelection: 'calm-otter-1' },
      ],
      [
        'is selected by the main checkout with a trailing comment',
        { mainSelection: 'dev:calm-otter-1 # team: acme, project: pets' },
      ],
      [
        'is selected by the main checkout under a doubled kind',
        { mainSelection: 'dev:dev:calm-otter-1' },
      ],
      [
        'is not selected by a plain name',
        { selection: 'dev:calm-otter-1/delete' },
      ],
    ] as const)
      it.effect(`leaves a deployment that ${why}`, () =>
        Effect.gen(function* () {
          const run = yield* deletedBy(options);
          expect(run.result._tag).toBe('Success');
          expect(run.deleted).toStrictEqual([]);
          expect(run.envFileExists).toBe(false);
        })
      );

    it.effect('keeps .env.local when the deployment is not deleted', () =>
      Effect.gen(function* () {
        const run = yield* deletedBy({ failDelete: true });
        expect(run.result._tag).toBe('Failure');
        expect(run.envFileExists).toBe(true);
      })
    );
  });

  describe('gcWorktreeEnvironments', () => {
    it.effect('prunes only profiles no readable live worktree claims', () =>
      TestProviders.withWorktreeFixture((worktree) =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const removed = yield* Ref.make<Array<string>>([]);
          yield* fileSystem.writeFileString(
            worktree.envFilePath,
            'WORKOS_LOCAL_ENV_NAME=claimed\n'
          );
          const spawnerLayer = TestSpawner.recordedSpawnerLayer(() => ({
            stdout: `worktree ${worktree.repoRoot}\nHEAD abc\nbranch refs/heads/test\n`,
          }));

          yield* Teardown.gcWorktreeEnvironments({ prune: true }).pipe(
            Effect.provideService(
              WorkosCli.WorkosCli,
              TestProviders.fakeWorkosCli({
                envList: Effect.succeed([
                  { name: 'claimed', active: true },
                  { name: 'orphaned', active: false },
                ]),
                envRemove: (name) =>
                  Ref.update(removed, (names) => [...names, name]),
              })
            ),
            Effect.provideService(
              Lock.WorkosRegistryLock,
              TestProviders.unlockedRegistry
            ),
            Effect.provide(spawnerLayer)
          );

          expect(yield* Ref.get(removed)).toStrictEqual(['orphaned']);
        })
      )
    );
  });
});
