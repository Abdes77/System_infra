// @vitest-environment node
// The four files of judgments say what the spec says (Q41.1508, 2; Q41.1547; Q41.1548), each edge on both
// sides. The rules stand here once more, in the shortest form, so that a slip in a number shows; the code
// of the judgments is written later and is held against the same files.
import { describe, expect, it } from 'vitest';
import { WIRE_NOTES, wire } from '../../../../../../ads-wire-meta/src/index.ts';
import {
  type Cap,
  capCases,
  countries,
  type JudgeCase,
  type NamesCase,
  namesCases,
  type RequestCase,
  raising,
  readCapCases,
  readCountries,
  readNamesCases,
  readRaising,
} from './judgments.ts';

const { ask, request, judge, start } = capCases();
const names = namesCases();
const byId = <T extends { id: string }>(list: T[]) =>
  it.each(list.map((c): [string, T] => [c.id, c]));

describe('the countries', () => {
  const file = countries();
  const list = file.countries;
  const EU = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE';
  const EUROPE = `${EU} AX GF GP MF MQ RE YT`.split(' ');
  const NEAR = [
    ...'AD AI AL BA BR BY CH DM GB GG GI IM JE KM KN LC LI MA MC MD ME MK MS NO RS RU'.split(' '),
    ...'SM SR SX TN TR UA VA XK AG BL BQ DZ'.split(' '),
  ];
  /** `near`, though the land is further than 80 km. */
  const EXCEPTIONS: Readonly<Record<string, string>> = {
    IM: 'the spec has it; 83 km from Chicken Rock to Ireland, and two names too many do no harm',
  };

  it('are all of ISO 3166-1 and Kosovo, once each, by their code', () => {
    const codes = list.map((c) => c.code);
    expect(codes).toHaveLength(250);
    expect(codes).toEqual([...new Set(codes)].sort());
    expect(codes).toContain('XK');
    const known = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
    expect(codes.filter((code) => known.of(code) === undefined)).toEqual([]);
    // Groups, retired codes and parts of a country, which `Intl` knows too.
    const none = 'AC AN BU CP CS DD DG EA EU EZ FX IC SU TA TP UK UN XA XB YU ZR ZZ'.split(' ');
    expect(codes.filter((code) => none.includes(code))).toEqual([]);
  });

  it("have Meta's 34 places, as the spec and the note of the wire name them", () => {
    const europe = list.filter((c) => c.europe).map((c) => c.code);
    expect(europe).toEqual([...EUROPE].sort());
    const note = /shown in ((?:[A-Z]{2}(?:, | or )?)+)/.exec(WIRE_NOTES.createAdGroup.note)?.[1];
    expect(note?.match(/[A-Z]{2}/g)?.sort()).toEqual(europe);
    for (const c of list.filter((x) => x.europe))
      expect([c.near, c.km], c.code).toEqual([false, 0]);
  });

  it('are near exactly up to 80 km, but for the exceptions', () => {
    const rest = list.filter((c) => !c.europe);
    const near = rest.filter((c) => c.near).map((c) => c.code);
    expect(near).toEqual(expect.arrayContaining(NEAR));
    const measured = rest.filter((c) => c.km !== null && c.km <= 80).map((c) => c.code);
    expect(near).toEqual([...measured, ...Object.keys(EXCEPTIONS)].sort());
    for (const code of Object.keys(EXCEPTIONS)) expect(measured).not.toContain(code);
  });
});

