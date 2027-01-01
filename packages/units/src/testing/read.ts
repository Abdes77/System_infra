// The reading functions of the stand-in. What a caller does not see is left out by `sidesFor` and
// `withoutHidden`, as the server's one reader does (design part 48, D16).
import type { UnitsApi } from '../api.ts';
import { holderAt, holderOf, lastOwnHolding } from '../holdings.ts';
import { normaliseIdentifier } from '../identifiers.ts';
import { marginOf, type NetAnswer, netOf, type SaleNetReader, type SaleScheme } from '../margin.ts';
import { UnitRefusal } from '../refusal.ts';
import { type SideTable, sidesFor, withoutHidden } from '../side-fields.ts';
import { forSaleOf } from '../states.ts';
import type { Money, UnitHolder, UnitMargin } from '../types.ts';
import type { Store, Unit } from './store.ts';

const MOST = 200;
const MOST_FOUND = 10;

export type Readers = Partial<Record<SaleScheme, SaleNetReader<unknown>>>;

/** `UnitRefusal`: `too_many`. */
function requireFew(ids: readonly string[]): void {
  if (ids.length > MOST) throw new UnitRefusal('too_many');
}

const sees = (s: Store, ctx: unknown, table: SideTable): boolean =>
  sidesFor(s.visible(ctx)).tables.includes(table);

/** The rows of one side table of the units asked, as this caller may see them. */
function rows<T extends object>(
  s: Store,
  ctx: unknown,
  table: SideTable,
  unitIds: string[],
  of: (u: Unit) => T[],
): T[] {
  requireFew(unitIds);
  if (!sees(s, ctx, table)) return [];
  const visible = s.visible(ctx);
  return [...new Set(unitIds)]
    .flatMap((id) => {
      const u = s.find(id);
      return u ? of(u) : [];
    })
    .map((row) => structuredClone(withoutHidden(table, row, visible)));
}

export function holdings(s: Store, ctx: unknown, unitIds: string[]) {
  return rows(s, ctx, 'unit_holdings', unitIds, (u) => u.holdings).sort((a, b) =>
    a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
  );
}

/** In the order they were written, whichever unit they are of. */
const asWritten = <T extends { id: string }>(s: Store, list: T[]): T[] =>
  list.sort((a, b) => (s.data.written.get(a.id) ?? 0) - (s.data.written.get(b.id) ?? 0));

export function costEntries(s: Store, ctx: unknown, unitIds: string[]) {
  return asWritten(
    s,
    rows(s, ctx, 'unit_costs', unitIds, (u) => u.costs),
  );
}

export function sales(s: Store, ctx: unknown, unitIds: string[]) {
  return asWritten(
    s,
    rows(s, ctx, 'unit_sale_periods', unitIds, (u) =>
      u.sales.map(({ closedSeq: _, ...period }) => period),
    ),
  );
}

function holderNow(s: Store, ctx: unknown, unitId: string, at: Date): UnitHolder {
  const u = s.find(unitId);
  if (!u || !sees(s, ctx, 'unit_holdings')) return { kind: 'unknown' };
  const holding = holderAt(u.holdings, s.dayOf(at, u.f.legal_entity ?? ''));
  return holderOf(holding && withoutHidden('unit_holdings', holding, s.visible(ctx)));
}

export function holders(s: Store, ctx: unknown, unitIds: string[], at: Date) {
  requireFew(unitIds);
  return new Map(unitIds.map((id) => [id, holderNow(s, ctx, id, at)]));
}

export const holder = holderNow;

export function findUnits(
  s: Store,
  ctx: unknown,
  identifier: string,
): Awaited<ReturnType<UnitsApi['findUnits']>> {
  if (!sees(s, ctx, 'unit_identifiers')) return [];
  let wanted: string;
  try {
    wanted = normaliseIdentifier(identifier);
  } catch (error) {
    if (error instanceof UnitRefusal) return [];
    throw error;
  }
  if (wanted === '') return [];
  const visible = s.visible(ctx);
  const found = [...s.data.units.values()].flatMap((u) => {
    const matches = u.identifiers.filter((i) => i.norm === wanted);
    const match = matches.find((i) => !i.released) ?? matches[0];
    if (!match) return [];
    return [
      {
        id: u.id,
        title: visible.has('title') ? ((u.f.title as string | null) ?? '') : '',
        classKey: visible.has('class') ? (u.f.class as string | null) : null,
        kind: match.kind,
        released: match.released,
      },
    ];
  });
  return found.sort((a, b) => Number(a.released) - Number(b.released)).slice(0, MOST_FOUND);
}

export function forSale(s: Store, unitId: string) {
  const u = s.find(unitId);
  return forSaleOf(
    u
      ? {
          state: u.f.state,
          holding: u.f.holding,
          onHold: u.f.on_hold === true,
          receivedOn: u.f.received_on,
        }
      : null,
  );
}

export function readings(s: Store, ctx: unknown, unitId: string, from: Date | undefined) {
  const u = s.find(unitId);
  if (from && Number.isNaN(from.getTime())) {
    throw new UnitRefusal('day_invalid');
  }
  if (!u || !sees(s, ctx, 'unit_readings')) return [];
  const since = from?.toISOString() ?? '';
  return u.readings
    .filter((r) => r.at >= since)
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, MOST)
    .map((r) => ({ measure: r.measure, amount: r.amount, at: new Date(r.at) }));
}

export async function margin(
  s: Store,
  readers: Readers,
  ctx: unknown,
  unitId: string,
): Promise<UnitMargin | null> {
  const u = s.find(unitId);
  const ours = u && lastOwnHolding(u.holdings);
  const visible = s.visible(ctx);
  if (!u || !ours || !visible.has('cost_total')) return null;
  const period = u.sales.findLast((p) => p.holdingId === ours.id && !p.undone) ?? null;
  const sold = period?.endReason === 'sold';
  const price = sold ? (period.salePrice ?? null) : (u.f.asked_price as Money | null);
  if (!price || !visible.has(sold ? 'sale_price' : 'asked_price')) return null;

  const currency = s.currencyOf(ours.legalEntityId);
  const onDate = (sold && period.soldOn) || s.today(ours.legalEntityId);
  const gross = price.currency === currency ? price : s.convert(price, currency, onDate);
  // Copied before the readers are waited for.
  const costs = structuredClone(u.costs);
  const net: NetAnswer = gross
    ? await netOf(readers, ctx, { unitId, gross: { ...gross }, onDate })
    : { net: price, scheme: null, taxOpen: false };
  return marginOf({
    holdingId: ours.id,
    periodId: period?.id ?? null,
    currency,
    net,
    costs,
  });
}
