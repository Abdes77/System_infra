// @vitest-environment node
// `fields.json` holds what each request asks Meta for (Q41.1552, 3): one field too many could show what an
// agency's other clients have. Here it is compared with the wire of today; hostile inputs come with the binding.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../../ads-wire-meta/src/index.ts';
import type { WireContext, WireOperation } from '../../../../../../ads-wire-meta/src/wire.ts';
import { defaultContext } from '../../../../../../ads-wire-meta/test/conformance/context.ts';
import { fixtureFiles } from '../../../../../../ads-wire-meta/test/fixture-files.ts';

type Fields = string | null | Readonly<Record<string, string>>;
type Input = { kind?: string; level?: string; bytes?: unknown };
const file = new URL('../fields.json', import.meta.url);
const FIELDS = JSON.parse(readFileSync(file, 'utf8')) as Readonly<Record<string, Fields>>;

const OPERATIONS = new Map(
  [
    ...Object.entries(wire.operations),
    ...Object.entries(wire.manager ?? {}).map(([name, op]) => [`manager.${name}`, op] as const),
  ].map(([name, op]) => [name, op as WireOperation<Input, unknown>]),
);
/** The nine extras stand beside the wire; what they ask for is settled (Q41.1544, TADF2S04h). */
const EXTRAS: Readonly<Record<string, Fields>> = {
  readDsaDefaults: 'default_dsa_payor,default_dsa_beneficiary',
  setDsaDefaults: null,
  readPageInstagram: 'id',
  createPageInstagram: null,
  createAdOnInstagram: null,
  readSpendByCountry: 'account_id,spend',
  readPageFields: null,
  removeLeadField: null,
  readAccountCounter: 'account_id,currency,spend_cap,amount_spent',
};
const TEXTS = Object.entries(FIELDS).flatMap(([operation, value]) =>
  typeof value === 'object' && value !== null
    ? Object.entries(value).map(([part, text]) => [operation, part, text] as const)
    : value === null
      ? []
      : [[operation, '', value] as const],
);

const nameOf = (operation: string) =>
  OPERATIONS.has(operation) ? operation : `manager.${operation}`;
/** The part of an operation's entry that a request belongs to: the kind or the level it is about. */
const partOf = (operation: string, { kind, level }: Input): string => {
  const entry = FIELDS[operation];
  return typeof entry === 'object' && entry !== null ? (kind ?? level ?? '') : '';
};
const builds = fixtureFiles<{ ctx?: Partial<WireContext>; input: Input }>('build').flatMap(
  ([path, { ctx, input }]) => {
    const operation = nameOf(path.split('/')[0] ?? '');
    const op = OPERATIONS.get(operation);
    if (!op) return [];
    const marked = (input.bytes as { $bytes?: string } | undefined)?.$bytes;
    const bytes =
      marked === undefined ? {} : { bytes: new Uint8Array(Buffer.from(marked, 'base64')) };
    const request = op.build({ ...defaultContext, ...ctx }, { ...input, ...bytes });
    return [{ path, operation, part: partOf(operation, input), request }];
  },
);

describe('fields.json', () => {
  it('has the 27 operations, the four of the manager and the nine extras', () => {
    expect(OPERATIONS.size).toBe(31);
    expect(Object.keys(FIELDS).sort()).toEqual(
      [...OPERATIONS.keys(), ...Object.keys(EXTRAS)].sort(),
    );
  });

  it('has a fixture of the wire for each of the 31, and for each kind and level', () => {
    const built = new Set(builds.map(({ operation, part }) => `${operation}/${part}`));
    for (const operation of OPERATIONS.keys()) {
      const entry = FIELDS[operation];
      const parts = typeof entry === 'object' && entry !== null ? Object.keys(entry) : [''];
      for (const part of parts) expect(built).toContain(`${operation}/${part}`);
    }
  });

  it.each(builds.map((b) => [b.path, b] as const))(
    'is what the wire asks for: %s',
    (_path, { operation, part, request }) => {
      const entry = FIELDS[operation];
      const want = typeof entry === 'object' && entry !== null ? entry[part] : entry;
      expect(want).not.toBeUndefined();
      expect(new URL(request.url).searchParams.getAll('fields')).toEqual(
        want === null ? [] : [want],
      );
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : {};
      expect(body).not.toHaveProperty('fields');
    },
  );

  it.each(Object.entries(EXTRAS))('is what the spec settles for %s', (operation, want) => {
    expect(FIELDS[operation]).toBe(want);
  });

  it.each(TEXTS)('asks for no credential and no list of others: %s %s', (operation, part, text) => {
    expect(text).toMatch(/^[a-z]/);
    expect(text).not.toMatch(/\s|access_token|appsecret_proof/);
    // `business` is the id and name of the one business that owns the account, no list.
    expect(text).not.toMatch(/accounts|businesses|agencies|users|owned_/);
    if (operation === 'manager.identityState') {
      const list = 'client_pages.limit(100)';
      expect(text).toBe(`${list}{id},pending_${list}`);
      return;
    }
    expect(text).not.toMatch(/client_/);
    const isAd = ['listObjects', 'getObject', 'findByMarker'].includes(operation) && part === 'ad';
    const opened = [...text.matchAll(/[a-z_]*\{[^}]*\}?/g)].map(([found]) => found);
    expect(opened).toEqual(isAd ? ['creative{object_story_spec}'] : []);
    const plain = text.replace('creative{object_story_spec}', 'creative');
    expect(plain).toMatch(/^[a-z_]+(,[a-z_]+)*$/);
  });
});
