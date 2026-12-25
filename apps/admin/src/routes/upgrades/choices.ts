// The review of one tenant's upgrade (design part 4, 3.4): what staff may choose for a unit of a
// merged object, and the pure function that turns what is on the screen into the `choices` the
// upgrade call takes. The server refuses a choice the status does not allow; the screen offers
// only what it accepts.
import type { ChangeItem, MergeUnit, UpgradeChoicesInput } from '@erp/api-contract-admin';

export type Take = MergeUnit['take'];
export type Status = MergeUnit['status'];
/** What staff picked on the screen: by object id, by unit. A unit without an entry keeps the default. */
export type Picks = Record<string, Record<string, Take>>;

/** The value every unit starts with: the tenant's change is kept. */
export const DEFAULT_TAKE: Take = 'tenant';

/** What the server accepts for a unit of this status (the default first). */
export function allowedTakes(status: Status): readonly Take[] {
  return status === 'gone' ? ['tenant', 'drop'] : ['tenant', 'template'];
}

/** The pick of one unit: what staff chose, else the default; a pick the status does not allow is the default. */
export function takeOf(picks: Picks, objectId: string, unit: MergeUnit): Take {
  const picked = picks[objectId]?.[unit.unit];
  return picked !== undefined && allowedTakes(unit.status).includes(picked) ? picked : DEFAULT_TAKE;
}

/**
 * The `choices` of one tenant: only the units of merged items whose pick differs from the default
 * and is allowed for the unit's status. An object without such a unit is left out, so an untouched
 * screen gives an empty record.
 */
export function buildChoices(
  items: readonly ChangeItem[],
  picks: Picks,
): UpgradeChoicesInput[string] {
  const out: UpgradeChoicesInput[string] = {};
  for (const item of items) {
    if (item.change !== 'merged') continue;
    for (const unit of item.units ?? []) {
      const take = takeOf(picks, item.id, unit);
      if (take === DEFAULT_TAKE) continue;
      const own = out[item.id] ?? {};
      own[unit.unit] = take as 'template' | 'drop';
      out[item.id] = own;
    }
  }
  return out;
}

/**
 * The `choices` of the call for one tenant, or `undefined` when nothing differs from the default
 * (the call is then sent without any).
 */
export function applyChoices(
  tenantId: string,
  items: readonly ChangeItem[],
  picks: Picks,
): UpgradeChoicesInput | undefined {
  const own = buildChoices(items, picks);
  return Object.keys(own).length === 0 ? undefined : { [tenantId]: own };
}

/**
 * The units of an applied upgrade whose choice was set back to the tenant's: followed alone, it
 * would have given a role more than the tenant's version or the template did.
 */
export function setBackUnits(items: readonly ChangeItem[]): { objectId: string; unit: string }[] {
  return items.flatMap((item) =>
    (item.units ?? [])
      .filter((unit) => unit.setBack === true)
      .map((unit) => ({ objectId: item.id, unit: unit.unit })),
  );
}
