// The writing functions of the stand-in that concern a unit itself: coming in, ordered, changing hands, its
// state, branch, readings and holds. Every rule is asked of the rule files.
import type { UnitMoved, UnitsApi } from '../api.ts';
import { stands } from '../costs.ts';
import { isDay } from '../days.ts';
import {
  applyHolding,
  arrivalOf,
  callOffOrder,
  comingIn,
  type Holder,
  lastOwnHolding,
  orderRefusal,
  stateAfterArrival,
  stateAfterHolder,
  type UnitPlace,
  undoSale,
} from '../holdings.ts';
import { normaliseIdentifier } from '../identifiers.ts';
import { judgeReading } from '../readings.ts';
import { UnitRefusal } from '../refusal.ts';
import { backState, canMove, saleOnMove } from '../states.ts';
import type { UnitHolderAsked, UnitProfile, UnitState } from '../types.ts';
import { emptySale, endPeriod, followHolding, newPeriod, undoPeriod, writeSale } from './sales.ts';
import {
  type Identifier,
  isOurs,
  lastSaleOf,
  openHolding,
  openPeriod,
  type Period,
  type Store,
  saleNow,
  type Unit,
} from './store.ts';

/** `UnitRefusal`: `day_invalid`. */
export function requireDay(day: string): string {
  if (!isDay(day)) throw new UnitRefusal('day_invalid');
  return day;
}

export function holderAsked(asked: UnitHolderAsked, legalEntityId: string): Holder {
  return asked === 'own'
    ? { kind: 'own', party: null, legalEntityId }
    : { kind: asked.kind, party: asked.party, legalEntityId };
}

/** Where a unit is, as the rules of the holdings ask. */
function placeOf(u: Unit): UnitPlace {
  const open = openHolding(u);
  return {
    state: u.f.state,
    holding: u.f.holding,
    party: open?.party ?? null,
    legalEntityId: open?.legalEntityId ?? null,
    receivedOn: u.f.received_on,
  };
}

/** Closes the open holding on `day` and opens the one of `to`. `UnitRefusal`: what `applyHolding` says. */
export function hold(s: Store, u: Unit, day: string, to: Holder | null): void {
  const outcome = applyHolding(u.holdings, {
    onDate: day,
    to: to && { ...to, id: s.newId(), unitId: u.id, receivedOn: u.f.received_on },
  });
  if (!outcome.ok) throw new UnitRefusal(outcome.reason);
  u.holdings = outcome.periods;
}

/**
 * Ends what is open: an order that never came is called off, anything else is closed. `state` is the one the
 * unit had before the call.
 */
function endHolding(s: Store, u: Unit, day: string, state: UnitState): void {
  const open = openHolding(u);
  if (open && u.f.received_on === null && state !== 'sold' && state !== 'delivered') {
    const off = callOffOrder(u.holdings, {
      onDate: day,
      hasCosts: u.costs.some((c) => c.holdingId === open.id && stands(c)),
      newId: s.newId(),
    });
    if (off.ok) {
      u.holdings = off.periods;
      return;
    }
    if (off.reason !== 'not_on_its_way') throw new UnitRefusal(off.reason);
  }
  hold(s, u, day, null);
}

// Identifiers and profile

export type GivenIdentifier = { kind: string; value: string; main?: boolean };

