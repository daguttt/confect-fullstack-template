import { describe, expect, it } from '@effect/vitest';
import * as DateTime from 'effect/DateTime';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

import * as Compatibility from './compatibility.ts';

type WireContract = Compatibility.WireContract;
type Retirements = Compatibility.Retirements;
type FunctionContract = WireContract[string];
type Validator = FunctionContract['args'];

const string: Validator = { type: 'string' };
const nullValue: Validator = { type: 'null' };
const field = (fieldType: Validator, optional = false) => ({
  fieldType,
  optional,
});
const object = (
  fields: Record<string, ReturnType<typeof field>>
): Validator => ({ type: 'object', value: fields });
const union = (...members: ReadonlyArray<Validator>): Validator => ({
  type: 'union',
  value: members,
});
const literal = (value: string): Validator => ({ type: 'literal', value });
const taggedError = (tag: string) => object({ _tag: field(literal(tag)) });

const renamePet: FunctionContract = {
  kind: 'mutation',
  args: object({ petId: field({ type: 'id', tableName: 'pets' }) }),
  returns: object({ name: field(string) }),
  errors: union(taggedError('Pets/NotFoundError')),
};

const breakingChangesTo = (head: Partial<FunctionContract> | undefined) =>
  Compatibility.findBreakingChanges(
    { 'pets:rename': renamePet },
    Predicate.isUndefined(head)
      ? {}
      : { 'pets:rename': { ...renamePet, ...head } }
  );

describe('findBreakingChanges', () => {
  it('lets the backend add a function, an optional arg, a reply field, or drop an error', () => {
    expect(
      Compatibility.findBreakingChanges(
        { 'pets:rename': renamePet },
        {
          'pets:rename': {
            ...renamePet,
            args: object({
              petId: field({ type: 'id', tableName: 'pets' }),
              reason: field(string, true),
            }),
            returns: object({
              name: field(string),
              renamedAt: field({ type: 'number' }),
            }),
            errors: null,
          },
          'pets:archive': renamePet,
        }
      )
    ).toEqual([]);
  });

  it('lets an arg accept more, and a reply send less, than before', () => {
    expect(
      breakingChangesTo({
        args: object({
          petId: field(union({ type: 'id', tableName: 'pets' }, nullValue)),
        }),
        returns: object({ name: field(literal('Rex')) }),
      })
    ).toEqual([]);
  });

  it.each([
    {
      name: 'the function is gone',
      head: undefined,
      change: 'is gone, and older builds call it',
    },
    {
      name: 'it is now a query',
      head: { kind: 'query' as const },
      change: 'is now a query, and older builds call it as a mutation',
    },
    {
      name: 'it requires a new arg',
      head: {
        args: object({
          petId: field({ type: 'id', tableName: 'pets' }),
          reason: field(string),
        }),
      },
      change: 'no longer takes the args older builds send',
    },
    {
      name: 'it drops an arg older builds still send',
      head: { args: object({}) },
      change: 'no longer takes the args older builds send',
    },
    {
      name: 'it narrows an arg',
      head: { args: object({ petId: field(literal('pet_1')) }) },
      change: 'no longer takes the args older builds send',
    },
    {
      name: 'its reply drops a field older builds read',
      head: { returns: object({}) },
      change: 'replies in a shape older builds cannot read',
    },
    {
      name: 'its reply field may now be missing',
      head: { returns: object({ name: field(string, true) }) },
      change: 'replies in a shape older builds cannot read',
    },
    {
      name: 'its reply field may now be null',
      head: { returns: object({ name: field(union(string, nullValue)) }) },
      change: 'replies in a shape older builds cannot read',
    },
    {
      name: 'it declares a new error',
      head: {
        errors: union(
          taggedError('Pets/NotFoundError'),
          taggedError('Pets/BannedError')
        ),
      },
      change: 'fails with errors older builds cannot read',
    },
  ])('flags the function when $name', ({ head, change }) => {
    expect(breakingChangesTo(head)).toEqual([
      { functionName: 'pets:rename', change },
    ]);
  });

  it('reads a contract that uses every kind of Convex validator', () => {
    const contract = Schema.decodeSync(Compatibility.WireContractSchema)({
      'files:put': {
        kind: 'action',
        args: object({
          bytes: field({ type: 'bytes' }),
          size: field({ type: 'bigint' }),
          meta: field({ type: 'any' }, true),
          tags: field({
            type: 'record',
            keys: string,
            values: field({ type: 'boolean' }),
          }),
          ids: field({
            type: 'array',
            value: { type: 'id', tableName: 'files' },
          }),
        }),
        returns: union(nullValue, { type: 'number' }, literal('done')),
        errors: null,
      },
    });

    expect(Object.keys(contract)).toEqual(['files:put']);
  });
});

describe('judgeBreakingChanges', () => {
  const removal = { functionName: 'pets:rename', change: 'is gone' };
  const replacedOn = DateTime.makeUnsafe('2026-10-01T00:00:00Z');
  const listed: Retirements = { 'pets:rename': { replacedOn } };

  it.each<{
    name: string;
    baseRetirements?: Retirements;
    headRetirements: Retirements;
    now?: string;
    isRetired: boolean;
  }>([
    { name: 'it was never listed', headRetirements: {}, isRetired: false },
    {
      name: 'its replacement is younger than the window',
      headRetirements: listed,
      now: '2026-10-07T23:59:59Z',
      isRetired: false,
    },
    {
      name: 'the window has passed',
      headRetirements: listed,
      now: '2026-10-08T00:00:00Z',
      isRetired: true,
    },
    {
      name: 'an earlier change already spent the same retirement',
      baseRetirements: listed,
      headRetirements: listed,
      isRetired: false,
    },
    {
      name: 'the retirement moved to a newer replacement whose window has passed',
      baseRetirements: listed,
      headRetirements: {
        'pets:rename': {
          replacedOn: DateTime.makeUnsafe('2026-11-01T00:00:00Z'),
        },
      },
      isRetired: true,
    },
  ])(
    'retires a change only once its window has passed: $name',
    ({
      baseRetirements = {},
      headRetirements,
      now = '2026-12-01T00:00:00Z',
      isRetired,
    }) => {
      expect(
        Compatibility.judgeBreakingChanges({
          breakingChanges: [removal],
          baseRetirements,
          headRetirements,
          now: DateTime.makeUnsafe(now),
        })
      ).toEqual(
        isRetired
          ? { retired: [removal], premature: [] }
          : { retired: [], premature: [removal] }
      );
    }
  );
});
