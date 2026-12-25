// The comparison of one object at the end (design 5.4, corrected by the design review; contract C4,
// `compareObject`), written by hand from the design and the contract, never from an implementation.
//
// A row counts once, in the first group it fits: linked and here, linked and not here for this
// person, held, skipped under its reason. What no group explains is `read` less all of them.
// Money: `source` adds up every row, `linked` and `here` the rows linked and here (the source's
// value, the value here), `open` counts those of them that have the field open.
import type {
  CompareRow,
  MoneyPair,
  MoneySum,
  ObjectComparison,
} from '../../../../src/intake/decide/types.ts';

/** What a case hands to the function: what is not said is 0, unknown or none. */
export interface Compared {
  read: number;
  rows: readonly CompareRow[];
  moneyFieldIds?: readonly string[];
  vendorCount?: number | null;
  goneThere?: number;
  onlyHere?: number;
  openFields?: number;
}

export interface CompareCase extends Compared {
  name: string;
  /** The keys of `skipped` in the order they must come in. */
  answer: ObjectComparison;
}

/** A case the caller got wrong: a `RangeError`, and no answer. */
export interface RefusedCase extends Compared {
  name: string;
}

const row = (link: CompareRow['link'], rest: Partial<Omit<CompareRow, 'link'>> = {}) => ({
  link,
  held: false,
  skipped: null,
  money: [],
  ...rest,
});
const linked = row('here');
const away = row('away');
const held = row('none', { held: true });
const skipped = (reason: string) => row('none', { skipped: reason });
const loose = row('none');

/** The whole answer: `read` and `agrees` are always said, the rest is 0 or none unless said. */
const answer = (
  said: Pick<ObjectComparison, 'read' | 'agrees'> & Partial<ObjectComparison>,
): ObjectComparison => ({
  linked: 0,
  notHere: 0,
  held: 0,
  skipped: {},
  unexplained: 0,
  vendorCount: null,
  goneThere: 0,
  onlyHere: 0,
  openFields: 0,
  money: [],
  ...said,
});

