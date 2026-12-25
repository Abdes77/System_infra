// What a speaker is (Q41.1503): it hears a real request of a wire and answers in the platform's own form,
// so that the wire can run against a simulated platform. Types only, for all five bindings: no second
// copy anywhere. A speaker takes nothing but types from its wire's package (Q41.1504).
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

/** One request, understood. Ids and values are the platform's own. */
export interface Heard {
  /** A name of the wire's operations, `manager.<name>`, or `<object>.<name>` for one beside the wire. */
  operation: string;
  accountId: string | null;
  managerId: string | null;
  /** The Page whose token the request carries (Meta), else null. */
  asPage: string | null;
  objectIds: readonly string[];
  /** Read back from the request alone. A member that is not there is unknown: not null and not "none". */
  input: Json;
  /** ISO code that stands beside an amount of the request. Left out: the speaker does not say. */
  currency?: string;
  /** UTC instant at which a new campaign or ad group begins, where the request names an exact time. */
  startAt?: string;
}

export type SayResult =
  /** `received`: how many results the platform counted in the whole request (sendResults). */
  { ok: true; value: Json; received?: number } | { ok: false; code: string };

export interface Speaker {
  platform: AdsPlatform;
  /**
   * Throws for a request the platform would refuse as malformed. `asPage`: the request holds only the
   * placeholder of a token, so the fake says whose token the door would have put in.
   */
  hear(request: WireRequest, at: { asPage: string | null; now: string }): Heard;
  /** The platform's code when it refuses the request before it does anything, else null. */
  refusalOf?(heard: Heard): string | null;
  /** The platform's own form of what happened. `value` is the operation's output type. */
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
}

/** What the platform knows and a request does not say. Archived and deleted objects keep their owner. */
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
}

/** Habits of a platform that a run switches on by name; one that is not there is off. */
export type SpeakerTraits = Readonly<Record<string, boolean>>;
