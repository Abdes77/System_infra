// A mistake of ours that must reach staff and stop nobody: one line with ids and codes. The counted alarm
// of Q41.1183 (`core/alarm.ts`, TADSS05d) takes this function's place.
import type { AdsPlatform } from '@erp/ads';

export interface MistakeAt {
  tenantId?: string;
  platform?: AdsPlatform;
  accountId?: string;
  changeId?: string;
  /** A code or name of ours, never a text from outside. */
  code?: string;
}

/** `error`: only its class is written, because its text may hold anything. Never throws. */
export function noteMistake(where: string, at: MistakeAt, error?: unknown): void {
  console.error('ads.our_mistake', {
    where,
    ...at,
    ...(error === undefined ? {} : { error: error instanceof Error ? error.name : typeof error }),
  });
}
