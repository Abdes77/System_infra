// Existing stock from another system (design part 48, D26): unit, holding, sale period and cost in one change
// per row, with a key, so that the same rows twice make nothing twice.
import { isDay } from '../days.ts';
import { UnitRefusal } from '../refusal.ts';
import type { BringIn, UnitIssue } from '../types.ts';
import { setPurchase } from './money.ts';
import { newPeriod } from './sales.ts';
import { isOurs, openHolding, type Store } from './store.ts';
import { addIdentifiers, addReading, fillProfile, hold, holderAsked } from './units.ts';

type Answer = { row: number; unitId?: string; issues?: UnitIssue[] };

/** The days of a row: each one that exists and is not in the future, received not before acquired. */
function dayIssues(s: Store, row: BringIn): UnitIssue[] {
  const today = s.today(row.legalEntityId);
  const needed = row.state !== 'expected';
  const bad = (day: string | undefined) => day !== undefined && (!isDay(day) || day > today);
  const paths = (['acquiredOn', 'receivedOn', 'forSaleOn'] as const).filter((key) => bad(row[key]));
  const early = row.receivedOn !== undefined && row.receivedOn < row.acquiredOn;
  const wrong = new Set<string>(paths);
  if (early || (needed && row.receivedOn === undefined)) wrong.add('receivedOn');
  return [...wrong].map((path) => ({ path, code: 'day_invalid' }));
}

function add(s: Store, row: BringIn): string {
  const u = s.create(s.newId());
  fillProfile(u, row.profile, row.branchId);
  addIdentifiers(s, u, row.identifiers);
  hold(s, u, row.acquiredOn, holderAsked(row.holder, row.legalEntityId));
  s.setState(u, row.state);
  if (row.state !== 'expected') s.arrive(u, row.receivedOn as string);
  const open = openHolding(u);
  if (row.state === 'for_sale') {
    if (!open || !isOurs(open.kind)) throw new UnitRefusal('holding_unknown');
    newPeriod(s, u, open, row.forSaleOn ?? (row.receivedOn as string));
  }
  if (row.profile.usage) addReading(s, u, row.profile.usage.value, row.profile.usage.at);
  s.settle(u);
  if (row.purchaseCost && open) {
    setPurchase(s, {
      unitId: u.id,
      holdingId: open.id,
      amount: row.purchaseCost,
      legalEntityId: row.legalEntityId,
      date: row.acquiredOn,
      by: 'import',
      source: { typeId: 'import', id: u.id },
      key: '',
    });
  }
  if (row.state !== 'expected') {
    s.emit('unit.received', {
      unitId: u.id,
      classKey: u.f.class,
      orgUnitId: u.f.branch,
      how: 'import',
    });
  }
  return u.id;
}

export function bringIn(s: Store, commandId: string, units: BringIn[]): Answer[] {
  if (units.length > 200) throw new UnitRefusal('too_many');
  return units.map((row) => {
    const issues = dayIssues(s, row);
    const key = `${commandId}:${row.row}`;
    const before = s.replay<Answer>('bringInUnits', key, (first) => first);
    if (before) return before;
    if (issues.length > 0) return { row: row.row, issues };
    try {
      return s.keyed<Answer>(
        'bringInUnits',
        key,
        (first) => first,
        () => ({ row: row.row, unitId: add(s, row) }),
      );
    } catch (error) {
      if (!(error instanceof UnitRefusal)) throw error;
      return { row: row.row, issues: [{ path: '', code: error.code }] };
    }
  });
}
