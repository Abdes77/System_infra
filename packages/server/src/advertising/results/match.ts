/**
 * The people around one sale (Q41.1706) and the advertisement it belongs to (Q41.1708). Two answers
 * that differ on purpose: few leads can give the result its origin, everybody who shares an address
 * or a number can say no. Nothing here is written, and no address or hash is in what comes back.
 */
import { GET_MANY_IDS_MAX, type RecordRow } from '@erp/records';
import type { LeadShape, ResultBinding } from './binding.ts';
import { msOf } from './moment.ts';
import {
  addressesOf,
  keyHash,
  keyText,
  PEOPLE_HITS_MAX,
  type PersonKey,
  type PersonTables,
  personKeys,
  type RecordRef,
} from './people-table.ts';
import type { ResultReader } from './role.ts';

/** What results need to know of one origin of a record. */
export interface OriginFacts {
  id: string;
  typeId: string;
  recordId: string;
  source: string;
  at: string;
  landedAt: string | null;
  platform: string | null;
  accountId: string | null;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  /** The platform named an ad group that is not among our objects yet (default 33). */
  adGroupUnknown: boolean;
  platformLeadId: string | null;
  clickIds: Readonly<Record<string, string>>;
  country: string | null;
  consent: 'granted' | 'denied' | 'unknown';
}

/** The origins of one record, in any order. */
export type OriginsOf = (typeId: string, recordId: string) => Promise<readonly OriginFacts[]>;

export type Around =
  | {
      kind: 'found';
      /** Leads whose origins may give the result its own, the oldest first. Never empty. */
      originLeads: string[];
      /** Every lead that counts for a "no", the oldest first; those above are among them. */
      noLeads: string[];
      /** Other persons and sales that share an address or a number. They count for a "no" alone. */
      others: RecordRef[];
      /** The record the sale refers to, when it is a person and no lead. */
      personRecord: RecordRef | null;
      /** The oldest lead of `originLeads`. */
      personRef: string;
      /** The origin that says no. */
      deniedBy: string | null;
      /** Of all origins of everybody above and of the sale. */
      originCountries: string[];
    }
  /** Nobody to give the result to: it is looked at again later. */
  | { kind: 'look'; why: 'no_address' | 'no_lead' | 'ambiguous' }
  /** The search could not be ended, so a "no" may stand behind it. */
  | { kind: 'ambiguous' };

/** Lookups that go on from what the one before found, the first one included. */
const MAX_ROUNDS = 3;
const MAX_AROUND = 50;
/** More leads with one e-mail address than this: the address is nobody's own. */
const MAX_SAME_EMAIL = 5;

interface Found {
  ref: RecordRef;
  keys: PersonKey[];
  createdAt: string;
}

const refText = ({ typeId, recordId }: RecordRef): string => `${typeId} ${recordId}`;

const byAge = (a: Found, b: Found): number =>
  msOf(a.createdAt) - msOf(b.createdAt) || (a.ref.recordId < b.ref.recordId ? -1 : 1);

/** The record the bound way leads to: the lead or the person. `own` has none but the sale. */
function namedBy(
  binding: ResultBinding,
  lead: LeadShape,
  sale: Pick<RecordRow, 'id' | 'values'>,
): RecordRef | null {
  const { way, referenceFieldId, personTypeId } = binding;
  if (way === 'self') return { typeId: lead.typeId, recordId: sale.id };
  const typeId = way === 'lead' ? lead.typeId : way === 'person' ? personTypeId : null;
  const recordId = referenceFieldId === null ? null : sale.values[referenceFieldId];
  return typeId !== null && typeof recordId === 'string' ? { typeId, recordId } : null;
}

/**
 * Who is around a sale. `tables` and `originsOf` are asked while nothing is locked; the answer is
 * as old as its reads, so the claim asks for a "no" again.
 */
