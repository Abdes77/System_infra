// The contract group `ledger` (docs/design/part-18.md 4.2): exactly six procedures with their
// metas, every bound of their inputs, a sample of every answer, and its place in the tenant contract.
import { isContractProcedure } from '@orpc/contract';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { ledger } from '../src/contract/ledger.ts';
import type { LedgerSettings, ProcedureMeta } from '../src/index.ts';
import * as index from '../src/index.ts';
import * as forms from '../src/schemas/ledger.ts';

const ID = '0192f0a1-7b3c-7d4e-8f50-123456789abc';
const OTHER = '0192f0a1-7b3c-7d4e-8f50-123456789abd';

interface Procedure {
  meta: ProcedureMeta;
  input: z.ZodType;
  output: z.ZodType;
  errors: string[];
}
const procedures = new Map<string, Procedure>();
index.eachProcedure(ledger, (path, p) => {
  if (!isContractProcedure(p)) return;
  const def = p['~orpc'];
  procedures.set(path.join('.'), {
    meta: def.meta as ProcedureMeta,
    input: def.inputSchema as z.ZodType,
    output: def.outputSchema as z.ZodType,
    errors: Object.keys(def.errorMap),
  });
});

const get = (path: string): Procedure => {
  const found = procedures.get(path);
  if (!found) throw new Error(`no procedure ${path}`);
  return found;
};

const admin = { feature: 'ledger.core', scope: 'tenant', grant: 'customize' };
const member = { feature: 'ledger.core', scope: 'tenant' };
const METAS = {
  'chart.install': { ...admin, effect: 'change' },
  'entries.check': { ...member, effect: 'read' },
  'entries.post': { ...member, effect: 'change' },
  'entries.reverse': { ...member, effect: 'change' },
  'settings.get': { ...member, effect: 'read' },
  'settings.set': { ...admin, effect: 'change' },
};

/** The full valid input of each procedure. */
const FULL: Record<string, Record<string, unknown>> = {
  'chart.install': { legalEntityId: ID, commandId: OTHER },
  'entries.check': { id: ID },
  'entries.post': { id: ID, expectedVersion: 1, commandId: OTHER },
  'entries.reverse': { id: ID, date: '2028-02-29', description: 'Wrong day', commandId: OTHER },
  'settings.get': { legalEntityId: ID },
  'settings.set': {
    legalEntityId: ID,
    expectedVersion: 0,
    patch: {
      accounts: { bank: ID, sales_goods_eu: null },
      autoPost: false,
      autopostFrom: '2027-01-01',
    },
  },
};
/** The members of each input that may be left out. */
const OPTIONAL: Record<string, string[]> = {
  'entries.reverse': ['date', 'description'],
  'settings.set': ['expectedVersion'],
};

const accepts = (path: string, input: unknown) => {
  const result = get(path).input.safeParse(input);
  expect(result.error, JSON.stringify(input)).toBeUndefined();
  expect(result.data).toEqual(input);
};
const refuses = (path: string, input: unknown) =>
  expect(get(path).input.safeParse(input).success, JSON.stringify(input)?.slice(0, 200)).toBe(
    false,
  );

const NO_UUID = [
  ID.toUpperCase(),
  ID.replaceAll('-', ''),
  `{${ID}}`,
  ` ${ID}`,
  `${ID}\n`,
  `${ID}0`,
  ID.replace('a', 'g'),
  '',
  7,
  null,
];
const NO_DAY = [
  '2027-02-29',
  '2100-02-29',
  '2027-04-31',
  '2027-13-01',
  '2027-00-10',
  '2027-01-00',
  '0000-01-01',
  '2027-1-1',
  '20270101',
  '2027-01-01T00:00:00Z',
  '2027-01-01\n',
  '',
  20270101,
];

