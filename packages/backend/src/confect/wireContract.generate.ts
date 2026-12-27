/// <reference types="vite/client" />
/**
 * Writes the wire contract, every public function's kind, encoded args,
 * encoded returns and declared errors, as JSON to `WIRE_CONTRACT_OUT`. It is
 * not a test: `pnpm wire-contract:generate` runs it, and CI runs it on the base
 * branch and on the pull request, then compares the two.
 */
import { writeFile } from 'node:fs/promises';

import * as MiddlewareSpec from '@confect/core/MiddlewareSpec';
import type * as Ref from '@confect/core/Ref';
import * as SchemaToValidator from '@confect/core/SchemaToValidator';
import { it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Config from 'effect/Config';
import * as Effect from 'effect/Effect';
import * as Order from 'effect/Order';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import * as SchemaAST from 'effect/SchemaAST';

import refs from './_generated/refs';

// Every file Convex deploys functions from, nested ones included, without its
// configuration, generated code, or tests.
const functionModules = import.meta.glob([
  '/src/convex/**/*.ts',
  '!/src/convex/_generated/**',
  '!/src/convex/**/*.config.ts',
  '!/src/convex/**/*.d.ts',
  '!/src/convex/**/*.test.ts',
  '!/src/convex/schema.ts',
]);

/** What Convex adds to a registered function for deploys; its public types leave it out. */
type DeployableFunction = {
  readonly exportArgs: () => string;
  readonly exportReturns: () => string;
};

const parseJson = Schema.decodeSync(Schema.fromJsonString(Schema.Unknown));

/** Every Confect ref by wire name, for the errors a function declares. */
const collectRefs = (node: unknown): ReadonlyArray<Ref.Any> => {
  if (Predicate.hasProperty(node, 'convexFunctionName'))
    return [node as Ref.Any];
  if (Predicate.isObject(node)) return Object.values(node).flatMap(collectRefs);
  return [];
};

/** What an older bundle may call: each public function's name, kind, encoded args, returns and errors. */
const describeWireContract = Effect.gen(function* () {
  const refsByName = new Map(
    [...collectRefs(refs.public), ...collectRefs(refs.internal)].map((ref) => [
      ref.convexFunctionName,
      ref,
    ])
  );
  const modules = yield* Effect.forEach(
    Object.entries(functionModules),
    ([path, load]) =>
      Effect.map(
        Effect.promise(() => load()),
        (exports: unknown) =>
          [path.replace(/^\/src\/convex\/|\.ts$/g, ''), exports] as const
      )
  );

  return Object.fromEntries(
    Arr.sort(
      modules.flatMap(([moduleName, exports]) =>
        Object.entries(Predicate.isObject(exports) ? exports : {}).flatMap(
          ([exportName, fn]) => {
            const kind = (() => {
              if (Predicate.hasProperty(fn, 'isQuery')) return 'query';
              if (Predicate.hasProperty(fn, 'isMutation')) return 'mutation';
              if (Predicate.hasProperty(fn, 'isAction')) return 'action';
              return null;
            })();
            const isPublicFunction =
              Predicate.isNotNull(kind) &&
              Predicate.hasProperty(fn, 'isPublic') &&
              Predicate.hasProperty(fn, 'exportArgs') &&
              Predicate.hasProperty(fn, 'exportReturns') &&
              Predicate.isFunction(fn.exportArgs) &&
              Predicate.isFunction(fn.exportReturns);
            if (!isPublicFunction) return [];

            const name = `${moduleName}:${exportName}`;
            const { exportArgs, exportReturns } = fn as DeployableFunction;
            // The encoded errors a client may receive, its middleware's included.
            const errors = (() => {
              const ref = refsByName.get(name);
              if (ref?._tag !== 'Confect') return null;
              const schemas = [
                ...(Predicate.isUndefined(ref.error) ? [] : [ref.error]),
                ...MiddlewareSpec.errorSchemas(ref.middlewareSpecs),
              ].filter((schema) => !SchemaAST.isNever(schema.ast));
              if (!Arr.isArrayNonEmpty(schemas)) return null;
              const validator = SchemaToValidator.compileReturnsSchema(
                schemas.length === 1 ? schemas[0] : Schema.Union(schemas)
              );
              return Predicate.hasProperty(validator, 'json')
                ? validator.json
                : null;
            })();

            return [
              [
                name,
                {
                  kind,
                  args: parseJson(exportArgs()),
                  returns: parseJson(exportReturns()),
                  errors,
                },
              ] as const,
            ];
          }
        )
      ),
      Order.mapInput(Order.String, ([name]: readonly [string, unknown]) => name)
    )
  );
});

it.effect('writes the wire contract to WIRE_CONTRACT_OUT', () =>
  Effect.gen(function* () {
    const out = yield* Config.String('WIRE_CONTRACT_OUT');
    const contract = yield* describeWireContract;

    yield* Effect.promise(() => writeFile(out, JSON.stringify(contract)));
  })
);