describe('the names', () => {
  const MAX = 512;
  const clean = (name: string | null) => name?.trim() || null;
  const stateOf = (c: NamesCase, wanted: (string | null)[]) => {
    const there = [clean(c.stands.payor), clean(c.stands.beneficiary)];
    const count = there.filter((name) => name !== null).length;
    if (count < 2) return count === 0 ? 'missing' : 'half';
    return there.every((name, i) => name === wanted[i]) ? 'same' : 'other';
  };

  byId(names)('%s', (_id, c) => {
    const managed = c.origin === 'managed';
    const legal = clean(c.legalName);
    const payor = managed ? clean(c.payerName) : legal;
    const state = stateOf(c, [payor, legal]);
    expect(c.state).toBe(state);
    const decide = (): NamesCase['then'] => {
      if (!managed && state === 'half') return { refuse: 'dsa_unclear' };
      if (!managed && state !== 'missing') return { keep: true };
      if (payor === null) return { refuse: managed ? 'our_name_missing' : 'dsa_name_missing' };
      if (legal === null) return { refuse: 'dsa_name_missing' };
      if (payor.length > MAX || legal.length > MAX) return { refuse: 'dsa_name_too_long' };
      return state === 'same' ? { keep: true } : { set: { payor, beneficiary: legal } };
    };
    expect(c.then).toEqual(decide());
  });

  it('are at least 20, with every state and every end under both origins', () => {
    expect(names.length).toBeGreaterThanOrEqual(20);
    const ends = (origin: string) => {
      const own = names.filter((c) => c.origin === origin);
      const end = ({ then }: NamesCase) => ('refuse' in then ? then.refuse : Object.keys(then)[0]);
      return [new Set(own.map((c) => c.state)), new Set(own.map(end))];
    };
    const states = new Set(['same', 'missing', 'other', 'half']);
    const both = ['keep', 'set', 'dsa_name_missing', 'dsa_name_too_long'];
    expect(ends('managed')).toEqual([states, new Set([...both, 'our_name_missing'])]);
    expect(ends('connected')).toEqual([states, new Set([...both, 'dsa_unclear'])]);
    const lengths = names.map((c) => clean(c.legalName)?.length);
    expect(lengths).toEqual(expect.arrayContaining([512, 513]));
  });
});

describe('the limit: what is asked for', () => {
  byId(ask)('%s: the wire writes it', (_id, c) => {
    const ctx = {
      accountId: '1001',
      managerId: null,
      currency: c.currency,
      currencyDigits: c.digits,
      timeZone: 'UTC',
      identityId: null,
      now: '2027-01-15T12:00:00Z',
    };
    const { spentMinor, moreMinor } = c;
    const built = wire.operations.setAccountCap?.build(ctx, { spentMinor, moreMinor });
    expect(JSON.parse(String(built?.body))).toEqual({ spend_cap: c.writes });
    const [whole = '', part = ''] = c.writes.split('.');
    expect(BigInt(whole + part.padEnd(c.digits, '0').slice(0, c.digits))).toBe(
      BigInt(c.askedMinor),
    );
    // Less than one whole unit is lost by rounding, and nothing is ever added.
    const sum = spentMinor + moreMinor;
    expect(c.askedMinor).toBeLessThanOrEqual(sum);
    expect(sum - c.askedMinor).toBeLessThan(10 ** c.digits);
    expect(c.askedMinor).toBeGreaterThanOrEqual(10 ** c.digits);
  });

  it('has 10 rows or more, with one unit and a large sum in each of the five currencies', () => {
    expect(ask.length).toBeGreaterThanOrEqual(10);
    for (const currency of ['USD', 'JPY', 'TWD', 'BHD', 'PKR']) {
      const own = ask.filter((c) => c.currency === currency);
      expect(
        own.some((c) => c.askedMinor === 10 ** c.digits),
        currency,
      ).toBe(true);
      expect(
        own.some((c) => c.askedMinor > 1e11),
        currency,
      ).toBe(true);
    }
    const rests = ask.filter((c) => c.spentMinor + c.moreMinor > c.askedMinor);
    expect(new Set(rests.map((c) => c.currency))).toEqual(new Set(['TWD', 'CRC', 'BHD', 'JOD']));
  });
});

