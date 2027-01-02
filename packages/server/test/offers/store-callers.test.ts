// Every record store the server builds, and why its policy is right for a company whose offer names
// kinds of record (TOF1S07a; docs/design/part-42.md 4.4). A new call of `createRecordStore` fails
// here until it is listed: its policy is narrowed (`limits/offer-kinds.ts`), or it only reads. Pure:
// it reads the source.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(import.meta.dirname, '../../src');

/** The files of `packages/server/src` with their text, comments left out. */
function files(): { path: string; text: string }[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => /\.(ts|tsx|mts)$/.test(path))
    .sort()
    .map((path) => ({
      path,
      text: readFileSync(join(SRC, path), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, ''),
    }));
}

/** How often each file calls `name(`, for the files that do. */
function callsOf(name: string, sources = files()): Record<string, number> {
  const call = new RegExp(`\\b${name}\\(`, 'g');
  return Object.fromEntries(
    sources.flatMap(({ path, text }) => {
      const n = [...text.matchAll(call)].length;
      return n === 0 ? [] : [[path, n] as const];
    }),
  );
}

type Why =
  /** It writes only what the system works out of a document whose change a narrowed policy let pass. */
  | { derives: string }
  /** The file narrows the policy itself: this text is in it. */
  | { narrowed: string }
  /** It builds the store from an access another entry of this list narrowed. */
  | { from: string }
  /** Nothing is ever added or changed through it. */
  | { reads: string };

const STORES: Record<string, Why[]> = {
  'access-explain.ts': [{ reads: 'judge: asks `allows`, `get` and the like about a member' }],
  'context.ts': [{ narrowed: 'recordTypes: await offerKinds(tenantId)' }],
  'inbox/records.ts': [{ narrowed: 'await withinOffer(tenantId, systemPolicy(), schema)' }],
  'intake/known.ts': [
    { reads: 'what a settled row holds, inside the settling: its database has no write' },
  ],
  'invoicing/post.ts': [
    { reads: '`placeReaderOf`: where a product is supplied' },
    {
      derives:
        '`keepPlaces`: the place of a service on the lines of a document; the poster’s own store was ' +
        'asked for `post` first, and the job works on what was saved',
    },
  ],
  'invoicing/recalc.ts': [{ reads: 'what the figures of a draft are computed from' }],
  'invoicing/rows.ts': [{ reads: '`storeOn`: has no transaction that writes' }],
  'portal/access.ts': [{ narrowed: 'recordTypes: await offerKinds(tenant.id)' }],
  'portal/link.ts': [
    { reads: 'ruleAllowsIn: asks `allows` only' },
    { reads: 'a public link: its policy is read-only and its actor never commits' },
  ],
  'portal/rules.ts': [{ reads: 'the records a rule takes, inside the write it judges' }],
  'print/access.ts': [{ reads: '`actionPolicy`: every write is refused' }],
  'procedures/csv.ts': [
    { reads: 'the export, on the reporting copy' },
    { from: 'context.ts: `storeDeps` of the importer' },
  ],
  'procedures/portal-links.ts': [{ reads: 'linkReads: whether a link shows its record' }],
  'role-access.ts': [
    { narrowed: 'await withinOffer(db.tenantId, buildServicePolicy(roles), schema)' },
  ],
  'schedule/records.ts': [{ narrowed: 'await withinOffer(tenantId, systemPolicy(), schema)' }],
  // One call for reading and making; `makeLead` alone writes, and it hands over the narrowed policy.
  'sites/entries/records.ts': [
    { narrowed: 'await withinOffer(db.tenantId, systemPolicy(), schema)' },
  ],
  'usage-sweep.ts': [{ reads: 'countRecords: totals only' }],
};

/**
 * The writes of the system on documents (`@erp/records/system`), which ask no policy: how often each
 * file makes them, and which question to the caller's own, narrowed store stands before them
 * (`invoicing.test.ts` beside this file holds it for a company on an offer).
 */
const SYSTEM_WRITES: Record<string, { calls: Record<string, number>; asked: string }> = {
  'invoicing/payments.ts': {
    calls: { writeSystemColumns: 1 },
    asked: 'the paid amount: `allows(…, "pay")`',
  },
  'invoicing/post.ts': {
    calls: {
      insertSystemRows: 2,
      replaceSystemRows: 1,
      writeSystemColumns: 2,
      writeSystemRows: 2,
    },
    asked:
      'a posting: `allows(…, "post")`; a credit note: the right to post and to create one ' +
      '(`credit.ts`); the places of a saved draft: as `keepPlaces` above',
  },
  'invoicing/recalc.ts': {
    calls: { replaceSystemRows: 1, writeSystemColumns: 1, writeSystemRows: 1 },
    asked: 'the figures of a draft, after a save of it or of a line that the store let pass',
  },
};

/** The files that ask the configuration for an access: each gives the kinds of the offer. */
const LOADERS = ['loadAccess', 'loadPortalAccess', 'loadLinkAccess', 'linkChoices'];

const expected = Object.fromEntries(
  Object.entries(STORES).map(([path, why]) => [path, why.length] as const),
);

describe('the record stores of the server', () => {
  it('each call of `createRecordStore` is listed with its reason', () => {
    expect(callsOf('createRecordStore')).toEqual(expected);
  });

  it('each write of the system on documents is listed with what was asked before it', () => {
    const found: Record<string, Record<string, number>> = {};
    for (const name of [
      'insertSystemRows',
      'replaceSystemRows',
      'writeSystemColumns',
      'writeSystemRows',
    ]) {
      for (const [path, n] of Object.entries(callsOf(name)))
        found[path] = { ...found[path], [name]: n };
    }
    expect(found).toEqual(
      Object.fromEntries(Object.entries(SYSTEM_WRITES).map(([path, { calls }]) => [path, calls])),
    );
  });

  it('a file that narrows holds the narrowing it is listed with', () => {
    const textOf = new Map(files().map(({ path, text }) => [path, text]));
    for (const [path, reasons] of Object.entries(STORES)) {
      for (const why of reasons) {
        if ('narrowed' in why) expect(textOf.get(path), path).toContain(why.narrowed);
      }
    }
  });

  it('goes red when a caller is added, in a listed file or in a new one', () => {
    const known = files();
    const more = (path: string) => [
      ...known.filter((file) => file.path !== path),
      {
        path,
        text: `${known.find((file) => file.path === path)?.text ?? ''}\ncreateRecordStore({ db })`,
      },
    ];
    expect(callsOf('createRecordStore', known)).toEqual(expected);
    expect(callsOf('createRecordStore', more('context.ts'))).not.toEqual(expected);
    expect(callsOf('createRecordStore', more('somewhere/new.ts'))).not.toEqual(expected);
  });

  it('every access asked of the configuration is given the kinds of the offer', () => {
    const calls = LOADERS.flatMap((name) =>
      files().flatMap(({ path, text }) =>
        [...text.matchAll(new RegExp(`\\b${name}\\(`, 'g'))].map((m) => ({
          path,
          name,
          // To the end of the statement, and the lines before it that build its input.
          text: text.slice(Math.max(0, m.index - 700), text.indexOf(';', m.index)),
        })),
      ),
    );
    expect(calls.length).toBeGreaterThan(8);
    for (const { path, name, text } of calls) {
      expect(text, `${path}: ${name}`).toMatch(/recordTypes(:|,| })/);
    }
  });
});
