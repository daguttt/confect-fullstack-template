import * as Order from 'effect/Order';

const displayCollator = new Intl.Collator('en-US', {
  sensitivity: 'base',
  numeric: true,
});

/**
 * Text a person reads, in the order they would look for it: `bella` before
 * `Zoe`, `Émile` beside `Ella`, `Suite 2` before `Suite 10`. Pass it to
 * `Order.mapInput` to order records by a name or title; machine keys such as
 * ids and slugs use `Order.String`.
 *
 * `Order.String` alone compares UTF-16 code units, so every capitalised string
 * sorts before every lower-case one and accented letters land after `z`. The
 * collator ignores case and accents and reads digit runs as numbers. It is
 * pinned to `en-US` so the backend and every browser agree on one order;
 * Convex's runtime ships the same ICU data as Node and Chrome.
 *
 * The collator alone is not total: it calls `Bella` and `bella` equal, and a
 * sort would then keep whatever order the caller supplied. `Order.String`
 * breaks that tie, which keeps a capped list cutting the same rows whatever
 * order it was loaded in.
 */
export const DisplayString: Order.Order<string> = Order.combine(
  Order.make((self: string, that: string) => {
    const comparison = displayCollator.compare(self, that);
    if (comparison < 0) return -1;
    return comparison > 0 ? 1 : 0;
  }),
  Order.String
);
