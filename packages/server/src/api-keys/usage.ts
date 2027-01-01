// What the calls of an API key add (docs/design/part-09.md 2.12): the month's quota of the tenant,
// and one call per request in `platform.api_key_hours`, by key and UTC hour, with the addresses
// they came from, so the use of a leaked key is seen.
//
// The hourly writes go through the lanes of `../usage.ts`, one lane per tenant and key: at most one
// write of a key is in flight, whatever the addresses, and what ends meanwhile is summed into the
// next batch. Calls of one key at the same moment would otherwise queue on its one row while
// holding the platform connections every tenant shares.
import { platformApi } from '@erp/db';
import { defineQuota } from '../limits/quota.ts';
import { coalescedWrites, type LaneBatch } from '../usage.ts';

/** The calls by API key a tenant may make in a UTC calendar month. */
export const API_CALLS_MONTH = defineQuota({
  key: 'api.calls_month',
  metric: 'api_key_calls',
  period: 'month',
});

/** The addresses one batch keeps, as many as a row holds; further calls count without one. */
const MAX_ADDRESSES = 5;

/** One answered request of an API key. */
export interface KeyUse {
  tenantId: string;
  keyId: string;
  /** The status it was answered with; from 500 on it counts as an error too. */
  status: number;
  /** The caller's address (`clientIp`), null when there is none. */
  address: string | null;
  /** When it ended; default now. */
  at?: Date;
}

/** The calls of one key in one hour from one address (null: none kept). */
interface HourSum {
  tenantId: string;
  keyId: string;
  hour: Date;
  address: string | null;
  calls: number;
  errors: number;
}

const hourOf = (at: Date): Date => {
  const hour = new Date(at);
  hour.setUTCMinutes(0, 0, 0);
  return hour;
};

/** The sums of one coming batch of a key; its writes go one after another, for they share a row. */
function keyUseBatch(): LaneBatch<KeyUse> {
  const sums = new Map<string, HourSum>();
  const addresses = new Set<string>();
  return {
    add({ tenantId, keyId, status, address, at = new Date() }) {
      if (address !== null && addresses.size < MAX_ADDRESSES) addresses.add(address);
      const kept = address !== null && addresses.has(address) ? address : null;
      const hour = hourOf(at);
      const key = JSON.stringify([hour.getTime(), kept]);
      const sum = sums.get(key) ?? { tenantId, keyId, hour, address: kept, calls: 0, errors: 0 };
      sum.calls += 1;
      if (status >= 500) sum.errors += 1;
      sums.set(key, sum);
    },
    async write() {
      for (const s of sums.values()) {
        await platformApi().api_key_usage_add(
          s.tenantId,
          s.keyId,
          s.hour,
          s.calls,
          s.errors,
          s.address,
        );
      }
    },
  };
}

const writeKeyUse = coalescedWrites(keyUseBatch);

/**
 * Adds one answered request to the hour of its key; resolves once the batch that holds it was
 * written. Never rejects: a failed write is logged, and what the batch had not written is dropped.
 */
export async function noteKeyUse(use: KeyUse): Promise<void> {
  await writeKeyUse(`${use.tenantId}|${use.keyId}`, use);
}
