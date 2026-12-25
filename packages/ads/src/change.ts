// The changes to an account (design 14.5; Q41.107), and the two names that keep a repeat from making a
// thing twice: a change's key and a created object's marker. Both are hashes of what they stand for.
import { hashHex } from './hash.ts';
import type { AdsPlatform, PlanAd, PlanAdGroup, PlanCampaign, PlanLeadForm } from './model.ts';

export interface LiveObject {
  id: string;
  accountId: string;
  platform: AdsPlatform;
  kind: 'campaign' | 'ad_group' | 'ad' | 'keyword' | 'lead_form';
  externalId: string;
  parentId: string | null;
  /** Made by the automation. */
  ours: boolean;
  marker: string | null;
  planId: string | null;
  planKey: string | null;
  status: 'active' | 'paused' | 'removed';
  review: 'pending' | 'approved' | 'limited' | 'rejected' | 'unknown';
  /** Who paused it last; null when it never was. */
  pausedBy: 'plan' | 'policy' | 'staff' | 'safety' | 'platform' | null;
  dailyMinor: number | null;
  endDay: string | null;
}

export type ChangeAction =
  | {
      kind: 'create_campaign';
      planKey: string;
      marker: string;
      endDay: string;
      campaign: Omit<PlanCampaign, 'adGroups'>;
    }
  | {
      kind: 'create_ad_group';
      planKey: string;
      marker: string;
      parentKey: string;
      endDay: string;
      group: Omit<PlanAdGroup, 'keywords' | 'ads'>;
    }
  | { kind: 'create_ad'; planKey: string; marker: string; parentKey: string; ad: PlanAd }
  | { kind: 'create_lead_form'; planKey: string; marker: string; form: PlanLeadForm }
  | { kind: 'create_keywords'; parentKey: string; keywords: PlanAdGroup['keywords'] }
  | { kind: 'add_negative_keywords'; objectId: string; texts: string[] }
  /** `objectId` null: the object is created by an earlier change of the same list, named by `planKey`. */
  | {
      kind: 'set_status';
      objectId: string | null;
      planKey: string | null;
      status: 'active' | 'paused' | 'removed';
    }
  | { kind: 'set_budget'; objectId: string; fromMinor: number; toMinor: number }
  | { kind: 'set_end_day'; objectId: string; fromDay: string | null; toDay: string }
  | { kind: 'set_bid'; objectId: string; bid: PlanCampaign['bid'] }
  | { kind: 'set_account_cap'; moreMinor: number };

export type ChangeBasis =
  | { kind: 'plan'; planId: string; version: number }
  | { kind: 'policy'; policyKey: string; policyVersion: number; day: string }
  | { kind: 'staff'; requestId: string }
  | { kind: 'undo'; changeId: string }
  | { kind: 'test'; testId: string }
  /** The runner's own daily work: end days, caps, resuming. */
  | { kind: 'runner'; day: string }
  /** The stop switch and the watchdog. Only lowering actions. */
  | {
      kind: 'safety';
      cause: 'stopped' | 'limit' | 'total' | 'funds' | 'blind' | 'changed_outside';
      at: string;
    };

export interface Change {
  /** changeKey(accountId, basis, action). */
  key: string;
  accountId: string;
  platform: AdsPlatform;
  action: ChangeAction;
  basis: ChangeBasis;
  /** A text code and the figures behind it. */
  reason: { code: string; figures: Readonly<Record<string, string | number>> };
}

type Keyword = PlanAdGroup['keywords'][number];

/**
 * The path of an object of a plan, its `planKey`: `c1`, `c1/g1`, `c1/g1/a1`, and for a keyword
 * `c1/g1/<match>:<text>`. A lead form's is its key alone. Keys have no `/` and no `:`, so two objects
 * of one kind never share a path. Internal.
 */
export function planPath(key: string, groupKey?: string, last?: string | Keyword): string {
  const leaf = typeof last === 'object' ? `${last.match}:${last.text}` : last;
  return [key, groupKey, leaf].filter((step) => step !== undefined).join('/');
}

/** The `contentHash` of an ad's marker: a new text is a new ad (A7). Internal. */
export function adContentHash(ad: PlanAd): string {
  return hashHex(ad);
}

/** By code unit, never by locale: the order must be the same on every machine. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * What of an action its key is made of. Of a create only what names the object: the content may
 * differ in a new version of the plan, and the object must still not be made again.
 */
function hashedAction(action: ChangeAction): unknown {
  switch (action.kind) {
    case 'create_campaign':
    case 'create_lead_form':
      return { kind: action.kind, planKey: action.planKey, marker: action.marker };
    case 'create_ad_group':
    case 'create_ad':
      return {
        kind: action.kind,
        planKey: action.planKey,
        parentKey: action.parentKey,
        marker: action.marker,
      };
    case 'create_keywords':
      return {
        kind: action.kind,
        parentKey: action.parentKey,
        keywords: action.keywords
          .map(({ text, match }) => ({ text, match }))
          .sort((a, b) => compare(a.match, b.match) || compare(a.text, b.text)),
      };
    default:
      return action;
  }
}

/** 64 hex characters: SHA-256 of canonicalJson([1, accountId, basisId, action]). */
export function changeKey(accountId: string, basis: ChangeBasis, action: ChangeAction): string {
  // Without the version: a create of the next version of the plan is the same create.
  const basisId =
    basis.kind === 'plan' && action.kind.startsWith('create_') ? ['plan', basis.planId] : basis;
  return hashHex([1, accountId, basisId, hashedAction(action)]);
}

/** RFC 4648, section 6, in lower case. */
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';

/** 12 characters of a-z2-7: SHA-256 of canonicalJson([1, accountId, planId, path, contentHash]). */
export function objectMarker(
  accountId: string,
  planId: string,
  path: string,
  contentHash: string | null,
): string {
  // The first 8 bytes are 64 bits; 12 characters of 5 bits are the first 60 of them.
  const bits = BigInt(`0x${hashHex([1, accountId, planId, path, contentHash]).slice(0, 16)}`);
  let marker = '';
  for (let shift = 59n; shift >= 4n; shift -= 5n) marker += BASE32[Number((bits >> shift) & 31n)];
  return marker;
}
