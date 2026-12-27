import { describe, expect, it } from 'vitest';

import { DisplayString } from './orders';

describe('DisplayString', () => {
  const sorted = (texts: ReadonlyArray<string>) =>
    [...texts].sort(DisplayString);

  it('is total for strings differing only in case', () => {
    // Folding case alone would call these equal, and `sort` would then leave
    // them in whatever order the caller supplied — so the same set could cut
    // differently on two calls. Whatever order this picks, it must pick the
    // same one from either input.
    expect(sorted(['Bella', 'bella'])).toEqual(sorted(['bella', 'Bella']));
    expect(DisplayString('Bella', 'bella')).not.toBe(0);
  });

  it('is total for strings differing only in accents', () => {
    expect(sorted(['Emile', 'Émile'])).toEqual(sorted(['Émile', 'Emile']));
    expect(DisplayString('Emile', 'Émile')).not.toBe(0);
  });
});