/** `UnitRefusal`: `identifier_too_long`, `identifier_taken` with the unit that has it. */
export function addIdentifiers(s: Store, u: Unit, given: readonly GivenIdentifier[]): void {
  const named = given.map((g) => ({ ...g, norm: normaliseIdentifier(g.value) }));
  // A unit has the identifiers of one kind that came in one call; the earlier ones are free for another.
  const earlier = u.identifiers.filter(
    (i) => !i.released && !named.some((n) => n.kind === i.kind && n.norm === i.norm),
  );
  for (const { kind, value, main, norm } of named) {
    if (norm === '') continue;
    const same = (i: Identifier) => !i.released && i.kind === kind && i.norm === norm;
    const other = [...s.data.units.values()].find((o) => o !== u && o.identifiers.some(same));
    if (other) throw new UnitRefusal('identifier_taken', other.id);
    let mainLeft = u.f.identifier === null;
    if (!u.identifiers.some(same)) {
      for (const i of earlier) {
        if (i.kind !== kind || i.released) continue;
        i.released = true;
        if (i.value === u.f.identifier) mainLeft = true;
      }
      u.identifiers.push({ kind, value, norm, released: false });
    }
    if (main || mainLeft) u.f.identifier = value;
  }
}

export function fillProfile(u: Unit, p: UnitProfile, branchId: string | null): void {
  const made = [p.maker, p.model, p.variant, p.modelYear].filter(Boolean).join(' ');
  Object.assign(u.f, structuredClone(p.fields ?? {}), {
    class: p.classKey,
    title: p.title || made || null,
    maker: p.maker ?? null,
    model: p.model ?? null,
    variant: p.variant ?? null,
    colour: p.colour ?? null,
    model_year: p.modelYear ?? null,
    first_use_on: p.firstUseOn ? requireDay(p.firstUseOn) : null,
    branch: branchId,
  });
}

/** `UnitRefusal`: `no_measure`, `reading_invalid`. */
export function addReading(s: Store, u: Unit, value: string, at: string) {
  const measure = s.classOf(u.f.class)?.measure ?? null;
  if (measure === null) throw new UnitRefusal('no_measure');
  const last =
    u.f.usage_amount === null
      ? null
      : { value: u.f.usage_amount as string, at: u.f.usage_at as string };
  const judged = judgeReading(last, { value, at });
  u.readings.push({ measure, amount: judged.value, at });
  u.f.usage_amount = judged.last.value;
  u.f.usage_at = judged.last.at;
  u.f.usage_measure = measure;
  s.emit('unit.reading.added', { unitId: u.id, lower: judged.lowerThanLast });
  return { accepted: true as const, lowerThanLast: judged.lowerThanLast };
}

function received(s: Store, u: Unit, how: string): void {
  s.emit('unit.received', {
    unitId: u.id,
    classKey: u.f.class,
    orgUnitId: u.f.branch,
    how,
  });
}

// Coming in, ordered, changing hands

export type ReceiveInput = Parameters<UnitsApi['receiveUnit']>[1];
type Received = Awaited<ReturnType<UnitsApi['receiveUnit']>>;

export function receive(s: Store, i: ReceiveInput): Received {
  const day = requireDay(i.onDate ?? s.today(i.legalEntityId));
  const asked = holderAsked(i.holder, i.legalEntityId);
  const known = s.find(i.unitId);
  let undone: Extract<ReturnType<typeof undoSale>, { ok: true }> | undefined;
  let undoes: Holder | undefined;
  if (i.undoesSale !== undefined) {
    const answer = undoSale(known?.holdings ?? [], known?.sales ?? [], i.undoesSale);
    if (!answer.ok) throw new UnitRefusal(answer.reason);
    const sold = answer.holdings.find((h) => h.id === answer.holdingId);
    if (!sold) throw new UnitRefusal('holding_unknown');
    undone = answer;
    undoes = { kind: sold.kind, party: sold.party ?? null, legalEntityId: sold.legalEntityId };
  }
  const how = arrivalOf(known ? placeOf(known) : null, { ...asked, undoes });
  if (how === 'already_ours' || how === 'other_holder' || how === 'is_here') {
    throw new UnitRefusal(how);
  }

  const u = known ?? s.create(i.unitId);
  if (!known) fillProfile(u, i.profile, i.branchId);
  const wasHere = u.f.received_on !== null;
  if (undone) {
    u.holdings = undone.holdings;
    u.sales = undone.sales as Period[];
    emptySale(u);
    s.emit('unit.sale.changed', { unitId: u.id, periodId: i.undoesSale });
  }
  addIdentifiers(s, u, i.identifiers);
  const state = stateAfterArrival(known ? u.f.state : null, how, asked.kind);
  hold(s, u, day, asked);
  s.arrive(u, day);
  s.setState(u, state);
  const period = openPeriod(u);
  if (period && undone) endPeriod(s, u, period, 'withdrawn', day);
  else if (period) {
    followHolding(s, u, day);
    const still = openPeriod(u);
    if (still && how === 'return' && state === 'received') {
      endPeriod(s, u, still, 'withdrawn', day);
    }
  }
  if (i.profile.usage) addReading(s, u, i.profile.usage.value, i.profile.usage.at);
  s.settle(u);
  if (!(undone && wasHere)) received(s, u, how);
  const open = openHolding(u);
  if (!open) throw new UnitRefusal('holding_unknown');
  return { unitId: u.id, holdingId: open.id, how, repeated: false };
}

