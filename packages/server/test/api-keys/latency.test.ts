// KC9 of the public API (docs/design/part-09.md section 9; step T09AS08): the time a request with an
// API key takes over the same request with a session. `records.list` over the same 25 deals, on one
// app, the two kinds in turn and one call at a time; each kind goes first in every second pair.
//   - With `ERP_KC9=1`: 500 calls of each kind; prints `KC9 p95 key=<ms> session=<ms> extra=<ms>
//     n=500`; the extra at p95 is at most 15 ms.
//   - Without it (`pnpm verify`, beside the whole suite): 20 calls of each kind that answer, untimed.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type TestApp, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { keyFor, v1Request } from './support.ts';

/** KC9's target: what a key may add to the 95th percentile, in milliseconds. */
const EXTRA_MAX_MS = 15;
const DEALS = 25;
/** Calls of each kind before the clock counts: pools, caches and compiled code. */
const WARM_UP = 20;
const LIST = { typeId: DEAL };

let ws: Workspace;
let key: string;
let app: TestApp;

const keyRequest = (): Request => v1Request(ws.host, key, 'records/list', LIST);
const sessionRequest = (): Request =>
  new Request(`https://${ws.host}/api/rpc/records/list`, {
    method: 'POST',
    headers: {
      origin: `https://${ws.host}`,
      'content-type': 'application/json',
      cookie: ws.members.admin.session.cookie,
    },
    body: JSON.stringify({ json: LIST }),
  });

/** One call to its last byte: the milliseconds it took and the rows it answered. */
async function call(request: Request): Promise<{ ms: number; rows: number }> {
  const started = performance.now();
  const res = await app.fetch(request);
  const text = await res.text();
  const ms = performance.now() - started;
  expect(res.status, text).toBe(200);
  const body = JSON.parse(text) as { rows?: unknown[]; json?: { rows: unknown[] } };
  return { ms, rows: (body.json ?? body).rows?.length ?? 0 };
}

/** `n` calls of each kind in turn; every one answers the 25 deals. */
async function measure(n: number): Promise<{ key: number[]; session: number[] }> {
  const times = { key: [] as number[], session: [] as number[] };
  const kinds = { key: keyRequest, session: sessionRequest };
  for (let i = 0; i < n; i += 1) {
    for (const kind of i % 2 === 0
      ? (['key', 'session'] as const)
      : (['session', 'key'] as const)) {
      const { ms, rows } = await call(kinds[kind]());
      expect(rows, kind).toBe(DEALS);
      times[kind].push(ms);
    }
  }
  return times;
}

/** The value at fraction `p` of the sorted list (nearest rank). */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(p * sorted.length)) - 1] as number;
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'api.keys': true });
  // Room for every call in one minute, so no call also counts and logs a limit.
  await withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid`, [
      ws.tenantId,
      JSON.stringify({ 'rate.tenant': 100_000, 'rate.user': 100_000, 'rate.key': 100_000 }),
    ]),
  );
  key = (await keyFor(ws, ROLE_IDS.admin)).key;
  app = testApp();
  const client = app.as(ws.members.admin.session, ws.host);
  for (let i = 0; i < DEALS; i += 1) {
    const values = { [NAME]: `Deal ${i + 1}`, [STAGE]: 'lead' };
    const made = await client.call('records.create', { typeId: DEAL, values });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
  }
}, 120_000);

describe('KC9: a request with a key beside the same request with a session', () => {
  it.runIf(process.env.ERP_KC9 !== '1')(
    'smoke: 20 calls of each kind answer',
    async () => {
      const times = await measure(20);
      expect([times.key.length, times.session.length]).toEqual([20, 20]);
    },
    60_000,
  );

  it.runIf(process.env.ERP_KC9 === '1')(
    'measured (ERP_KC9=1): the extra at p95 over 500 calls is at most 15 ms',
    async () => {
      await measure(WARM_UP);
      const times = await measure(500);
      const p95 = { key: percentile(times.key, 0.95), session: percentile(times.session, 0.95) };
      const extra = p95.key - p95.session;
      process.stdout.write(
        `KC9 p95 key=${p95.key.toFixed(1)} session=${p95.session.toFixed(1)} ` +
          `extra=${extra.toFixed(1)} n=${times.key.length}\n`,
      );
      expect(times.key).toHaveLength(500);
      expect(times.session).toHaveLength(500);
      expect(extra).toBeLessThanOrEqual(EXTRA_MAX_MS);
    },
    60_000,
  );
});
