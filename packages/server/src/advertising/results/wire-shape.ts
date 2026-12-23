/**
 * The words of the wire that results use, word for word from the frozen contract of the five wires
 * (autobuild/specs/part-41/wire.ts.txt). The real file comes with the transport; this one then becomes a re-export of it.
 */

export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

export type WireErrorClass =
  | 'auth' // the token is not valid: sign in again
  | 'permission' // signed in, but not allowed here (also: our app lacks access)
  | 'rate' // too many calls: wait and repeat
  | 'quota' // the day's or account's quota is used up
  | 'policy' // the platform's advertising rules
  | 'billing' // no way to pay, or the account is held for payment
  | 'invalid' // our input is wrong
  | 'notFound'
  | 'conflict' // it exists already, or changed meanwhile
  | 'transient' // the platform's fault: may work later
  | 'unknown';

export interface WireError {
  class: WireErrorClass;
  /** The vendor's code as text, at most 100 characters. */
  code: string;
  /** The vendor's message, at most 1 000 characters, control characters removed. */
  message: string;
  retryAfterMs: number | null;
  /** The field or object it names, or null. */
  field: string | null;
  /** 'not_applied' only when the platform certainly did nothing; else 'unknown'. */
  outcome: 'not_applied' | 'unknown';
}

export interface WireResult {
  /** Our event key; goes into the platform's own field against duplicates. */
  key: string;
  kind: 'qualified' | 'won' | 'lost';
  at: string;
  valueMinor: number | null;
  currency: string | null;
  clickIds: Partial<
    Record<'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'msclkid' | 'ttclid' | 'li_fat_id', string>
  >;
  platformLeadId: string | null;
  /** Plain. The wire normalises and hashes them as its platform asks; plain text never leaves. */
  email: string | null;
  phone: string | null;
  consent: 'granted' | 'unknown';
}

export interface SendResultsInput {
  conversionId: string;
  results: WireResult[];
}

/** One entry per input result, same order. */
export type SendResultsOutput = { key: string; error: WireError | null }[];

/** The platforms a result can go to. */
export type ResultPlatform = Exclude<AdsPlatform, 'amazon'>;

/** The kinds this folder makes; the wire also knows `lost`, which is never sent. */
export type ResultKind = 'qualified' | 'won';
