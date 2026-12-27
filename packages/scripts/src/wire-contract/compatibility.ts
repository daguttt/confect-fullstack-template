/**
 * Whether an older build's bundle can still talk to the backend described by
 * a newer wire contract, as the backend's `wire-contract:generate` writes it.
 */
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Equal from 'effect/Equal';
import * as Match from 'effect/Match';
import * as Order from 'effect/Order';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';

export {
  RETIREMENT_WINDOW_DAYS,
  RetirementsSchema,
  WireContractSchema,
  findBreakingChanges,
  judgeBreakingChanges,
  type BreakingChange,
  type Retirements,
  type WireContract,
};

/** How long a replaced shape keeps working after its replacement reached production. */
const RETIREMENT_WINDOW_DAYS = 7;

type Field = { readonly fieldType: Validator; readonly optional: boolean };

/** A Convex validator in the JSON form `exportArgs()` and `exportReturns()` produce. */
type Validator =
  | {
      readonly type:
        'null' | 'number' | 'bigint' | 'boolean' | 'string' | 'bytes' | 'any';
    }
  | { readonly type: 'literal'; readonly value: unknown }
  | { readonly type: 'id'; readonly tableName: string }
  | { readonly type: 'array'; readonly value: Validator }
  | {
      readonly type: 'record';
      readonly keys: Validator;
      readonly values: Field;
    }
  | { readonly type: 'object'; readonly value: Record<string, Field> }
  | { readonly type: 'union'; readonly value: ReadonlyArray<Validator> };

const ValidatorSchema: Schema.Codec<Validator> = Schema.suspend(() =>
  Schema.Union([
    Schema.Struct({
      type: Schema.Literals([
        'null',
        'number',
        'bigint',
        'boolean',
        'string',
        'bytes',
        'any',
      ]),
    }),
    Schema.Struct({ type: Schema.Literal('literal'), value: Schema.Unknown }),
    Schema.Struct({ type: Schema.Literal('id'), tableName: Schema.String }),
    Schema.Struct({ type: Schema.Literal('array'), value: ValidatorSchema }),
    Schema.Struct({
      type: Schema.Literal('record'),
      keys: ValidatorSchema,
      values: FieldSchema,
    }),
    Schema.Struct({
      type: Schema.Literal('object'),
      value: Schema.Record(Schema.String, FieldSchema),
    }),
    Schema.Struct({
      type: Schema.Literal('union'),
      value: Schema.Array(ValidatorSchema),
    }),
  ])
);

const FieldSchema: Schema.Codec<Field> = Schema.Struct({
  fieldType: ValidatorSchema,
  optional: Schema.Boolean,
});

const FunctionContractSchema = Schema.Struct({
  kind: Schema.Literals(['query', 'mutation', 'action']),
  args: ValidatorSchema,
  returns: ValidatorSchema,
  /** The encoded errors the function declares; `null` when it declares none. */
  errors: Schema.NullOr(ValidatorSchema),
});

/** Every public function by wire name, `module:function`. */
const WireContractSchema = Schema.Record(Schema.String, FunctionContractSchema);
type WireContract = typeof WireContractSchema.Type;

/**
 * Functions whose old shape may stop working, by wire name, each with the
 * day its replacement reached production. Kept in
 * `packages/backend/wire-contract.retirements.json`; an entry counts only
 * in the change that adds it or moves its date.
 */
const RetirementsSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ replacedOn: Schema.DateTimeUtcFromString })
);
type Retirements = typeof RetirementsSchema.Type;

type BreakingChange = {
  readonly functionName: string;
  readonly change: string;
};

/**
 * Whether every value `written` allows passes `reader`. Convex refuses an
 * object field its validator does not name, so args reject excess fields; a
 * client's schema drops them, so replies and errors ignore them.
 */