export const GROUP_CASES: readonly CompareCase[] = [
  {
    name: 'nothing read and no rows: every count is 0, and it agrees',
    read: 0,
    rows: [],
    answer: answer({ read: 0, agrees: true }),
  },
  {
    name: 'a linked row that is here is linked',
    read: 1,
    rows: [linked],
    answer: answer({ read: 1, linked: 1, agrees: true }),
  },
  {
    name: 'a linked row that is not here for this person is notHere',
    read: 1,
    rows: [away],
    answer: answer({ read: 1, notHere: 1, agrees: true }),
  },
  {
    name: 'a row with an open hold is held',
    read: 1,
    rows: [held],
    answer: answer({ read: 1, held: 1, agrees: true }),
  },
  {
    name: 'a skipped row counts under its reason',
    read: 1,
    rows: [skipped('record_gone')],
    answer: answer({ read: 1, skipped: { record_gone: 1 }, agrees: true }),
  },
  {
    name: 'every group at once: nothing is unexplained',
    read: 9,
    rows: [linked, linked, away, held, held, held, skipped('b'), skipped('a'), skipped('b')],
    answer: answer({
      read: 9,
      linked: 2,
      notHere: 1,
      held: 3,
      skipped: { a: 1, b: 2 },
      agrees: true,
    }),
  },

  // ---------- a row that fits several groups ----------
  {
    name: 'linked and held: counted once, as linked',
    read: 1,
    rows: [row('here', { held: true })],
    answer: answer({ read: 1, linked: 1, agrees: true }),
  },
  {
    name: 'linked and skipped: counted once, as linked',
    read: 1,
    rows: [row('here', { skipped: 'record_gone' })],
    answer: answer({ read: 1, linked: 1, agrees: true }),
  },
  {
    name: 'linked, held and skipped: counted once, as linked',
    read: 1,
    rows: [row('here', { held: true, skipped: 'record_gone' })],
    answer: answer({ read: 1, linked: 1, agrees: true }),
  },
  {
    name: 'not here and held: counted once, as notHere',
    read: 1,
    rows: [row('away', { held: true })],
    answer: answer({ read: 1, notHere: 1, agrees: true }),
  },
  {
    name: 'not here and skipped: counted once, as notHere',
    read: 1,
    rows: [row('away', { skipped: 'record_gone' })],
    answer: answer({ read: 1, notHere: 1, agrees: true }),
  },
  {
    name: 'not here, held and skipped: counted once, as notHere',
    read: 1,
    rows: [row('away', { held: true, skipped: 'record_gone' })],
    answer: answer({ read: 1, notHere: 1, agrees: true }),
  },
  {
    name: 'held and skipped: counted once, as held',
    read: 1,
    rows: [row('none', { held: true, skipped: 'record_gone' })],
    answer: answer({ read: 1, held: 1, agrees: true }),
  },

  // ---------- skip reasons ----------
  {
    name: 'each skip reason is counted, and the reasons come sorted',
    read: 4,
    rows: [
      skipped('record_gone'),
      skipped('invalid_value'),
      skipped('duplicate_row'),
      skipped('invalid_value'),
    ],
    answer: answer({
      read: 4,
      skipped: { duplicate_row: 1, invalid_value: 2, record_gone: 1 },
      agrees: true,
    }),
  },

  // ---------- unexplained ----------
  {
    name: 'a row in no group: unexplained is 1, and it does not agree',
    read: 2,
    rows: [linked, loose],
    answer: answer({ read: 2, linked: 1, unexplained: 1, agrees: false }),
  },
  {
    name: 'the reader counted a row more than it handed over: unexplained is 1',
    read: 2,
    rows: [linked],
    answer: answer({ read: 2, linked: 1, unexplained: 1, agrees: false }),
  },
  {
    name: 'the reader counted a row less than it handed over: unexplained is -1',
    read: 1,
    rows: [linked, held],
    answer: answer({ read: 1, linked: 1, held: 1, unexplained: -1, agrees: false }),
  },
  {
    name: 'unexplained is not cut: 5,000 read and one handed over',
    read: 5_000,
    rows: [linked],
    answer: answer({ read: 5_000, linked: 1, unexplained: 4_999, agrees: false }),
  },

  // ---------- shown as given ----------
  {
    name: 'the four counts from outside are shown as given and change nothing',
    read: 1,
    rows: [linked],
    vendorCount: 7,
    goneThere: 3,
    onlyHere: 4,
    openFields: 5,
    answer: answer({
      read: 1,
      linked: 1,
      vendorCount: 7,
      goneThere: 3,
      onlyHere: 4,
      openFields: 5,
      agrees: true,
    }),
  },
  {
    name: 'a vendor count of 0 is 0 and not unknown, and does not explain a row',
    read: 1,
    rows: [loose],
    vendorCount: 0,
    goneThere: 1,
    onlyHere: 1,
    answer: answer({
      read: 1,
      unexplained: 1,
      vendorCount: 0,
      goneThere: 1,
      onlyHere: 1,
      agrees: false,
    }),
  },
];

// ---------- money ----------

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const usd = (amount: number) => ({ amount, currency: 'USD' });
const gbp = (amount: number) => ({ amount, currency: 'GBP' });
const chf = (amount: number) => ({ amount, currency: 'CHF' });
const pair = (source: MoneyPair['source'], here: MoneyPair['here'], open = false): MoneyPair => ({
  source,
  here,
  open,
});
/** A row linked and here with one pair per money field. */
const money = (...pairs: MoneyPair[]) => row('here', { money: pairs });
const sum = (currency: string, source: number, inLinked: number, here: number): MoneySum => ({
  currency,
  source,
  linked: inLinked,
  here,
});
const field = (fieldId: string, open: number, ...sums: MoneySum[]) => ({ fieldId, open, sums });

