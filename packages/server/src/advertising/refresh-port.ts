// The request for a fresh text of a tired ad (Q41.1319). The block below is one text with TADA's
// spec (Q41.1426): TADA registers the writer, the rule asks for it. No writer: the rule says so.
import type { Actor, TenantDb } from '@erp/db';

export interface AdRefresh {
  planId: string;
  campaignKey: string;
  adGroupKey: string;
  adKey: string;
  day: string;
}
export type RefreshAd = (
  db: TenantDb,
  actor: Actor,
  input: AdRefresh,
) => Promise<'asked' | 'open_already'>;

let refresher: RefreshAd | null = null;

export function registerAdRefresher(fn: RefreshAd): void {
  refresher = fn;
}

export function adRefresher(): RefreshAd | null {
  return refresher;
}