const accepts = (
  reader: Validator,
  written: Validator,
  excessFields: 'reject' | 'ignore'
): boolean => {
  const acceptsAnything =
    Equal.equals(reader, written) || reader.type === 'any';
  if (acceptsAnything) return true;
  if (written.type === 'union')
    return written.value.every((member) =>
      accepts(reader, member, excessFields)
    );
  if (reader.type === 'union')
    return reader.value.some((member) =>
      accepts(member, written, excessFields)
    );

  return Match.value(written).pipe(
    Match.when({ type: 'literal' }, ({ value }) => {
      // Convex writes a bigint literal as an object.
      const literalType = (() => {
        if (Predicate.isString(value)) return 'string';
        if (Predicate.isNumber(value)) return 'number';
        if (Predicate.isBoolean(value)) return 'boolean';
        return 'bigint';
      })();
      return (
        (reader.type === 'literal' && Equal.equals(reader.value, value)) ||
        reader.type === literalType
      );
    }),
    Match.when(
      { type: 'id' },
      ({ tableName }) =>
        (reader.type === 'id' && reader.tableName === tableName) ||
        reader.type === 'string'
    ),
    Match.when(
      { type: 'array' },
      ({ value }) =>
        reader.type === 'array' && accepts(reader.value, value, excessFields)
    ),
    Match.when(
      { type: 'record' },
      ({ keys, values }) =>
        reader.type === 'record' &&
        accepts(reader.keys, keys, excessFields) &&
        accepts(reader.values.fieldType, values.fieldType, excessFields)
    ),
    Match.when({ type: 'object' }, ({ value: writtenFields }) => {
      if (reader.type !== 'object') return false;
      const writtenFieldsPass = Object.entries(writtenFields).every(
        ([name, writtenField]) => {
          const readerField = reader.value[name];
          if (Predicate.isUndefined(readerField))
            return excessFields === 'ignore';
          return (
            (readerField.optional || !writtenField.optional) &&
            accepts(readerField.fieldType, writtenField.fieldType, excessFields)
          );
        }
      );
      const requiredFieldsAreWritten = Object.entries(reader.value).every(
        ([name, readerField]) =>
          readerField.optional || Predicate.hasProperty(writtenFields, name)
      );
      return writtenFieldsPass && requiredFieldsAreWritten;
    }),
    Match.orElse(({ type }) => reader.type === type)
  );
};

/** The public functions an older build that knew `base` can no longer call as it did. */
const findBreakingChanges = (
  base: WireContract,
  head: WireContract
): ReadonlyArray<BreakingChange> =>
  Arr.sort(
    Object.entries(base).flatMap(([functionName, baseFunction]) => {
      const headFunction = head[functionName];
      const change = (() => {
        if (Predicate.isUndefined(headFunction))
          return 'is gone, and older builds call it';
        if (headFunction.kind !== baseFunction.kind)
          return `is now a ${headFunction.kind}, and older builds call it as a ${baseFunction.kind}`;
        if (!accepts(headFunction.args, baseFunction.args, 'reject'))
          return 'no longer takes the args older builds send';
        if (!accepts(baseFunction.returns, headFunction.returns, 'ignore'))
          return 'replies in a shape older builds cannot read';
        const errorsAreReadable =
          Predicate.isNull(headFunction.errors) ||
          (Predicate.isNotNull(baseFunction.errors) &&
            accepts(baseFunction.errors, headFunction.errors, 'ignore'));
        if (!errorsAreReadable)
          return 'fails with errors older builds cannot read';
        return null;
      })();
      return Predicate.isNull(change) ? [] : [{ functionName, change }];
    }),
    Order.mapInput(
      Order.String,
      (breaking: BreakingChange) => breaking.functionName
    )
  );

/**
 * Splits breaking changes into those whose retirement window has passed and
 * the rest, which still break a tab an older build left open. A retirement
 * the base already had was spent on an earlier change, so a later break to
 * the same function needs a new date and waits a new window.
 */
const judgeBreakingChanges = ({
  breakingChanges,
  baseRetirements,
  headRetirements,
  now,
}: {
  breakingChanges: ReadonlyArray<BreakingChange>;
  baseRetirements: Retirements;
  headRetirements: Retirements;
  now: DateTime.Utc;
}) => {
  const isRetired = ({ functionName }: BreakingChange) => {
    const retirement = headRetirements[functionName];
    if (Predicate.isUndefined(retirement)) return false;
    const spentRetirement = baseRetirements[functionName];
    const isSpent =
      Predicate.isNotUndefined(spentRetirement) &&
      Equal.equals(spentRetirement.replacedOn, retirement.replacedOn);
    return (
      !isSpent &&
      DateTime.isGreaterThanOrEqualTo(
        now,
        DateTime.add(retirement.replacedOn, { days: RETIREMENT_WINDOW_DAYS })
      )
    );
  };
  return {
    retired: breakingChanges.filter(isRetired),
    premature: breakingChanges.filter(Predicate.not(isRetired)),
  };
};
