// The registry of the sources to read from: exactly the built-in ones, so an unexpected source fails.
// A new source adds its one line to `KEYS` in the same commit as its line in
// `src/intake/sources/index.ts`. Nothing here imports a source registered for tests.
import { describe, expect, it } from 'vitest';
import { intakeSources } from '../../../src/intake/sources/index.ts';

/** The built-in sources, in registration order. */
const KEYS = [
  // one key per line: a track adds its own
  'pipedrive',
  'airtable',
  'monday',
  'notion',
  'jobber',
  'google_sheets',
  'google_contacts',
  'microsoft_contacts',
];

describe('registry', () => {
  it('holds exactly the built-in sources, in registration order', () => {
    expect(intakeSources().map((s) => s.key)).toEqual(KEYS);
  });
});
