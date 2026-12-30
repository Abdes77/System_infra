// A mistake of ours that must reach staff and stop nobody: a line that says where, with ids and codes, and
// the alarm `our_mistake` that counts it for the tenant (Q41.1183).
import type { AdsPlatform } from '@erp/ads';
import { adsAlarm, errorName } from './alarm.ts';

export interface MistakeAt {
  tenantId?: string;
  platform?: AdsPlatform;
  accountId?: string;
  changeId?: string;
  /** A code or name of ours, never a text from outside. */
  code?: string;
}

/**
 * The line alone, for a place where no alarm can be raised: inside a transaction, or where no tenant is
 * known to count it for. `error`: only its class is written. Never throws.
 */
export function mistakeLine(where: string, at: MistakeAt, error?: unknown): void {
  console.error('ads.our_mistake', {
    where,
    ...at,
    ...(error === undefined ? {} : { error: errorName(error) }),
  });
}

/** The line, and the alarm: each call counts once. Never throws, and never inside a transaction (`adsAlarm`). */
export async function noteMistake(
  where: string,
  at: MistakeAt & { tenantId: string },
  error?: unknown,
): Promise<void> {
  mistakeLine(where, at, error);
  const { code: _, ...ids } = at;
  await adsAlarm('our_mistake', ids);
}