export function order(s: Store, i: Parameters<UnitsApi['orderUnit']>[1]) {
  const day = requireDay(i.onDate ?? s.today(i.legalEntityId));
  if (i.expectedOn !== undefined) requireDay(i.expectedOn);
  const known = s.find(i.unitId);
  const refusal = orderRefusal(known ? placeOf(known) : null);
  if (refusal) throw new UnitRefusal(refusal);

  const u = known ?? s.create(i.unitId);
  if (!known) fillProfile(u, i.profile, i.branchId);
  addIdentifiers(s, u, i.identifiers);
  u.f.received_on = null;
  const period = openPeriod(u);
  if (period) endPeriod(s, u, period, 'withdrawn', day);
  // Ours and still open: delivered before its holder changed. That time ends, also for the same holder.
  if (isOurs(openHolding(u)?.kind)) hold(s, u, day, null);
  hold(s, u, day, holderAsked(i.holder, i.legalEntityId));
  s.setState(u, 'expected');
  u.f.expected_on = i.expectedOn ?? null;
  if (i.profile.usage) addReading(s, u, i.profile.usage.value, i.profile.usage.at);
  s.settle(u);
  const open = openHolding(u);
  if (!open) throw new UnitRefusal('holding_unknown');
  return { unitId: u.id, holdingId: open.id, repeated: false };
}

export function changeHolder(s: Store, i: Parameters<UnitsApi['changeUnitHolder']>[1]) {
  const u = s.unit(i.unitId);
  const day = requireDay(i.onDate);
  const entity = i.legalEntityId ?? u.f.legal_entity ?? '';
  const to = i.to === null ? null : holderAsked(i.to, entity);
  // The day is judged first, also when nothing changes.
  const judged = applyHolding(u.holdings, {
    onDate: day,
    to: to && { ...to, id: '', unitId: u.id, receivedOn: null },
  });
  if (!judged.ok) throw new UnitRefusal(judged.reason);
  if (judged.opened === null && judged.closed === null) {
    return { holdingId: openHolding(u)?.id ?? null, repeated: true };
  }
  const state = stateAfterHolder(u.f.state, to?.kind ?? null, u.f.received_on !== null);
  if (to) hold(s, u, day, to);
  else {
    endHolding(s, u, day, u.f.state);
    u.f.received_on = null;
  }
  followHolding(s, u, day);
  s.setState(u, state);
  s.settle(u);
  return { holdingId: openHolding(u)?.id ?? null, repeated: false };
}

// State, branch, holds

/** The keys of the fields the class requires and the unit has not filled. */
function missingFields(s: Store, u: Unit): string[] {
  return (s.classOf(u.f.class)?.required ?? []).filter((key) => {
    const value = u.f[key];
    return value === undefined || value === null || value === '';
  });
}

