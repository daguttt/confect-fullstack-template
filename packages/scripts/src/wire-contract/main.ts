#!/usr/bin/env tsx
/**
 * Compares the wire contract of a base branch with this checkout's and lists
 * the public functions a tab running the base build could no longer call.
 * Fails on them only while `WIRE_CONTRACT_ENFORCED` is `true`. CI writes both
 * contracts with the backend's `wire-contract:generate`; `--base-retirements`
 * is the base branch's `wire-contract.retirements.json`, which may not exist.
 *
 *   WIRE_CONTRACT_OUT=/tmp/head.json pnpm --filter @repo/backend wire-contract:generate
 *   pnpm --filter @repo/scripts wire-contract:check \
 *     --base-contract /tmp/base.json --head-contract /tmp/head.json --base-retirements /tmp/none.json
 */
import * as NodeRuntime from '@effect/platform-node/NodeRuntime';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as Config from 'effect/Config';
import * as Console from 'effect/Console';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as FileSystem from 'effect/FileSystem';
import * as Path from 'effect/Path';
import * as Schema from 'effect/Schema';
import * as Command from 'effect/cli/Command';
import * as Flag from 'effect/cli/Flag';

import * as Compatibility from './compatibility.ts';

class WireContractBroken extends Schema.TaggedError<WireContractBroken>()(
  'WireContractBroken',
  { message: Schema.String }
) {}

const check = Command.make(
  'wire-contract-check',
  {
    baseContract: Flag.String('base-contract'),
    headContract: Flag.String('head-contract'),
    baseRetirements: Flag.String('base-retirements'),
  },
  Effect.fn(function* ({ baseContract, headContract, baseRetirements }) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const isEnforced =
      (yield* Config.String('WIRE_CONTRACT_ENFORCED').pipe(
        Config.withDefault('false')
      )) === 'true';
    const isGithubActions =
      (yield* Config.String('GITHUB_ACTIONS').pipe(
        Config.withDefault('false')
      )) === 'true';
    const backendRoot = path.resolve(import.meta.dirname, '../../../backend');
    const readJson = <A>(schema: Schema.Codec<A, unknown>, file: string) =>
      Effect.flatMap(
        fs.readFileString(file),
        Schema.decodeUnknownEffect(Schema.fromJsonString(schema))
      );

    const breakingChanges = Compatibility.findBreakingChanges(
      yield* readJson(Compatibility.WireContractSchema, baseContract),
      yield* readJson(Compatibility.WireContractSchema, headContract)
    );
    const { retired, premature } = Compatibility.judgeBreakingChanges({
      breakingChanges,
      baseRetirements: (yield* fs.exists(baseRetirements))
        ? yield* readJson(Compatibility.RetirementsSchema, baseRetirements)
        : {},
      headRetirements: yield* readJson(
        Compatibility.RetirementsSchema,
        path.join(backendRoot, 'wire-contract.retirements.json')
      ),
      now: yield* DateTime.now,
    });

    for (const { functionName, change } of retired)
      yield* Console.log(
        `${functionName} ${change}; its ${Compatibility.RETIREMENT_WINDOW_DAYS}-day window has passed.`
      );
    if (premature.length === 0) {
      yield* Console.log(
        'No public function breaks a tab an older build left open.'
      );
      return;
    }

    for (const { functionName, change } of premature)
      yield* Console.log(
        isGithubActions
          ? `::${isEnforced ? 'error' : 'warning'} title=Wire contract::${functionName} ${change}.`
          : `${functionName} ${change}.`
      );
    if (!isEnforced) {
      yield* Console.log(
        'Not enforced yet: set WIRE_CONTRACT_ENFORCED to true once there are real users.'
      );
      return;
    }

    return yield* new WireContractBroken({
      message: `${premature.length} public function(s) would break a tab an older build left open. Expand first and keep the old shape; once its replacement has been in production for the window, list the function in wire-contract.retirements.json in the change that breaks it.`,
    });
  })
);

NodeRuntime.runMain(
  Command.runWith(check, { version: '1.0.0' })(process.argv.slice(2)).pipe(
    Effect.provide(NodeServices.layer)
  )
);
