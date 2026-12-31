// The second calculation of the moves of a unit, written from the table and the rules of the step's brief
// (TIP9S02) before src/states.ts and on purpose without any of its code: it imports nothing.

const BOTH = [
  'expected > received',
  'expected > for_sale',
  'expected > reserved',
  'expected > sold',
  'expected > archived',
  'received > in_preparation',
  'received > ready',
  'received > for_sale',
  'received > reserved',
  'received > sold',
  'received > archived',
  'in_preparation > ready',
  'in_preparation > received',
  'in_preparation > for_sale',
  'in_preparation > reserved',
  'in_preparation > sold',
  'in_preparation > archived',
  'ready > for_sale',
  'ready > reserved',
  'ready > sold',
  'ready > in_preparation',
  'ready > archived',
  'for_sale > reserved',
  'for_sale > sold',
  'for_sale > archived',
  'reserved > sold',
  'reserved > for_sale',
  'reserved > back',
  'sold > delivered',
  'sold > back',
  'delivered > received',
  'delivered > archived',
  'archived > received',
  'archived > expected',
];

const PERSON_ONLY = [
  'for_sale > ready',
  'for_sale > in_preparation',
  'for_sale > received',
  'for_sale > expected',
];

export type ReferenceAsked = {
  by: string;
  holding: string;
  arrived: boolean;
  onHold: boolean;
  pack?: {
    hidden: readonly string[];
    forbidden: readonly (readonly [string, string])[];
  } | null;
  saleOwned?: boolean;
  onlyFrom?: readonly string[];
  missing?: readonly string[];
  backTo?: string | null;
  holderChanged?: boolean;
};

/** The answer as one text: `ok <state>` or the reason. */
export function referenceMove(from: string, to: string, asked: ReferenceAsked): string {
  const back = to === 'back';
  const person = asked.by === 'person';
  const open = asked.holding === 'own' || asked.holding === 'consigned';
  const sale = ['reserved', 'sold'];
  const held = ['for_sale', 'reserved', 'sold', 'delivered'];
  const row = `${from} > ${to}`;

  if (asked.onlyFrom !== undefined && !asked.onlyFrom.includes(from)) return 'other_state';
  if (to === from) return 'same';
  if (person && asked.saleOwned === true) {
    if (sale.includes(from)) return 'sale_has_owner';
    if (sale.includes(to)) return 'sale_has_owner';
    if (to === 'delivered') return 'sale_has_owner';
  }
  if (!person && (to === 'in_preparation' || to === 'ready')) {
    if (from === 'for_sale' || from === 'reserved' || from === 'sold') return 'stays';
  }

  if (!BOTH.includes(row) && !(person && PERSON_ONLY.includes(row))) return 'not_allowed';
  if (back) {
    if (!asked.backTo) return 'not_allowed';
  } else {
    if (asked.pack?.hidden.includes(to)) return 'not_allowed';
    if (asked.pack?.forbidden.some((pair) => pair[0] === from && pair[1] === to)) {
      return 'not_allowed';
    }
    if (row === 'for_sale > expected' && asked.arrived) return 'not_allowed';
  }

  if (!open) {
    if (to === 'for_sale' || to === 'reserved' || to === 'sold') return 'not_ours';
    if (row === 'archived > expected') return 'not_ours';
    if (row === 'sold > back') return 'not_ours';
    if (row === 'reserved > back' && asked.backTo === 'for_sale') return 'not_ours';
  }
  if (row === 'delivered > received' && asked.holding === 'none') return 'not_ours';
  if (row === 'archived > received' && asked.holding === 'none') return 'not_ours';
  if (row === 'sold > back' && asked.holderChanged === true) return 'not_ours';

  if (!asked.arrived) {
    if (to === 'delivered') return 'not_arrived';
    if (row === 'for_sale > ready') return 'not_arrived';
    if (row === 'for_sale > in_preparation') return 'not_arrived';
    if (row === 'for_sale > received') return 'not_arrived';
  }

  const target = back ? (asked.backTo as string) : to;
  if (asked.onHold && held.includes(target)) return 'on_hold';

  if (to === 'ready' || to === 'for_sale') {
    if (asked.missing !== undefined && asked.missing.length > 0) return 'fields_missing';
  }
  return `ok ${target}`;
}
