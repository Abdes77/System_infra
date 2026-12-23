// @vitest-environment node
// `errors.json` has a row for every number of the wire's tables, with the class and the code the wire gives
// it, and says who must act as the table of Q41.1553, 4 does.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../../ads-wire-meta/src/index.ts';
import type { WireContext, WireOperation } from '../../../../../../ads-wire-meta/src/wire.ts';
import { respond } from '../../../../../../ads-wire-meta/test/answer.ts';
import { defaultContext } from '../../../../../../ads-wire-meta/test/conformance/context.ts';
import { fixtureFiles } from '../../../../../../ads-wire-meta/test/fixture-files.ts';
import { type ErrorCase, errorCases, LEAVES, type Person, readErrorCases } from './errors.ts';

const cases = errorCases();
const each = it.each(
  cases.map((c): [string, ErrorCase] => [`${c.code} ${c.operation} ${c.origin}`, c]),
);

const source = readFileSync(
  new URL('../../../../../../ads-wire-meta/src/errors.ts', import.meta.url),
  'utf8',
);
/** Every row of the wire's tables, read from its text: its class, its numbers and its pairs. */
const tables = [
  ...source.matchAll(
    /\{\s*class: '(\w+)',\s*codes: (\[.*?\]),?\s*(?:pairs: (\[[^\]]*\]),?\s*)?\}/gs,
  ),
].map(([, name = '', codes = '', pairs = '']) => {
  const text = codes.replaceAll(/(?<=\d)_(?=\d)/g, '');
  const ranges = [...text.matchAll(/range\((\d+), (\d+)\)/g)].map(([, from, to]) => ({
    from: Number(from),
    to: Number(to),
  }));
  const rest = text.replaceAll(/range\([^)]*\)/g, '');
  return {
    class: name,
    ranges,
    codes: [...rest.matchAll(/\d+/g)].map(([number]) => Number(number)),
    pairs: [...pairs.matchAll(/'([^']+)'/g)].map(([, pair = '']) => pair),
  };
});
/** A number the wire writes as a word: `code === 3979 ? 'account_limit'`. */
const WORDS = new Map(
  [...source.matchAll(/code === (\d+) \? '(\w+)'/g)].map(([, code, word]) => [word, Number(code)]),
);

/** The refusals of our own in the table of Q41.1553, 4. */
const OURS = ['dsa_name_missing', 'our_name_missing', 'dsa_name_too_long', 'dsa_unclear'];

/** The two numbers of a code, before and after the slash. */
const numbersOf = ({ code }: ErrorCase): [number | null, number | null] => {
  const word = WORDS.get(code);
  if (word !== undefined) return [word, null];
  if (!/^-?\d/.test(code)) return [null, null];
  const [first, second] = code.split('/').map(Number);
  return [first ?? null, second ?? null];
};
/** Meta does not say whether a long number is a code or a subcode, so it counts in both places. */
const LONG = 1_000_000;
const has = (c: ErrorCase, number: number) => {
  const [code, subcode] = numbersOf(c);
  return code === number || (number >= LONG && subcode === number);
};

const operationOf = (name: string) => {
  const operations: object = name.startsWith('manager.') ? { ...wire.manager } : wire.operations;
  const found = Object.entries(operations).find(([key]) => key === name.replace('manager.', ''));
  return found?.[1] as WireOperation<unknown, unknown> | undefined;
};
const builds = fixtureFiles<{ ctx?: Partial<WireContext>; input: unknown }>('build');

/** What the wire makes of an answer of Meta with this code. */
function heard(c: ErrorCase) {
  const operation = operationOf(c.operation);
  const folder = `${c.operation.replace('manager.', '')}/`;
  const build = builds.find(([path]) => path.startsWith(folder))?.[1];
  if (!operation || !build) throw new Error(`the wire has no ${c.operation}`);
  const [code, error_subcode] = numbersOf(c);
  const status = /^http_(\d{3})$/.exec(c.code)?.[1];
  const answer =
    code !== null
      ? respond({ error: { code, error_subcode: error_subcode ?? undefined, message: 'm' } }, 400)
      : status
        ? respond('<html>', Number(status))
        : respond({});
  const read = operation.parse({ ...defaultContext, ...build.ctx }, build.input, answer);
  if (read.ok) throw new Error('taken for a success');
  return read.error;
}