describe('the procedures of the group ledger', () => {
  it('are exactly six, each with its feature, scope, grant and effect', () => {
    expect(Object.fromEntries([...procedures].map(([path, p]) => [path, p.meta]))).toEqual(METAS);
  });

  it('declare every error code, as each procedure of the contract does', () => {
    for (const [path, p] of procedures) {
      expect(p.errors.sort(), path).toEqual([...index.ERROR_CODES].sort());
    }
  });

  it('are in `contract`, and `schemas` holds their forms', () => {
    expect(index.contract.ledger).toBe(ledger);
    expect(index.procedurePaths(index.contract).filter((p) => p.startsWith('ledger'))).toEqual(
      Object.keys(METAS)
        .map((path) => `ledger.${path}`)
        .sort(),
    );
    expect(index.schemas).toMatchObject(forms);
  });

  it('take no API key', () => {
    for (const [path, p] of procedures) expect(p.meta.publicApi, path).toBeUndefined();
  });

  it('may say why with NOT_FOUND, with a reason and nothing else', () => {
    const notFound = index.contract.ledger.settings.get['~orpc'].errorMap.NOT_FOUND;
    expect(notFound.status).toBe(404);
    expect(notFound.data.parse(undefined)).toBeUndefined();
    const reason = 'ledger_not_installed';
    expect(notFound.data.parse({ reason, id: ID })).toEqual({ reason });
  });
});

describe('the inputs', () => {
  it.each(Object.keys(METAS))(
    '%s takes the valid shape, with and without optional members',
    (path) => {
      const full = FULL[path] ?? {};
      accepts(path, full);
      for (const key of Object.keys(full)) {
        const { [key]: _, ...rest } = full;
        if (OPTIONAL[path]?.includes(key)) accepts(path, rest);
        else refuses(path, rest);
      }
    },
  );

  it.each(Object.keys(METAS))('%s refuses no input, a list and an unknown member', (path) => {
    refuses(path, undefined);
    refuses(path, null);
    refuses(path, [FULL[path]]);
    refuses(path, { ...FULL[path], tenantId: ID });
  });

  it.each([
    ['chart.install', ['legalEntityId', 'commandId']],
    ['entries.check', ['id']],
    ['entries.post', ['id', 'commandId']],
    ['entries.reverse', ['id', 'commandId']],
    ['settings.get', ['legalEntityId']],
    ['settings.set', ['legalEntityId']],
  ])('%s takes only lower-case UUIDs', (path, members) => {
    for (const key of members)
      for (const bad of NO_UUID) refuses(path, { ...FULL[path], [key]: bad });
  });

  it('chart.install takes no chart: the pack of the country decides it', () => {
    refuses('chart.install', { ...FULL['chart.install'], chart: 'se-bas' });
  });

  it('entries.post takes a version from 1 to the largest the column holds', () => {
    const post = FULL['entries.post'];
    accepts('entries.post', { ...post, expectedVersion: 2_147_483_647 });
    for (const bad of [0, -1, 1.5, 2_147_483_648, Number.NaN, '1', null])
      refuses('entries.post', { ...post, expectedVersion: bad });
  });

  it('entries.reverse takes a real calendar day and a description of at most 500 characters', () => {
    const reverse = FULL['entries.reverse'];
    for (const bad of [...NO_DAY, null]) refuses('entries.reverse', { ...reverse, date: bad });
    accepts('entries.reverse', { ...reverse, description: 'x'.repeat(500) });
    for (const bad of ['x'.repeat(501), 5, null])
      refuses('entries.reverse', { ...reverse, description: bad });
  });

  it('settings.set takes a version from 0 to the largest the column holds', () => {
    const set = FULL['settings.set'];
    accepts('settings.set', { ...set, expectedVersion: 2_147_483_647 });
    for (const bad of [-1, 0.5, 2_147_483_648, '0', null])
      refuses('settings.set', { ...set, expectedVersion: bad });
  });

  it('settings.set takes a patch with any of its members and no other', () => {
    const set = (patch: unknown) => ({ legalEntityId: ID, patch });
    for (const patch of [
      {},
      { accounts: {} },
      { accounts: { bank: null } },
      { autoPost: true },
      { autopostFrom: null },
    ])
      accepts('settings.set', set(patch));
    for (const patch of [
      null,
      { chart: 'se-bas' },
      { accounts: null },
      { accounts: [ID] },
      { autoPost: 'true' },
      { autoPost: null },
    ])
      refuses('settings.set', set(patch));
    for (const bad of NO_DAY) refuses('settings.set', set({ autopostFrom: bad }));
  });

  it('settings.set takes role keys of 1 to 40 letters and underscores, each with an id or null', () => {
    const set = (accounts: unknown) => ({ legalEntityId: ID, patch: { accounts } });
    accepts('settings.set', set({ [`a${'_'.repeat(39)}`]: ID, a: null }));
    for (const key of ['', 'Bank', '_bank', 'bank1', 'bank.x', 'bank-x', 'bank\n', 'a'.repeat(41)])
      refuses('settings.set', set({ [key]: ID }));
    for (const bad of NO_UUID.filter((v) => v !== null))
      refuses('settings.set', set({ bank: bad }));
  });

  it('settings.set takes at most 100 accounts', () => {
    const letter = (n: number) => String.fromCharCode(97 + n);
    const roles = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `r_${letter(Math.floor(i / 26))}${letter(i % 26)}`,
          ID,
        ]),
      );
    const set = (count: number) => ({ legalEntityId: ID, patch: { accounts: roles(count) } });
    expect(Object.keys(roles(101))).toHaveLength(101);
    accepts('settings.set', set(100));
    refuses('settings.set', set(101));
  });

  it('settings.set never hands on the key __proto__', () => {
    const accounts: unknown = JSON.parse(`{"__proto__":"${ID}","bank":"${ID}"}`);
    const result = get('settings.set').input.safeParse({ legalEntityId: ID, patch: { accounts } });
    const data = result.data as { patch: { accounts: object } } | undefined;
    expect(Object.entries(data?.patch.accounts ?? {})).toEqual([['bank', ID]]);
    expect(Object.getPrototypeOf(data?.patch.accounts)).toBe(Object.prototype);
  });
});

