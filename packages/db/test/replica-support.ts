// Helper of the suites `pnpm test:replica` runs on the real standby (tools/db/replica.mjs).
import postgres from 'postgres';
import type { Row } from '../src/contract.ts';
import { reportingState } from '../src/index.ts';
import { LOCAL_SUPERUSER, setReportingProbeForTests } from '../src/testing.ts';

/** How long `caughtUp` waits for the standby. */
export const CATCH_UP_MS = 30_000;

/** Polls `reportingState('main')` (a fresh check each time) until usable with lag 0. */
export async function caughtUp(): Promise<void> {
  const deadline = Date.now() + CATCH_UP_MS;
  let last: Awaited<ReturnType<typeof reportingState>> | undefined;
  while (Date.now() < deadline) {
    setReportingProbeForTests(null);
    last = await reportingState('main');
    if (last.usable && last.lagSeconds === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`the standby did not catch up within 30 s: ${JSON.stringify(last)}`);
}

/** The standby's URL, set by `pnpm test:replica`; never printed. */
export function standbyUrl(): string {
  const value = process.env.REPORTING_TENANT_DATABASE_URL;
  if (!value) throw new Error('REPORTING_TENANT_DATABASE_URL is not set: run pnpm test:replica');
  return value;
}

/**
 * One statement on the standby itself as the local superuser of `pnpm db:setup` (the standby's URL
 * with that user, built at run time): only it may pause and resume the standby's replay.
 */
export async function onStandby<R extends Row = Row>(text: string): Promise<R[]> {
  const url = new URL(standbyUrl());
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const rows = await sql.unsafe(text);
    return rows.map((row) => ({ ...row })) as unknown as R[];
  } finally {
    await sql.end({ timeout: 5 });
  }
}