/** Everything that can be made; a lost upload is made again, for nothing at Meta is in doubt. */
const UPLOADS = ['uploadImage', 'uploadVideo'];
const isCreate = ({ operation }: ErrorCase) =>
  /^(manager\.)?create/.test(operation) || UPLOADS.includes(operation);
const isRead = ({ operation }: ErrorCase) => operationOf(operation)?.effect === 'read';
/** On a Page: the three that need its token, and the leads of a form. */
const ON_PAGE = ['listLeadForms', 'createLeadForm', 'subscribeLeads', 'listLeads'];
/** They are no change of the journal: the caller gets the error. */
const NO_CHANGE = ['subscribeLeads', 'createConversion', 'sendResults'];

const textOf = (person: Person | null) => person && `${person.who} ${person.need} ${person.then}`;
/** The table of Q41.1553, 4, written down a second time. */
function personOf(c: ErrorCase): string | null {
  const isManaged = c.origin === 'managed';
  const theirs = isManaged ? 'staff' : 'tenant';
  if (c.code === 'dsa_name_missing') return 'tenant legal_name wait';
  if (c.code === 'our_name_missing') return 'staff our_name wait';
  if (c.code === 'dsa_name_too_long' || c.code === 'dsa_unclear') return 'tenant legal_name fail';
  if ([3858079, 3858081, 3858152].some((n) => has(c, n))) return 'tenant legal_name fail';
  if ([3858634, 3858636].some((n) => has(c, n))) return `${theirs} verify_advertiser fail`;
  const code = numbersOf(c)[0] ?? 0;
  const namesPage =
    ON_PAGE.includes(c.operation) || (isManaged && /^createAd(Group)?$/.test(c.operation));
  const isRight = code === 10 || (code >= 200 && code <= 299);
  return isRight && namesPage ? `${theirs} page_access wait` : null;
}

/** What the core does by class, and the codes for which the spec names something else. */
function leavesOf(c: ErrorCase): string {
  if (c.person?.then === 'fail') return 'failed_for_person';
  if (c.person)
    return isRead(c) || NO_CHANGE.includes(c.operation) ? 'need_shown' : 'waits_for_person';
  const isManager = c.operation.startsWith('manager.');
  const passing = isRead(c) || UPLOADS.includes(c.operation) ? 'read_again' : 'in_doubt';
  const tooMuch = has(c, 1487534) || has(c, 1504018);
  const byClass: Record<ErrorCase['class'], string> = {
    rate: ['613/1487632', '613/4841018'].includes(c.code) ? 'object_waits' : 'waits_as_told',
    quota: isManager ? 'open_by_hand' : 'next_hour',
    auth: 'account_needs_tenant',
    permission: isManager ? 'manager_access' : 'account_needs_tenant',
    billing: 'raising_held',
    policy: 'rejected',
    notFound: c.code === '100/33' ? 'object_kept' : 'looked_up',
    conflict: isManager
      ? 'counts_as_asked'
      : c.operation === 'createConversion'
        ? 'to_staff'
        : 'read_by_marker',
    invalid: isRead(c)
      ? tooMuch
        ? 'half_the_days'
        : 'read_failed'
      : isCreate(c)
        ? 'our_mistake'
        : 'failed',
    transient: passing,
    unknown: passing,
  };
  return byClass[c.class];
}

