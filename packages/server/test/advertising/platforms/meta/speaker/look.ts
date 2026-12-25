// What the speaker of Meta may look up, and the shape of its parts.
import type { WireResponse } from '@erp/ads-wire-meta';
import type { Parts } from './request.ts';
import type { Heard, Json } from './types.ts';

export interface Money {
  accountId: string;
  /** ISO 4217. */
  currency: string;
  /** Decimals of our own minor unit, not of Meta's. */
  digits: number;
  timeZone: string;
}

/** A request that names only a campaign says neither currency nor zone: Meta knows them, so this does. */
export interface Look {
  account(id: string): Money | null;
  /** The account that a campaign, an ad set or an ad belongs to. */
  owner(objectId: string): Money | null;
  /** The Page of a lead form or an ad. */
  pageOf(objectId: string): string | null;
  /** Whether an ad shows a video: its link then stands in another place. Left out: none does. */
  isVideo?(adId: string): boolean;
  /** The Pages of customers a business may use, and those it asked for and waits for. All of them:
   *  `identityState` does not say which one it is asked about. Only the operations of our business need it. */
  clientPages?(managerId: string): { granted: readonly string[]; asked: readonly string[] } | null;
  /** Under which id the fields our app gets stand when a Page is asked for its apps: Meta's pages show
   *  both. `other_apps` and `no_app`: ours is not there at all. Left out: the app's own. */
  subscribedAs?(pageId: string): 'app' | 'page' | 'other_apps' | 'no_app';
}

export type Understood = Omit<Heard, 'asPage'>;
/** null: this request is none of mine. Throws when it is mine and Meta would refuse it. */
export type Hearer = (parts: Parts, look: Look) => Understood | null;
/** The answer of one operation that went well. */
export type Sayer = (heard: Heard, value: Json, look: Look) => WireResponse;

/** Without the account an amount has no unit and a day no zone, so nothing can be heard at all. */
export function known(money: Money | null, id: string): Money {
  if (!money) throw new Error(`nobody knows the account of ${id}`);
  return money;
}