describe('the limit: the request', () => {
  const decide = (c: RequestCase): RequestCase['then'] => {
    if (c.shareLeftMinor === null) return { refuse: 'share_unknown' };
    const more = Math.min(c.moreMinor, c.shareLeftMinor);
    if (more < 10 ** c.digits) return { refuse: 'share_used_up' };
    const spentMinor = c.before === null ? c.ownSpentMinor : c.before.spentMinor;
    if (spentMinor === null) return { refuse: 'spent_unknown' };
    return { spentMinor, moreMinor: Math.min(more, (c.atMost ?? Infinity) - spentMinor) };
  };

  byId(request)('%s', (_id, c) => {
    expect(c.then).toEqual(decide(c));
    // Less than one unit is never asked for, also when `atMost` cuts.
    if ('moreMinor' in c.then) expect(c.then.moreMinor).toBeGreaterThanOrEqual(10 ** c.digits);
  });

  it('has 18 rows or more, one unit and just below it from the change and from the share', () => {
    expect(request.length).toBeGreaterThanOrEqual(18);
    for (const member of ['moreMinor', 'shareLeftMinor'] as const) {
      const own = request.filter((c) => c.currency === 'USD').map((c) => c[member]);
      expect(own, member).toEqual(expect.arrayContaining([0, 99, 100]));
    }
    const second = request.filter((c) => c.atMost !== null);
    const cut = second.filter(
      (c) =>
        'moreMinor' in c.then &&
        c.then.moreMinor < (decide({ ...c, atMost: null }) as { moreMinor: number }).moreMinor,
    );
    expect([second.length > 4, cut.length > 0]).toEqual([true, true]);
  });
});

describe('the limit: the look after it', () => {
  const FULL = 15 * 60_000;
  const decide = (c: JudgeCase): JudgeCase['then'] => {
    const { after, askedMinor: asked } = c;
    const right = (cap: Cap) =>
      cap.amountMinor <= asked && cap.amountMinor >= asked - c.wholeUnitMinor;
    if (after === null || !right(after)) {
      if (c.sinceSetMs < FULL) return { lookAgainMs: 60_000 };
      return { refuse: c.second ? 'cap_unclear' : 'not_confirmed' };
    }
    if (after.spentMinor < c.usedSpentMinor) {
      return c.second ? { refuse: 'cap_unclear' } : { again: { spentMinor: after.spentMinor } };
    }
    // Own figures that are not known any more are no 0: the count may still start anew.
    const early = c.first && c.ownSpentMinor !== 0 && c.sinceSetMs < FULL;
    return early ? { lookAgainMs: FULL - c.sinceSetMs } : 'done';
  };

  byId(judge)('%s', (_id, c) => expect(c.then).toEqual(decide(c)));

  it('has 24 rows or more, and every end on both looks where there is one', () => {
    expect(judge.length).toBeGreaterThanOrEqual(24);
    const end = ({ then }: JudgeCase) =>
      then === 'done' ? then : 'refuse' in then ? then.refuse : Object.keys(then)[0];
    const ends = (second: boolean) => new Set(judge.filter((c) => c.second === second).map(end));
    expect(ends(false)).toEqual(new Set(['done', 'lookAgainMs', 'again', 'not_confirmed']));
    expect(ends(true)).toEqual(new Set(['done', 'lookAgainMs', 'cap_unclear']));
    const off = new Set(judge.map((c) => (c.after ? c.after.amountMinor - c.askedMinor : null)));
    for (const edge of [1, 0, -100, -101, null]) expect(off).toContain(edge);
    expect(judge.map((c) => c.sinceSetMs)).toEqual(expect.arrayContaining([0, FULL - 1, FULL]));
  });
});

describe('the limit: a start under it', () => {
  byId(start)('%s', (_id, c) => {
    const share = c.shareLeftMinor;
    if (c.cap === null || share === null || share < c.wholeUnitMinor) {
      expect(c.ok).toBe(false);
      return;
    }
    const left = c.cap.amountMinor - c.cap.spentMinor;
    expect(c.ok).toBe(left <= share || left * 100 < share * 105);
  });

  it('has 10 rows or more, with the share just below one unit and at one', () => {
    expect(start.length).toBeGreaterThanOrEqual(10);
    const shares = start.filter((c) => c.wholeUnitMinor === 100).map((c) => c.shareLeftMinor);
    expect(shares).toEqual(expect.arrayContaining([null, 0, 99, 100]));
  });
});