describe('the answers', () => {
  const settings: LedgerSettings = {
    legalEntityId: ID,
    chart: 'se-bas',
    accounts: { bank: OTHER, cash: null },
    autoPost: true,
    autopostFrom: null,
    roles: [{ key: 'bank', kinds: ['asset'], usedBy: 'invoicing' }],
    version: 0,
  };
  const row = {
    id: ID,
    typeId: OTHER,
    ownerId: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2027-01-01T00:00:00.000Z',
    updatedBy: null,
    version: 2,
    values: { status: 'posted', total: { amount: 12500, currency: 'SEK' } },
  };
  const sums = { debit: 12500, credit: 12000, difference: 500, currency: 'SEK' };
  const samples: [string, unknown][] = [
    ['chart.install', { added: ['1930'], skipped: ['3001'], rolesSet: ['bank'] }],
    ['chart.install', { added: [], skipped: [], rolesSet: [] }],
    ['entries.check', { ...sums, issues: [{ path: 'lines', code: 'unbalanced' }] }],
    ['entries.check', { ...sums, credit: 12500, difference: 0, issues: [] }],
    ['entries.post', row],
    ['entries.reverse', { id: ID, number: 'A-2027-0002' }],
    ['settings.get', settings],
    ['settings.set', { ...settings, autopostFrom: '2027-01-01', version: 3 }],
  ];

  it.each(samples)('%s parses a sample', (path, sample) => {
    expect(get(path).output.parse(sample)).toEqual(sample);
  });

  it('cover every procedure, and none parses an empty object', () => {
    expect([...new Set(samples.map(([path]) => path))].sort()).toEqual(
      [...procedures.keys()].sort(),
    );
    for (const [path, p] of procedures) expect(p.output.safeParse({}).success, path).toBe(false);
  });

  it('entries.check answers a draft whose sums leave the safe integers, with its issue', () => {
    const debit = 2 * Number.MAX_SAFE_INTEGER;
    const sample = {
      debit,
      credit: 0,
      difference: debit,
      currency: 'SEK',
      issues: [{ path: 'lines', code: 'out_of_range' }],
    };
    expect(get('entries.check').output.parse(sample)).toEqual(sample);
  });

  it('give LedgerSettings from the package index', () => {
    expectTypeOf<LedgerSettings>().toEqualTypeOf<z.output<typeof forms.ledgerSettingsSchema>>();
    expectTypeOf<LedgerSettings>().toEqualTypeOf<{
      legalEntityId: string;
      chart: string;
      accounts: Record<string, string | null>;
      autoPost: boolean;
      autopostFrom: string | null;
      roles: { key: string; kinds: string[]; usedBy: string }[];
      version: number;
    }>();
  });
});
