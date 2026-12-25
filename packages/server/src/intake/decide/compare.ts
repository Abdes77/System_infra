// The comparison of one object at the cut-over (docs/design/part-40-changes.md 5.4, corrected by
// the design review): every row read in the source is accounted for in one group, and what no group
// explains is shown.
import type { Money } from '@erp/records/model';
import type { CompareInput, MoneySum, ObjectComparison } from './types.ts';

/** How many money fields one comparison adds up. */
export const MAX_MONEY_FIELDS = 10;

/** The three sums of one currency, exact however large they become. */
interface Sums {
  source: bigint;
  linked: bigint;
  here: bigint;
}
/** What is gathered for one money field. */
interface Gathered {
  fieldId: string;
  /** Linked rows with the field kept here or asking. */
  open: number;
  currencies: Map<string, Sums>;
}

/**
 * Sorts every row into the first group it fits (linked, not here, held, skipped under its reason)
 * and adds up the money fields. `source` is the sum over every row; `linked` (the source's value)
 * and `here` (the value here) are over the linked rows alone, and only those two are compared.
 *
 * Goes over `rows` once and keeps no row, so a caller can hand over a very large source page by
 * page. More than `MAX_MONEY_FIELDS` fields, or a row with another number of money pairs, is a
 * `RangeError`: the caller's mistake, not data.
 */
export function compareObject(input: CompareInput): ObjectComparison {
  const { read, rows, moneyFieldIds, vendorCount, onlyHere, openFields } = input;
  if (moneyFieldIds.length > MAX_MONEY_FIELDS) {
    throw new RangeError(`at most ${MAX_MONEY_FIELDS} money fields, got ${moneyFieldIds.length}`);
  }
  const fields: Gathered[] = moneyFieldIds.map((fieldId) => ({
    fieldId,
    open: 0,
    currencies: new Map(),
  }));
  let linked = 0;
  // Linked rows whose record is not here for this person. A record deleted here and one this
  // person may not read are not told apart: the number would tell a person of records they may
  // not read.
  let notHere = 0;
  let held = 0;
  const skips = new Map<string, number>();

  for (const row of rows) {
    if (row.money.length !== fields.length) {
      throw new RangeError(`a row has ${row.money.length} money pairs for ${fields.length} fields`);
    }
    const isHere = row.link === 'here';
    if (isHere) linked++;
    else if (row.link === 'away') notHere++;
    else if (row.held) held++;
    else if (row.skipped !== null) skips.set(row.skipped, (skips.get(row.skipped) ?? 0) + 1);

    for (const [i, field] of fields.entries()) {
      const { source, here, open } = row.money[i] as (typeof row.money)[number];
      add(field, 'source', source);
      if (!isHere) continue;
      add(field, 'linked', source);
      add(field, 'here', here);
      if (open) field.open++;
    }
  }

  const skipped = Object.fromEntries([...skips].sort(byKey));
  const explained = [...skips.values()].reduce((sum, n) => sum + n, linked + notHere + held);
  const unexplained = read - explained;
  return {
    read,
    linked,
    notHere,
    held,
    skipped,
    unexplained,
    vendorCount,
    // Rows deleted there. An id that came both as deleted and as a row in one run is a row and is
    // not counted there (D14); the caller counts.
    goneThere: input.goneThere,
    onlyHere,
    openFields,
    money: fields.map(({ fieldId, open, currencies }) => ({
      fieldId,
      open,
      sums: shown(currencies),
    })),
    agrees: unexplained === 0 && fields.every(fieldAgrees),
  };
}

function add({ currencies }: Gathered, side: keyof Sums, value: Money | null): void {
  if (value === null) return;
  let sums = currencies.get(value.currency);
  if (!sums) {
    sums = { source: 0n, linked: 0n, here: 0n };
    currencies.set(value.currency, sums);
  }
  sums[side] += BigInt(value.amount);
}

/** Decided on the exact sums: two past 2^53 that differ by 1 are not equal. */
function fieldAgrees({ open, currencies }: Gathered): boolean {
  return open > 0 || [...currencies.values()].every((sums) => sums.linked === sums.here);
}

/** The sums as numbers, one line per currency, sorted. */
function shown(currencies: ReadonlyMap<string, Sums>): MoneySum[] {
  return [...currencies].sort(byKey).map(([currency, sums]) => ({
    currency,
    source: Number(sums.source),
    linked: Number(sums.linked),
    here: Number(sums.here),
  }));
}

/** The order of two entries of a map by their keys, which differ. */
function byKey([a]: [string, unknown], [b]: [string, unknown]): number {
  return a < b ? -1 : 1;
}