/** A case of one money field, `total`, where every row is in a group. */
function total(
  name: string,
  rows: readonly CompareRow[],
  groups: Partial<Pick<ObjectComparison, 'linked' | 'notHere' | 'held' | 'skipped'>>,
  open: number,
  sums: MoneySum[],
  agrees: boolean,
): CompareCase {
  return {
    name,
    read: rows.length,
    rows,
    moneyFieldIds: ['total'],
    answer: answer({
      read: rows.length,
      ...groups,
      money: [field('total', open, ...sums)],
      agrees,
    }),
  };
}

const MAX = Number.MAX_SAFE_INTEGER;
const TEN = Array.from({ length: 10 }, (_, i) => `field-${10 - i}`);
const ELEVEN = [...TEN, 'field-0'];
const pairs = (count: number) => Array.from({ length: count }, (_, i) => pair(eur(i), eur(i)));

export const SUM_CASES: readonly CompareCase[] = [
  {
    name: 'no money fields: no sums, and it agrees',
    read: 2,
    rows: [linked, linked],
    moneyFieldIds: [],
    answer: answer({ read: 2, linked: 2, money: [], agrees: true }),
  },
  total(
    'one currency, equal sums: agrees',
    [money(pair(eur(100), eur(100))), money(pair(eur(250), eur(250)))],
    { linked: 2 },
    0,
    [sum('EUR', 350, 350, 350)],
    true,
  ),
  total(
    'two currencies are added each on its own and come sorted',
    [
      money(pair(usd(5), usd(5))),
      money(pair(eur(100), eur(100))),
      money(pair(usd(7), usd(7))),
      money(pair(chf(1), chf(1))),
    ],
    { linked: 4 },
    0,
    [sum('CHF', 1, 1, 1), sum('EUR', 100, 100, 100), sum('USD', 12, 12, 12)],
    true,
  ),
  total(
    'a difference with no open field: does not agree',
    [money(pair(eur(100), eur(90)))],
    { linked: 1 },
    0,
    [sum('EUR', 100, 100, 90)],
    false,
  ),
  total(
    'the same difference with the field open on a linked row: agrees',
    [money(pair(eur(100), eur(90), true))],
    { linked: 1 },
    1,
    [sum('EUR', 100, 100, 90)],
    true,
  ),
  total(
    'open counts the linked rows with the field open, whichever row differs',
    [
      money(pair(eur(100), eur(90))),
      money(pair(eur(5), eur(5), true)),
      money(pair(null, null, true)),
    ],
    { linked: 3 },
    2,
    [sum('EUR', 105, 105, 95)],
    true,
  ),
  total(
    'the same number in another currency is a difference',
    [money(pair(eur(100), usd(100)))],
    { linked: 1 },
    0,
    [sum('EUR', 100, 100, 0), sum('USD', 0, 0, 100)],
    false,
  ),
  total(
    'one currency equal and another not: does not agree',
    [money(pair(eur(100), eur(100))), money(pair(usd(2), usd(3)))],
    { linked: 2 },
    0,
    [sum('EUR', 100, 100, 100), sum('USD', 2, 2, 3)],
    false,
  ),
  total(
    'an amount there and none here is a difference',
    [money(pair(eur(100), null))],
    { linked: 1 },
    0,
    [sum('EUR', 100, 100, 0)],
    false,
  ),
  total(
    'none there and an amount here is a difference',
    [money(pair(null, eur(100)))],
    { linked: 1 },
    0,
    [sum('EUR', 0, 0, 100)],
    false,
  ),
  total(
    'differences that cancel: the sums are compared, not the rows',
    [money(pair(eur(100), eur(90))), money(pair(eur(100), eur(110)))],
    { linked: 2 },
    0,
    [sum('EUR', 200, 200, 200)],
    true,
  ),
  total(
    'amounts below 0 are added with their sign',
    [money(pair(eur(100), eur(100))), money(pair(eur(-30), eur(-30)))],
    { linked: 2 },
    0,
    [sum('EUR', 70, 70, 70)],
    true,
  ),
  total(
    'an amount of 0 is an amount: its currency is shown',
    [money(pair(chf(0), chf(0)))],
    { linked: 1 },
    0,
    [sum('CHF', 0, 0, 0)],
    true,
  ),
  total(
    'a field without any amount has no currency, and agrees',
    [money(pair(null, null))],
    { linked: 1 },
    0,
    [],
    true,
  ),
  total(
    'a skipped row with an amount is in the sum of the source alone, and it agrees',
    [
      money(pair(eur(100), eur(100))),
      row('none', { skipped: 'record_gone', money: [pair(eur(40), null)] }),
    ],
    { linked: 1, skipped: { record_gone: 1 } },
    0,
    [sum('EUR', 140, 100, 100)],
    true,
  ),
  total(
    'rows not here and held: the source sum only, neither their value here nor their open field',
    [
      money(pair(eur(100), eur(100))),
      row('away', { money: [pair(eur(20), eur(30), true)] }),
      row('none', { held: true, money: [pair(eur(5), eur(7), true)] }),
    ],
    { linked: 1, notHere: 1, held: 1 },
    0,
    [sum('EUR', 125, 100, 100)],
    true,
  ),
  total(
    'an open field on a row that is not linked and here excuses nothing',
    [
      money(pair(eur(100), eur(90))),
      row('away', { money: [pair(eur(1), eur(1), true)] }),
      row('none', { held: true, money: [pair(eur(1), null, true)] }),
    ],
    { linked: 1, notHere: 1, held: 1 },
    0,
    [sum('EUR', 102, 100, 90)],
    false,
  ),
  total(
    'a currency that only the value here of an unlinked row has is left out',
    [
      money(pair(eur(100), eur(100))),
      row('none', { held: true, money: [pair(null, gbp(5))] }),
      row('away', { money: [pair(null, usd(5))] }),
    ],
    { linked: 1, notHere: 1, held: 1 },
    0,
    [sum('EUR', 100, 100, 100)],
    true,
  ),
  total(
    'a currency of the source of an unlinked row alone is shown, and agrees',
    [money(pair(eur(100), eur(100))), row('none', { held: true, money: [pair(gbp(5), null)] })],
    { linked: 1, held: 1 },
    0,
    [sum('EUR', 100, 100, 100), sum('GBP', 5, 0, 0)],
    true,
  ),
  total(
    'a linked row that is held as well counts in the sums of the linked',
    [row('here', { held: true, money: [pair(eur(10), eur(8))] })],
    { linked: 1 },
    0,
    [sum('EUR', 10, 10, 8)],
    false,
  ),
  {
    name: 'a row in no group with an amount: unexplained, and in the sum of the source alone',
    read: 2,
    rows: [money(pair(eur(100), eur(100))), row('none', { money: [pair(eur(40), eur(40), true)] })],
    moneyFieldIds: ['total'],
    answer: answer({
      read: 2,
      linked: 1,
      unexplained: 1,
      money: [field('total', 0, sum('EUR', 140, 100, 100))],
      agrees: false,
    }),
  },
  {
    name: 'equal sums do not make up for an unexplained row',
    read: 2,
    rows: [money(pair(eur(100), eur(100)))],
    moneyFieldIds: ['total'],
    answer: answer({
      read: 2,
      linked: 1,
      unexplained: 1,
      money: [field('total', 0, sum('EUR', 100, 100, 100))],
      agrees: false,
    }),
  },
  {
    name: 'two fields in the order of the ids: the second differs, so it does not agree',
    read: 1,
    rows: [money(pair(eur(10), eur(10)), pair(eur(3), eur(4)))],
    moneyFieldIds: ['total', 'deposit'],
    answer: answer({
      read: 1,
      linked: 1,
      money: [field('total', 0, sum('EUR', 10, 10, 10)), field('deposit', 0, sum('EUR', 3, 3, 4))],
      agrees: false,
    }),
  },
  {
    name: 'an open field excuses its own difference and not that of another field',
    read: 1,
    rows: [money(pair(eur(10), eur(11), true), pair(eur(3), eur(4)))],
    moneyFieldIds: ['total', 'deposit'],
    answer: answer({
      read: 1,
      linked: 1,
      money: [field('total', 1, sum('EUR', 10, 10, 11)), field('deposit', 0, sum('EUR', 3, 3, 4))],
      agrees: false,
    }),
  },
  {
    name: 'two fields that differ and are both open, on different rows: agrees',
    read: 2,
    rows: [
      money(pair(eur(10), eur(11), true), pair(eur(3), eur(3))),
      money(pair(eur(1), eur(1)), pair(eur(5), eur(9), true)),
    ],
    moneyFieldIds: ['total', 'deposit'],
    answer: answer({
      read: 2,
      linked: 2,
      money: [field('total', 1, sum('EUR', 11, 11, 12)), field('deposit', 1, sum('EUR', 8, 8, 12))],
      agrees: true,
    }),
  },
  {
    name: 'open fields counted from outside do not excuse a money difference',
    read: 1,
    rows: [money(pair(eur(10), eur(11)))],
    moneyFieldIds: ['total'],
    openFields: 3,
    answer: answer({
      read: 1,
      linked: 1,
      openFields: 3,
      money: [field('total', 0, sum('EUR', 10, 10, 11))],
      agrees: false,
    }),
  },
  {
    name: '10 money fields, each with its own sums, in the order of the ids',
    read: 1,
    rows: [money(...pairs(10))],
    moneyFieldIds: TEN,
    answer: answer({
      read: 1,
      linked: 1,
      money: TEN.map((id, i) => field(id, 0, sum('EUR', i, i, i))),
      agrees: true,
    }),
  },

  // ---------- sums past 2^53 ----------
  // MAX is 2^53 - 1. As numbers, MAX + 2 and MAX + 1 are both 2^53.
  total(
    'sums past 2^53 that differ by 1 do not agree, though the shown numbers are equal',
    [money(pair(eur(MAX), eur(MAX))), money(pair(eur(2), eur(1)))],
    { linked: 2 },
    0,
    [sum('EUR', 2 ** 53, 2 ** 53, 2 ** 53)],
    false,
  ),
  total(
    'sums past 2^53 that differ by 1 agree when the field is open',
    [money(pair(eur(MAX), eur(MAX), true)), money(pair(eur(2), eur(1)))],
    { linked: 2 },
    1,
    [sum('EUR', 2 ** 53, 2 ** 53, 2 ** 53)],
    true,
  ),
  // Both sides are MAX + 3, added in another order: one by one as numbers they would not be.
  total(
    'equal sums past 2^53 agree, whatever the order of the amounts on each side',
    [
      money(pair(eur(MAX), eur(1))),
      money(pair(eur(1), eur(1))),
      money(pair(eur(1), eur(1))),
      money(pair(eur(1), eur(MAX))),
    ],
    { linked: 4 },
    0,
    [sum('EUR', 2 ** 53 + 2, 2 ** 53 + 2, 2 ** 53 + 2)],
    true,
  ),
];

export const REFUSED_CASES: readonly RefusedCase[] = [
  {
    name: '11 money fields are one too many',
    read: 1,
    rows: [money(...pairs(11))],
    moneyFieldIds: ELEVEN,
  },
  {
    name: '11 money fields are one too many without any row too',
    read: 0,
    rows: [],
    moneyFieldIds: ELEVEN,
  },
  {
    name: 'a row with fewer pairs than there are money fields, though it is not linked',
    read: 2,
    rows: [
      money(pair(eur(1), eur(1)), pair(eur(1), eur(1))),
      row('none', { held: true, money: [pair(eur(1), null)] }),
    ],
    moneyFieldIds: ['total', 'deposit'],
  },
  {
    name: 'a row with more pairs than there are money fields',
    read: 1,
    rows: [money(pair(eur(1), eur(1)), pair(eur(1), eur(1)))],
    moneyFieldIds: ['total'],
  },
];