export async function personAround(input: {
  tenantId: string;
  /** Of the bound role, for this binding (`resultReader`). */
  reader: Pick<ResultReader, 'getMany'>;
  tables: PersonTables;
  originsOf: OriginsOf;
  binding: ResultBinding;
  lead: LeadShape;
  /** As the bound role reads it. */
  sale: Pick<RecordRow, 'id' | 'values'>;
}): Promise<Around> {
  const { tenantId, reader, tables, originsOf, binding, lead, sale } = input;
  const saleRef: RecordRef = { typeId: binding.typeId, recordId: sale.id };
  const boundTypes = new Set([lead.typeId, binding.personTypeId ?? lead.typeId, binding.typeId]);
  const keysOf = (typeId: string, values: RecordRow['values']) =>
    personKeys(addressesOf(typeId, values, binding, lead));

  /** The records as they are now; one that is gone or not readable is not there. */
  const read = async (refs: readonly RecordRef[]): Promise<Found[]> => {
    const found: Found[] = [];
    for (const typeId of new Set(refs.map((ref) => ref.typeId))) {
      const ids = refs.filter((ref) => ref.typeId === typeId).map((ref) => ref.recordId);
      for (let i = 0; i < ids.length; i += GET_MANY_IDS_MAX) {
        for (const row of await reader.getMany(typeId, ids.slice(i, i + GET_MANY_IDS_MAX))) {
          const ref = { typeId, recordId: row.id };
          found.push({ ref, keys: keysOf(typeId, row.values), createdAt: row.createdAt });
        }
      }
    }
    return found;
  };

  const namedRef = namedBy(binding, lead, sale);
  const [named] = namedRef === null ? [] : await read([namedRef]);
  const namedLead = named?.ref.typeId === lead.typeId ? named : undefined;
  const own = [...(named?.keys ?? []), ...keysOf(binding.typeId, sale.values)];
  if (own.length === 0 && namedLead === undefined) {
    // Without a lead that a sale of such a binding names, its address is not what is missing.
    const byLead = binding.way === 'self' || binding.way === 'lead';
    return { kind: 'look', why: byLead ? 'no_lead' : 'no_address' };
  }

  // Everybody who shares a key, then who shares one of theirs, and so on. A record whose copy was
  // stale is kept aside: it can still share a key that is found later.
  const around = new Map<string, Found>();
  if (namedLead) around.set(refText(namedLead.ref), namedLead);
  const aside = new Map<string, Found>();
  const asked = new Set([saleRef, ...(namedRef ? [namedRef] : [])].map(refText));
  const known = new Set<string>();
  const hashes: string[] = [];
  const unknownOf = (keys: Iterable<PersonKey>): PersonKey[] => [
    ...new Map(
      [...keys].filter((key) => !known.has(keyText(key))).map((key) => [keyText(key), key]),
    ).values(),
  ];
  let next = unknownOf(own);
  for (let round = 1; next.length > 0; round += 1) {
    if (round > MAX_ROUNDS) return { kind: 'ambiguous' };
    const asking = next.map((key) => keyHash(tenantId, key));
    for (const key of next) known.add(keyText(key));
    hashes.push(...asking);
    const hits = await tables.findPeople(asking);
    if (hits.length > PEOPLE_HITS_MAX) return { kind: 'ambiguous' };
    // A row of a type that was bound before is left from then: the reader has no such type.
    const fresh = hits.filter((ref) => boundTypes.has(ref.typeId) && !asked.has(refText(ref)));
    for (const ref of fresh) asked.add(refText(ref));
    for (const one of await read(fresh)) aside.set(refText(one.ref), one);
    for (const [text, one] of aside) {
      if (!one.keys.some((key) => known.has(keyText(key)))) continue;
      aside.delete(text);
      around.set(text, one);
    }
    if (around.size > MAX_AROUND) return { kind: 'ambiguous' };
    next = unknownOf([...around.values()].flatMap((one) => one.keys));
  }

  const all = [...around.values()].sort(byAge);
  const leads = all.filter((one) => one.ref.typeId === lead.typeId);
  const others = all.filter((one) => one.ref.typeId !== lead.typeId).map((one) => one.ref);
  const ownTexts = new Set(own.map(keyText));
  const sharing = (kind: PersonKey['kind']) =>
    leads.filter((one) => one.keys.some((k) => k.kind === kind && ownTexts.has(keyText(k))));
  const byEmail = sharing('email');
  if (byEmail.length > MAX_SAME_EMAIL) return { kind: 'look', why: 'ambiguous' };
  let forOrigin = leads.filter((one) => one === namedLead || byEmail.includes(one));
  if (forOrigin.length === 0) {
    forOrigin = sharing('phone');
    if (forOrigin.length > 1) return { kind: 'look', why: 'ambiguous' };
  }
  const [oldest] = forOrigin;
  if (oldest === undefined) return { kind: 'look', why: 'no_lead' };

  const personRecord = named !== undefined && namedLead === undefined ? named.ref : null;
  const everybody = [...leads.map((one) => one.ref), ...others, personRecord, saleRef];
  const refs = new Map(everybody.filter((ref) => ref !== null).map((ref) => [refText(ref), ref]));
  const origins: OriginFacts[] = [];
  for (const ref of refs.values()) origins.push(...(await originsOf(ref.typeId, ref.recordId)));
  // Asked last: the "no" of a lead that is deleted while this runs was kept before its origins went.
  const [keptNo] = await tables.findDenied(hashes);
  // A word that is none of the three is no leave, as in `mayLeave`.
  const saidNo = origins
    .filter((origin) => origin.consent !== 'granted' && origin.consent !== 'unknown')
    .sort((a, b) => msOf(a.at) - msOf(b.at) || (a.id < b.id ? -1 : 1));
  const idsOf = (found: readonly Found[]) => found.map((one) => one.ref.recordId);
  return {
    kind: 'found',
    originLeads: idsOf(forOrigin),
    noLeads: idsOf(leads),
    others,
    personRecord,
    personRef: oldest.ref.recordId,
    deniedBy: saidNo[0]?.id ?? keptNo ?? null,
    originCountries: [
      ...new Set(origins.map((origin) => origin.country).filter((country) => country !== null)),
    ],
  };
}

/**
 * The origin a result belongs to: the newest one with a platform from before `at`. Whether it may
 * be used is not asked here, and no older one is named in its place: a refusal would only move the
 * person's data to another platform.
 */
export function originFor(origins: readonly OriginFacts[], at: string): OriginFacts | 'no_origin' {
  const before = origins.filter((origin) => origin.platform !== null && msOf(origin.at) < msOf(at));
  const [newest] = before.sort((a, b) => msOf(b.at) - msOf(a.at) || (a.id < b.id ? 1 : -1));
  return newest ?? 'no_origin';
}
