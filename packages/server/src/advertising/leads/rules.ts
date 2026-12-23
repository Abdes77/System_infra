// What differs between the platforms that have lead forms (autobuild/SPEC.md Q41.1601). This is
// the one place of the folder that names a platform in a condition: every other file asks this
// table. `rules.test.ts` reads the folder and fails for a comparison or `case` anywhere else.
// `pollMinutes` of a platform's binding wins over the table's when it is higher.
import { instant } from './time.ts';

/** One row per difference; every platform answers each of them. */
export interface LeadRule {
  /** What a lead belongs to (Q41.1622): the Page, or the account. */
  readonly scope: 'page' | 'account';
  /** What one read covers: one form, or the account. */
  readonly readBy: 'form' | 'account';
  /** The lead's key is its id and its time, not its id alone. */
  readonly keyWithAt: boolean;
  /**
   * How `from` of a read works: the creation time, a day of the account's zone, the submission
   * time, or a filter in the wire over a file that holds all. The first two include the value.
   */
  readonly fromIs: 'instant' | 'day' | 'submission' | 'filter';
  /** How far a read reaches back over the one before. */
  readonly overlapMinutes: number;
  /** How long the platform keeps a lead. */
  readonly keptDays: number;
  /** False where `keptDays` is unconfirmed or assumed. */
  readonly keptConfirmed: boolean;
  /**
   * What the cursor that was asked with means when it comes back: an error, or "not ready" (wait
   * 5 seconds or more); null where nothing is said.
   */
  readonly sameCursor: 'error' | 'wait' | null;
  /** After an error in a read: go on at the cursor, or start again with `cursor: null`. */
  readonly afterError: 'resume' | 'restart';
  readonly pollMinutes: number;
  /** What a bell is subscribed for; null where there is none. */
  readonly bell: 'page' | 'form' | null;
  /** The ids of the bell are those of the list; false when unconfirmed, null without a bell. */
  readonly bellIdsEqual: boolean | null;
  /** Leads are asked with the Page's token: one request for it, then one for the page of leads. */
  readonly pageToken: boolean;
  /** How forms are made: by API, by API but without the question `message`, or by hand. */
  readonly formsBy: 'api' | 'api_without_message' | 'hand';
  /**
   * The name of the click id in a landing address. The wire hands over the one of a lead without a
   * name, and an origin keeps both alike.
   */
  readonly clickIdName: string;
}

export type LeadRulePlatform = 'meta' | 'google' | 'linkedin' | 'tiktok';

export const LEAD_RULES: Readonly<Record<LeadRulePlatform, LeadRule>> = Object.freeze({
  meta: Object.freeze<LeadRule>({
    scope: 'page',
    readBy: 'form',
    keyWithAt: false,
    fromIs: 'instant',
    overlapMinutes: 60,
    keptDays: 90,
    keptConfirmed: false,
    sameCursor: 'error',
    afterError: 'resume',
    pollMinutes: 5,
    bell: 'page',
    bellIdsEqual: true,
    pageToken: true,
    formsBy: 'api',
    clickIdName: 'fbclid',
  }),
  google: Object.freeze<LeadRule>({
    scope: 'account',
    readBy: 'account',
    keyWithAt: false,
    fromIs: 'day',
    overlapMinutes: 24 * 60,
    keptDays: 60,
    keptConfirmed: true,
    sameCursor: null,
    afterError: 'resume',
    pollMinutes: 5,
    bell: 'form',
    bellIdsEqual: false,
    pageToken: false,
    formsBy: 'api_without_message',
    clickIdName: 'gclid',
  }),
  linkedin: Object.freeze<LeadRule>({
    scope: 'account',
    readBy: 'account',
    keyWithAt: true,
    fromIs: 'submission',
    overlapMinutes: 60,
    keptDays: 90,
    keptConfirmed: false,
    sameCursor: null,
    afterError: 'resume',
    pollMinutes: 10,
    bell: null,
    bellIdsEqual: null,
    pageToken: false,
    formsBy: 'api',
    clickIdName: 'li_fat_id',
  }),
  tiktok: Object.freeze<LeadRule>({
    scope: 'account',
    readBy: 'form',
    keyWithAt: false,
    fromIs: 'filter',
    overlapMinutes: 60,
    keptDays: 90,
    keptConfirmed: false,
    sameCursor: 'wait',
    afterError: 'restart',
    pollMinutes: 10,
    bell: null,
    bellIdsEqual: null,
    pageToken: false,
    formsBy: 'hand',
    clickIdName: 'ttclid',
  }),
});

/** The platforms whose bell is received. */
export const HOOKED: readonly LeadRulePlatform[] = Object.freeze(['meta', 'google']);

/** The row of a platform; null for a platform without lead forms (Microsoft, Amazon). */
export function leadRule(platform: string): LeadRule | null {
  return Object.hasOwn(LEAD_RULES, platform) ? LEAD_RULES[platform as LeadRulePlatform] : null;
}

/**
 * What tells two submissions under one lead id apart: the lead's time in milliseconds where the
 * id alone is no key, else the empty text. `at` is ISO text in UTC.
 */
export function submissionKey(platform: string, at: string): string {
  if (!leadRule(platform)?.keyWithAt) return '';
  // Two submissions must never share a key, so a time that cannot be read is an error and no key.
  return String(instant(at));
}