describe('the numbers of the wire', () => {
  it('are read whole from its text', () => {
    const table = source.slice(source.indexOf('const NAMED'), source.indexOf('How long to wait'));
    expect(tables).toHaveLength([...table.matchAll(/class: '/g)].length);
    expect(tables.reduce((sum, { codes }) => sum + codes.length, 0)).toBeGreaterThan(70);
    expect(tables.flatMap(({ ranges }) => ranges)).toHaveLength(2);
    // Whatever digits the table has beside what was read would be a number nobody looks for.
    const read = tables.flatMap(({ codes, pairs, ranges }) => [
      ...codes.map(String),
      ...pairs.flatMap((pair) => pair.split('/')),
      ...ranges.flatMap(({ from, to }) => [`${from}`, `${to}`]),
    ]);
    const code = table.replaceAll(/\/\*.*?\*\/|\/\/.*/gs, '').replaceAll(/(?<=\d)_(?=\d)/g, '');
    expect([...code.matchAll(/\d+/g)].map(([number]) => number).sort()).toEqual(read.sort());
  });

  it.each(tables.map((row) => [`${row.class}, ${row.codes[0] ?? row.pairs[0]}`, row] as const))(
    'each has a row: %s',
    (_name, row) => {
      const ofClass = cases.filter((c) => c.class === row.class);
      for (const number of row.codes) {
        expect(
          ofClass.some((c) => has(c, number)),
          `${number}`,
        ).toBe(true);
      }
      for (const pair of row.pairs) expect(ofClass.map((c) => c.code)).toContain(pair);
      for (const { from, to } of row.ranges) {
        const inside = ofClass.map((c) => numbersOf(c)[0] ?? 0).filter((n) => n >= from && n <= to);
        expect(inside).toEqual(expect.arrayContaining([from, to]));
        expect(inside.some((n) => n > from && n < to)).toBe(true);
      }
    },
  );

  it('has a row for each time Meta names', () => {
    const waits = [...source.matchAll(/'(\d+\/\d+)': \d/g)].map(([, pair]) => pair);
    expect(waits).toHaveLength(3);
    expect(cases.map((c) => c.code)).toEqual(expect.arrayContaining(waits));
  });
});

describe('each case', () => {
  it('stands once for its code, operation and origin', () => {
    const names = cases.map((c) => `${c.code} ${c.operation} ${c.origin}`);
    expect(new Set(names).size).toBe(names.length);
  });

  each('%s: class and code as the wire has them', (_name, c) => {
    if (OURS.includes(c.code)) {
      expect([c.class, c.operation]).toEqual(['invalid', 'setDsaDefaults']);
      return;
    }
    const error = heard(c);
    expect({ class: error.class, code: error.code }).toEqual({ class: c.class, code: c.code });
    // Only an error that was certainly not applied may end a change.
    const isOpen = c.leaves === 'in_doubt' || c.leaves === 'read_again';
    expect(error.outcome).toBe(isOpen ? 'unknown' : 'not_applied');
  });

  each('%s: who must act, and what is left', (_name, c) => {
    expect(textOf(c.person)).toBe(personOf(c));
    expect(c.leaves).toBe(leavesOf(c));
  });
});

describe('the cases there are', () => {
  it('leave every state behind that the spec names', () => {
    expect(new Set(cases.map((c) => c.leaves))).toEqual(new Set(Object.keys(LEAVES)));
  });

  it('have every line of the table of persons, and a near miss of each', () => {
    const codes = cases.filter((c) => c.person).map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(OURS));
    for (const form of [
      /^10$/,
      /^10\/\d+$/,
      /^200$/,
      /^299\/\d+$/,
      /^100\/3858079$/,
      /^3858079$/,
    ]) {
      expect(
        codes.some((code) => form.test(code)),
        `${form}`,
      ).toBe(true);
    }
    for (const origin of ['managed', 'connected']) {
      const rights = cases.filter((c) => c.person?.need === 'page_access' && c.origin === origin);
      expect(new Set(rights.map((c) => c.operation))).toEqual(
        new Set([...ON_PAGE, ...(origin === 'managed' ? ['createAd', 'createAdGroup'] : [])]),
      );
      const verify = cases.filter(
        (c) => c.person?.need === 'verify_advertiser' && c.origin === origin,
      );
      expect(verify.some((c) => has(c, 3858634)) && verify.some((c) => has(c, 3858636))).toBe(true);
    }
    const free = cases.filter((c) => c.person === null).map((c) => c.code);
    const near = ['100/200', '100/10', '2000', '199', '300', '11', '100/3858078', '3858080'];
    expect(free).toEqual(expect.arrayContaining(near));
  });
});

describe('the reader', () => {
  const good = cases.find((c) => c.code === '100/3858079') as ErrorCase;
  const broken: [string, unknown][] = [
    ['another class', { ...good, class: 'fatal' }],
    ['another origin', { ...good, origin: 'agency' }],
    ['no sentence', { ...good, given: '' }],
    ['a state nobody knows', { ...good, leaves: 'done' }],
    ['no word on the person', { ...good, person: undefined }],
    ['a need nobody knows', { ...good, person: { ...good.person, need: 'money' } }],
    ['a member too many', { ...good, note: 'x' }],
  ];

  it.each(broken)('throws with the code of the case: %s', (_what, value) => {
    expect(readErrorCases({ cases: [good] })).toEqual([good]);
    expect(() => readErrorCases({ cases: [good, value] })).toThrow('errors.json, 100/3858079: ');
  });

  it('throws for a case without a code and for a file without cases', () => {
    expect(() => readErrorCases({ cases: [good, {}] })).toThrow('errors.json, number 1: ');
    expect(() => readErrorCases({ cases: [] })).toThrow();
  });
});
