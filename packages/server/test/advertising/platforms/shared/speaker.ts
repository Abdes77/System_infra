// What a speaker is (Q41.1503): it hears a real request of a wire and answers in the platform's own form,
// so that the wire can run against a simulated platform. Types and one list of words, for all five
// bindings: no second copy anywhere. A speaker takes nothing but types from its wire's package (Q41.1504).
import type {
  AdsPlatform,
  WireRequest,
  WireResponse,
} from '../../../../src/advertising/transport/wire-types.ts';

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [name: string]: Json };

/** What an id names. The same 19 words as TADS plans for the ids of a step; TADRS04 compares them, then the type comes from there. */
export const OBJECT_KINDS = [
  'campaign',
  'ad_group',
  'ad',
  'keyword',
  'lead_form',
  'conversion',
  'identity',
  'place',
  'target',
  'image',
  'video',
  'dataset',
  'lead',
  'report',
  'task',
  'billing_setup',
  'account_budget',
  'extension',
  'call_to_action',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

/**
 * One request, understood. Ids, places and values come back in the platform's own form. A bid or an
 * amount may be heard at another operation than the one it was put in at, and then the lists of the
 * check say where.
 */
export interface Heard {
  /**
   * A name of the wire's operations, `manager.<name>`, or `<object>.<name>` for one beside the wire. A
   * speaker that hears bare names is wrapped with `withContractNames` (`names.ts`).
   */
  operation: string;
  accountId: string | null;
  managerId: string | null;
  /** The Page whose token the request carries (Meta), else null. */
  asPage: string | null;
  /** Of something new: what it is made below, then the identity. */
  objectIds: readonly string[];
  /** One word for each entry of `objectIds`, in its order. Left out: the speaker does not say. */
  objectKinds?: readonly ObjectKind[];
  /** Read back from the request alone. A member that is not there is unknown: not null and not "none". */
  input: Json;
  /** ISO code that stands beside an amount of the request. Left out: the speaker does not say. */
  currency?: string;
  /** UTC instant at which a new campaign or ad group begins, where the request names an exact time. */
  startAt?: string;
}

export type SayResult =
  /** `received`: how many results the platform counted in the whole request (sendResults). */
  | { ok: true; value: Json; received?: number }
  | {
      ok: false;
      code: string;
      /** The wait the platform names; null: it names none. */
      retryAfterMs?: number | null;
      /** The field it blames. */
      field?: string;
    };

export interface Speaker {
  platform: AdsPlatform;
  /**
   * Throws for a request the platform would refuse as malformed, and for one that asks what `Heard`
   * cannot pass on (chosen fields, a state a list is narrowed to); a page size of its own is no such
   * thing. `asPage`: the request holds only the placeholder of a token, so the fake says whose token the
   * door would have put in.
   */
  hear(request: WireRequest, at: { asPage: string | null; now: string }): Heard;
  /** The platform's code when it refuses the request before it does anything, else null. */
  refusalOf?(heard: Heard): string | null;
  /**
   * The platform's own form of what happened. `value` is the operation's output type. A search by a
   * marker that the request does not carry is answered with all objects of the kind, archived ones too,
   * deleted ones never.
   */
  say(heard: Heard, result: SayResult): WireResponse;
  /** How often the platform counted each result, by `<conversionId> <key>`. */
  counted?(): ReadonlyMap<string, number>;
}

export interface AccountFacts {
  accountId: string;
  /** ISO 4217. */
  currency: string;
  /** Decimals of our own minor unit, not of the platform's. */
  digits: number;
  timeZone: string;
  /** The platform's own counter of what the account spent, also without a limit. It can start anew, and it is no figure to book by. */
  spentMinor?: number;
}

/**
 * What the platform knows and a request does not say. It is the look of the whole simulated platform,
 * with the objects of both tenants. Archived and deleted objects keep their owner. A member with `?`
 * need not be given; a speaker that needs a missing one throws and names it, unless the member says
 * what "left out" means.
 */
export interface SpeakerLook {
  account(id: string): AccountFacts | null;
  /** The account an object belongs to. */
  owner(objectId: string): AccountFacts | null;
  /** The Page of a lead form or an ad. */
  pageOf(objectId: string): string | null;
  /** Made by us, not by a person at the platform. */
  ours(objectId: string): boolean;
  /** UTC instant, ISO text. */
  now(): string;
  /** Whether an ad shows a video: its link then stands in another place. Left out: none does. */
  isVideo?(adId: string): boolean;
  /** The Pages of customers a business may use, and those it asked for and waits for: always all of them. */
  clientPages?(managerId: string): { granted: readonly string[]; asked: readonly string[] } | null;
}

/** Habits of a platform that a run switches on by name; one that is not there is off. */
export type SpeakerTraits = Readonly<Record<string, boolean>>;
