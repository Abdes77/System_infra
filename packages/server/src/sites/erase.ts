// The erasure of a person (docs/design/part-45.md, end of section 4): what the websites keep about
// the person of a record. Track T12I calls `eraseSitePerson` in its own change; every track whose
// table keeps something of a person adds a line in register.ts.
import type { TenantWriteTx } from '@erp/db';
import { keyedList } from './keyed.ts';

/** Empties what one table keeps of the person whose record this is. */
export type ErasePerson = (tx: TenantWriteTx, typeId: string, recordId: string) => Promise<void>;

const erasers = keyedList<ErasePerson>('onSitePersonErased');

/** Adds the line of a table; a key given twice is a `TypeError`. */
export function onSitePersonErased(key: string, erase: ErasePerson): void {
  erasers.add(key, erase);
}

/** The keys of the list, sorted. */
export const eraseKeys = (): string[] => erasers.keys();

/** Runs the whole list in the order of its keys, in the caller's change; one that fails fails it. */
export async function eraseSitePerson(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  for (const erase of erasers.inOrder()) await erase(tx, typeId, recordId);
}
