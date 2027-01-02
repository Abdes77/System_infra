// The erasure of a person (docs/design/part-45.md, end of section 4): what the websites keep about
// the person of a record. Track T12I calls `eraseSitePerson` in its own change; every track whose
// table keeps something of a person adds a line in register.ts.
//
// Before the list the visitors behind the record are forgotten (consent/forget.ts): a line may empty
// what leads to them, or lock a row of theirs, and the visitor is locked before anything else.
import type { TenantWriteTx } from '@erp/db';
import { forgetVisitorsOf } from './consent/forget.ts';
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

/**
 * Forgets the visitors the record leads to, then runs the whole list in the order of its keys, in the
 * caller's change; one that fails fails it.
 */
export async function eraseSitePerson(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
): Promise<void> {
  // Read first: it throws in a process that registered nothing.
  const lines = erasers.inOrder();
  await forgetVisitorsOf(tx, typeId, recordId);
  for (const erase of lines) await erase(tx, typeId, recordId);
}