describe('what can raise spending', () => {
  const all = raising();
  const EXTRAS: Readonly<Record<string, 'read' | 'change'>> = {
    readDsaDefaults: 'read',
    setDsaDefaults: 'change',
    readPageInstagram: 'read',
    createPageInstagram: 'change',
    createAdOnInstagram: 'change',
    readSpendByCountry: 'read',
    readPageFields: 'read',
    removeLeadField: 'change',
    readAccountCounter: 'read',
  };
  const RAISES = ['setStatus', 'setBudget', 'setEndDay', 'setAccountCap'];
  const effects = new Map<string, string>([
    ...Object.entries(wire.operations).map(([k, o]): [string, string] => [k, o.effect]),
    ...Object.entries(wire.manager ?? {}).map(([k, o]): [string, string] => [
      `manager.${k}`,
      o.effect,
    ]),
    ...Object.entries(EXTRAS),
  ]);

  it('is said of all 40 operations: the wire, the manager and the nine extras', () => {
    expect(effects.size).toBe(40);
    expect(Object.keys(all).sort()).toEqual([...effects.keys()].sort());
  });

  it.each([...effects])('%s', (name, effect) => {
    const change = RAISES.includes(name) ? 'raises' : 'setup';
    expect(all[name]).toBe(effect === 'read' ? 'read' : change);
  });
});

describe('the readers', () => {
  const [place] = countries().countries;
  const [name] = names;
  const file = { checked: '2026-12-23', how: 'x', countries: [place] };
  const caps = { ask, request, judge, start };
  const ending = (row: object | undefined, value: unknown) => ({
    ...row,
    // biome-ignore lint/suspicious/noThenProperty: the name in the files, as in errors.json.
    then: value,
  });
  const refused: [string, () => unknown, string][] = [
    [
      'a distance over 300',
      () => readCountries({ ...file, countries: [{ ...place, km: 301 }] }),
      'countries.json, AD: km',
    ],
    [
      'a country twice',
      () => readCountries({ ...file, countries: [place, place] }),
      'countries.json, AD: stands',
    ],
    ['a day that is none', () => readCountries({ ...file, checked: 'today' }), 'checked'],
    [
      'another state',
      () => readNamesCases([{ ...name, state: 'none' }]),
      'names.json, managed_same: state',
    ],
    [
      'one name alone',
      () => readNamesCases([ending(name, { set: { payor: 'x' } })]),
      'managed_same: then',
    ],
    ['another code', () => readNamesCases([ending(name, { refuse: 'x' })]), 'managed_same: then'],
    [
      'half a cent',
      () => readCapCases({ ...caps, ask: [{ ...ask[0], askedMinor: 0.5 }] }),
      'ask, usd_one_unit: askedMinor',
    ],
    [
      'a limit of 0',
      () =>
        readCapCases({ ...caps, start: [{ ...start[0], cap: { amountMinor: 0, spentMinor: 0 } }] }),
      'start, equal: cap.amountMinor',
    ],
    [
      'another end',
      () => readCapCases({ ...caps, judge: [ending(judge[0], 'ok')] }),
      'judge, later_right: then',
    ],
    [
      'a member too many',
      () => readCapCases({ ...caps, request: [{ ...request[0], note: 'x' }] }),
      'request, later: case',
    ],
    ['no rows', () => readCapCases({ ...caps, judge: [] }), 'judge'],
    ['another word', () => readRaising({ setBudget: 'maybe' }), 'setBudget'],
  ];
  it.each(refused)('throw and say where: %s', (_what, read, where) => {
    expect(read).toThrow(where);
  });
});
