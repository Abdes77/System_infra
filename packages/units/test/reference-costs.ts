// A second calculation of the totals, the outlook and the margin, written from the rules of the step
// TIP9S06 before src/costs.ts and src/margin.ts. Plain `BigInt`, one filter and one sum of its own for each
// rule, and no code of src. It judges no refusals.
import type { UnitCostEntry } from '../src/types.ts';

type Entries = readonly UnitCostEntry[];
type Price = { net: { amount: number; currency: string }; scheme: string | null; taxOpen: boolean };

const KINDS = [
  'purchase',
  'work',
  'part',
  'outside',
  'goods',
  'transport',
  'fee',
  'cover',
  'storage',
  'commission',
  'other',
] as const;

const sum = (list: Entries): bigint =>
  list.reduce((s, e) => (e.base === null ? s : s + BigInt(e.base.amount)), 0n);
const standing = (list: Entries) => list.filter((e) => e.reverses === null && e.reversed === false);
const realOf = (list: Entries) => list.filter((e) => e.expected === false);
const expectedOf = (list: Entries) => list.filter((e) => e.expected === true);
const ofKind = (list: Entries, kind: string) => list.filter((e) => e.kind === kind);
const ofHolding = (list: Entries, holdingId: string) =>
  list.filter((e) => e.holdingId === holdingId);
const anyExpected = (list: Entries) => expectedOf(standing(list)).length > 0;
const unrated = (list: Entries) => standing(list).filter((e) => e.base === null).length > 0;

export function refTotals(all: Entries, currency: string, holdingId: string) {
  const list = ofHolding(all, holdingId);
  const money = (amount: bigint) => ({ amount: Number(amount), currency });
  const byKind: Record<string, unknown> = {};
  for (const kind of KINDS) {
    const some = ofKind(list, kind);
    if (standing(some).length === 0) continue;
    byKind[kind] = {
      total: money(sum(realOf(some))),
      expected: anyExpected(some) ? money(sum(expectedOf(some))) : null,
    };
  }
  return {
    total: money(sum(realOf(list))),
    expected: anyExpected(list) ? money(sum(expectedOf(list))) : null,
    over: anyExpected(list) ? money(sum(realOf(list)) - sum(expectedOf(list))) : null,
    incomplete: unrated(list),
    byKind,
  };
}

function outlook(list: Entries): bigint | null {
  if (!anyExpected(list)) return null;
  let total = 0n;
  for (const kind of KINDS) {
    const some = ofKind(list, kind);
    const real = sum(realOf(some));
    const expected = sum(expectedOf(some));
    total += anyExpected(some) && expected > real ? expected : real;
  }
  return total;
}

export function refExpectedCosts(all: Entries, currency: string, holdingId: string) {
  const found = outlook(ofHolding(all, holdingId));
  return found === null ? null : { amount: Number(found), currency };
}

export function refMargin(i: {
  holdingId: string;
  periodId: string | null;
  currency: string;
  net: Price;
  costs: Entries;
}) {
  const list = ofHolding(i.costs, i.holdingId);
  const money = (amount: bigint) => ({ amount: Number(amount), currency: i.currency });
  const priced = i.net.net.currency === i.currency;
  const whole = priced && !unrated(list);
  const net = BigInt(i.net.net.amount);
  const costs = sum(realOf(list));
  const later = outlook(list);
  return {
    holdingId: i.holdingId,
    periodId: i.periodId,
    state: !whole ? 'incomplete' : i.net.taxOpen ? 'tax_open' : 'complete',
    scheme: i.net.scheme,
    net: priced ? money(net) : null,
    costs: money(costs),
    margin: whole ? money(net - costs) : null,
    expected:
      later === null ? null : { costs: money(later), margin: whole ? money(net - later) : null },
  };
}
