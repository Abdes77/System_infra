// The kinds of record a company's offer names (docs/design/part-42.md 4.4; TOF1S07a): the keys of
// the record types it adds and changes records of, or null for all. Every access of a company is
// built with them (`context.ts`, `role-access.ts`, `portal/`, `inbox/records.ts`,
// `schedule/records.ts`, `sites/entries/records.ts`), so each answer is kept for 30 seconds per company and process, counted
// from the moment the reading began. The record types of a company are in its configuration, never
// here: `withinKinds` of `@erp/config/server` finds their ids.
import { withinKinds } from '@erp/config/server';
import { platformApi } from '@erp/db';
import type { AccessPolicy, SchemaView } from '@erp/records/model';

export const OFFER_KINDS_TTL_MS = 30_000;
/** How old the last answer may be that stands in for a reading that fails. */
export const OFFER_KINDS_STALE_MS = 300_000;
/** The most companies an answer is kept for; the one read longest ago goes first. */
const OFFER_KINDS_MAX = 20_000;

export type OfferKinds = readonly string[] | null;

export interface OfferKindsReader {
  get(tenantId: string): Promise<OfferKinds>;
  /** The next `get` of this company reads anew, one that is being read now included. */
  forget(tenantId: string): void;
}

/**
 * A reader with a cache of its own. One reading at a time per company: whoever asks meanwhile waits
 * for it. A reading that fails gives the last answer again, of the last five minutes, and is tried anew
 * by the next `get`; without such an answer it throws, as a failed `tenant_runtime` does, and is never taken for "all".
 */
export function offerKindsReader(
  read: (tenantId: string) => Promise<OfferKinds>,
  now: () => number = () => Date.now(),
): OfferKindsReader {
  const kept = new Map<string, { at: number; kinds: OfferKinds }>();
  const reading = new Map<string, Promise<OfferKinds>>();

  const keep = (tenantId: string, at: number, kinds: OfferKinds): void => {
    kept.delete(tenantId);
    kept.set(tenantId, { at, kinds });
    for (const oldest of kept.keys()) {
      if (kept.size <= OFFER_KINDS_MAX) break;
      kept.delete(oldest);
    }
  };
  /** `current`: whether this reading still counts; one that was forgotten is not kept. */
  const readNow = async (tenantId: string, current: () => boolean): Promise<OfferKinds> => {
    const at = now();
    try {
      const found = await read(tenantId);
      const kinds = found === null ? null : Object.freeze([...found]);
      if (current()) keep(tenantId, at, kinds);
      return kinds;
    } catch (error) {
      const last = kept.get(tenantId);
      if (last === undefined || now() - last.at > OFFER_KINDS_STALE_MS) throw error;
      return last.kinds;
    }
  };

  return {
    async get(tenantId) {
      const found = kept.get(tenantId);
      if (found !== undefined && now() - found.at < OFFER_KINDS_TTL_MS) return found.kinds;
      const running = reading.get(tenantId);
      if (running !== undefined) return running;
      const current = (): boolean => reading.get(tenantId) === own;
      const own: Promise<OfferKinds> = readNow(tenantId, current).finally(() => {
        if (current()) reading.delete(tenantId);
      });
      reading.set(tenantId, own);
      return own;
    },
    forget(tenantId) {
      kept.delete(tenantId);
      reading.delete(tenantId);
    },
  };
}

const shared = offerKindsReader((tenantId) => platformApi().tenant_offer_kinds(tenantId));

/**
 * The keys of the record types the company adds and changes records of now, at most 30 seconds old;
 * null: all. Throws when it was never read and cannot be read.
 */
export const offerKinds = (tenantId: string): Promise<OfferKinds> => shared.get(tenantId);

/**
 * A short text for these kinds: the same as long as they are the same ones, in whatever order they are
 * stored; undefined for all. `me.get` carries it, so an open page knows that they changed. No key of a
 * record type has a space in it.
 */
export const kindsKeyOf = (kinds: OfferKinds): string | undefined =>
  kinds === null ? undefined : [...new Set(kinds)].sort().join(' ');

/** For the process that changed the company's offer: its next access reads the kinds anew. */
export const forgetOfferKinds = (tenantId: string): void => shared.forget(tenantId);

/** `policy` of the company, narrowed to the kinds its offer names; `schema` is its published one. */
export async function withinOffer(
  tenantId: string,
  policy: AccessPolicy,
  schema: SchemaView,
): Promise<AccessPolicy> {
  return withinKinds(policy, schema, await offerKinds(tenantId));
}
