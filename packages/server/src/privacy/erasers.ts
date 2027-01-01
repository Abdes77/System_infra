// The register of erasers (docs/design/part-50.md 4; autobuild/SPEC.md Q50.124), shared by parts 12,
// 50, 52 and 54: everything that erases data of a person which is not a field of a record. The erasure
// of a person (part 12) calls them all with the person's record and the addresses it held, inside its
// own change. It holds the rows of its records before and takes none afterwards; whether something must
// be kept in spite of the person's wish is decided before, none of these asks.
//
// An eraser writes the id of what it erased into `tenant.preparation_erasures`, which a restore keeps
// and erases again (`../checklists/restore.ts`). Each address is kept there too, as a keyed hash.
import { type Actor, type TenantWriteTx, writeAuditEntry } from '@erp/db';
import type { Subject } from '../checklists/access.ts';
import { subjectIds } from '../checklists/attach.ts';
import { eraseChecklists } from '../checklists/erasure.ts';
import { eraseHash } from './address-hash.ts';

export { eraseHash, matchesHash } from './address-hash.ts';

/** The change of the caller: its transaction and who acts. */
export interface ErasureChange {
  tx: TenantWriteTx;
  actor: Actor;
}

/** Who is erased: the person's record, and every address it held. */
export interface ErasedPerson {
  subject: Subject;
  emails: readonly string[];
}

export interface PersonEraser {
  key: string;
  /**
   * Erases what the module has of the person, in the change of the caller; `count` is how many things
   * went, 0 when there was nothing, which is no error.
   */
  erase(c: ErasureChange, person: ErasedPerson): Promise<{ count: number }>;
}

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const erasers = new Map<string, PersonEraser>();

/** Adds an eraser. Answers what removes it again; a key twice is an error of the code. */
export function registerPersonEraser(eraser: PersonEraser): () => void {
  const { key } = eraser;
  if (!KEY.test(key)) throw new TypeError(`registerPersonEraser: "${key}" is no key`);
  if (erasers.has(key)) throw new Error(`registerPersonEraser: "${key}" is there already`);
  erasers.set(key, eraser);
  return () => {
    if (erasers.get(key) === eraser) erasers.delete(key);
  };
}

/** The erasers in the order they were registered, which is the order they run and lock in. */
export const personErasers = (): PersonEraser[] => [...erasers.values()];

/** The action of the audit row of `eraseWithAll`; its object is the person's record. */
export const PERSON_ERASE = 'person.erase';

/** Keeps the hash of each address; answers how many, or that there is no key to make one with. */
async function keepAddresses(
  { tx, actor }: ErasureChange,
  emails: readonly string[],
): Promise<number | 'not_kept'> {
  const given = emails.filter((address) => address.trim() !== '');
  const hashes = new Set<string>();
  for (const address of given) {
    const hash = eraseHash(tx.tenantId, address);
    if (hash === null) return 'not_kept';
    hashes.add(hash.key);
  }
  if (hashes.size === 0) return 0;
  // Each erasure has its own time, so the same address erased again is one more row.
  await tx.query(
    `insert into tenant.preparation_erasures (tenant_id, kind, key, by)
     select $1::uuid, 'address', n.key, $3::uuid from unnest($2::text[]) as n(key)
     on conflict do nothing`,
    [tx.tenantId, [...hashes], actor.userId],
  );
  return hashes.size;
}

/**
 * Runs every eraser, one after the other, and adds up what went. Its audit row says how much each of
 * them erased and how many addresses are kept as a hash, or `not_kept`: then a restore brings an
 * address back unnoticed, and the erasure is repeated by hand.
 */
export async function eraseWithAll(
  c: ErasureChange,
  input: ErasedPerson,
): Promise<{ count: number }> {
  const person = { subject: subjectIds(input.subject), emails: input.emails };
  const erased: Record<string, number> = {};
  let count = 0;
  for (const eraser of personErasers()) {
    const { count: went } = await eraser.erase(c, person);
    erased[eraser.key] = went;
    count += went;
  }
  const addresses = await keepAddresses(c, person.emails);
  const { typeId, id } = person.subject;
  await writeAuditEntry(c.tx, {
    ...{ actor: c.actor, action: PERSON_ERASE, object: { kind: 'record', id } },
    detail: { typeId, recordId: id, erased, addresses },
  });
  return { count };
}

// ---------- the erasers, one line each ----------

registerPersonEraser({
  key: 'checklists',
  erase: (c, { subject }) => eraseChecklists(c, { subject, reason: 'person_erased' }),
});
