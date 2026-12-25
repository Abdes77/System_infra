// Which field of the unit opens which side table (design part 48, D16; Q48.908). What belongs to a unit but
// is no field is in tables of its own; they have no rules of their own, each mirrors a field of the unit. Who
// does not see the field gets the answer of a unit that has nothing there.
//
// D16 has one more rule that is no row of this map: `unit_lookups` holds proposed values, and each of them
// has a field of its own. TIP7 leaves out every value whose field is not in `visibleFields`.

type PriceKind = 'asked' | 'sale';

/**
 * `field` opens the table; for `unit_prices` each kind of price has its own. `members` names the members of
 * an entry that need more: all the fields listed must be visible.
 */
export type SideField = {
  readonly field: string | Readonly<Record<PriceKind, string>>;
  readonly members: Readonly<Record<string, readonly string[]>>;
};

export type SideTable =
  | 'unit_identifiers'
  | 'unit_holdings'
  | 'unit_readings'
  | 'unit_moves'
  | 'unit_states'
  | 'unit_costs'
  | 'unit_prices'
  | 'unit_sale_periods'
  | 'unit_equipment'
  | 'unit_holds'
  | 'unit_lookups';

/** The fields of the unit a caller sees, by key. */
export type VisibleFields = ReadonlySet<string> | readonly string[];

function side(
  field: SideField['field'],
  members: Record<string, readonly string[]> = {},
): SideField {
  for (const fields of Object.values(members)) Object.freeze(fields);
  return Object.freeze({
    field: typeof field === 'string' ? field : Object.freeze(field),
    members: Object.freeze(members),
  });
}

export const SIDE_FIELDS: Readonly<Record<SideTable, SideField>> = Object.freeze({
  unit_identifiers: side('identifier'),
  // Both fields: an answer that went by the kind of party would tell which kind it is.
  unit_holdings: side('holding', { party: ['holder_person', 'holder_company'] }),
  unit_readings: side('usage_amount'),
  unit_moves: side('branch'),
  unit_states: side('state'),
  unit_costs: side('cost_total'),
  unit_prices: side({ asked: 'asked_price', sale: 'sale_price' }),
  unit_sale_periods: side('for_sale_since', {
    salePrice: ['sale_price'],
    firstPrice: ['asked_price'],
    lastPrice: ['asked_price'],
  }),
  unit_equipment: side('equipment_count'),
  unit_holds: side('on_hold'),
  unit_lookups: side('on_hold'),
});

function sees(visibleFields: VisibleFields, field: string): boolean {
  return 'has' in visibleFields ? visibleFields.has(field) : visibleFields.includes(field);
}

/**
 * The side tables the caller sees, in the order of the map, and the kinds of price. `unit_prices` is among
 * the tables when one of its kinds is seen.
 */
export function sidesFor(visibleFields: VisibleFields): {
  tables: SideTable[];
  priceKinds: ('asked' | 'sale')[];
} {
  const prices = SIDE_FIELDS.unit_prices.field as Readonly<Record<PriceKind, string>>;
  const priceKinds = (['asked', 'sale'] as const).filter((kind) =>
    sees(visibleFields, prices[kind]),
  );
  const tables = (Object.keys(SIDE_FIELDS) as SideTable[]).filter((table) => {
    const { field } = SIDE_FIELDS[table];
    return typeof field === 'string' ? sees(visibleFields, field) : priceKinds.length > 0;
  });
  return { tables, priceKinds };
}

/**
 * A copy of an entry of `table` for this caller. Only the members the map names for that table are touched:
 * one whose field is hidden is absent, a visible one that has no value is `null`.
 */
export function withoutHidden<T extends object>(
  table: SideTable,
  entry: T,
  visibleFields: VisibleFields,
): T {
  const copy = { ...entry } as Record<string, unknown>;
  for (const [member, fields] of Object.entries(SIDE_FIELDS[table].members)) {
    if (fields.every((field) => sees(visibleFields, field))) copy[member] ??= null;
    else delete copy[member];
  }
  return copy as T;
}