/** What a move to another state does to the sale period. */
function moveSale(s: Store, u: Unit, to: UnitState, day: string): void {
  const effect = saleOnMove(to, saleNow(u));
  const period = openPeriod(u);
  const open = openHolding(u);
  if (effect === 'open' && open) newPeriod(s, u, open, day);
  else if (effect === 'withdraw' && period) endPeriod(s, u, period, 'withdrawn', day);
  else if (effect === 'sell') {
    const sold = period ?? (open && newPeriod(s, u, open, day));
    if (sold) writeSale(s, u, sold, { day });
  }
}

export function move(s: Store, i: Parameters<UnitsApi['moveUnitState']>[1]): UnitMoved {
  const u = s.unit(i.unitId);
  const from = u.f.state;
  const arrived = u.f.received_on !== null;
  const onHold = u.f.on_hold === true;
  const open = openHolding(u);
  // The sale that `back` from `sold` undoes; after it, the holder must still be the one that sold.
  const sale = lastSaleOf(u, lastOwnHolding(u.holdings)?.id);
  const answer = canMove(from, i.to, {
    by: 'module',
    holding: u.f.holding,
    arrived,
    onHold,
    onlyFrom: i.onlyFrom,
    missing: missingFields(s, u),
    backTo: i.to === 'back' ? backState(u.history, { arrived, onHold }) : null,
    holderChanged: from === 'sold' && sale?.holdingId !== open?.id,
  });
  if (!answer.ok) {
    if (answer.reason === 'fields_missing') {
      return { moved: false, reason: 'fields_missing', from, missing: missingFields(s, u) };
    }
    // A module is never told that a sale has an owner (D20a).
    return {
      moved: false,
      reason: answer.reason as Exclude<typeof answer.reason, 'sale_has_owner'>,
      from,
    };
  }

  const to = answer.to;
  const day = s.today(u.f.legal_entity);
  if (i.to === 'back' && from === 'sold') {
    if (sale) undoPeriod(s, u, sale);
  } else if (to !== 'sold' && from !== 'sold' && from !== 'delivered') {
    // Sold without the move that says so, and now something else happens: the sale did not happen.
    if (saleNow(u) === 'sold_waiting') {
      const waiting = lastSaleOf(u, open?.id);
      if (waiting) undoPeriod(s, u, waiting);
    }
  }
  moveSale(s, u, to, day);
  s.setState(u, to);
  if (to === 'received') {
    const coming = comingIn(from, u.f.received_on, day);
    if (coming.how) {
      s.arrive(u, coming.receivedOn ?? day);
      received(s, u, coming.how);
    }
  }
  if (to === 'archived') {
    if (isOurs(openHolding(u)?.kind)) endHolding(s, u, day, from);
    u.f.received_on = null;
  }
  if (to === 'delivered') u.f.received_on = null;
  s.settle(u);
  return { moved: true, reason: null, from };
}

export function moveToBranch(s: Store, i: Parameters<UnitsApi['moveUnitToBranch']>[1]) {
  const u = s.unit(i.unitId);
  const from = u.f.branch;
  if (from === i.orgUnitId) return { moved: false };
  u.f.branch = i.orgUnitId;
  s.emit('unit.branch.changed', { unitId: u.id, from, to: i.orgUnitId });
  return { moved: true };
}

export function placeHold(s: Store, i: Parameters<UnitsApi['placeUnitHold']>[1]) {
  const u = s.unit(i.unitId);
  const id = s.newId();
  s.data.holds.set(id, { unitId: u.id, open: true });
  u.f.on_hold = true;
  s.emit('unit.hold.opened', { unitId: u.id, holdId: id });
  return { id };
}

export function decide(s: Store, holdId: string): void {
  const found = s.data.holds.get(holdId);
  if (!found) throw new UnitRefusal('not_found');
  if (!found.open) return;
  found.open = false;
  const u = s.unit(found.unitId);
  u.f.on_hold = [...s.data.holds.values()].some((h) => h.unitId === u.id && h.open);
  s.emit('unit.hold.decided', { unitId: u.id, holdId });
}
