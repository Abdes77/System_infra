// What the reporting copy of a move's target has seen (`copy/reporting-copy.ts`, TS6DS06b). The copy
// is a stand-in: database `b` of target `multi` itself, through a URL with its own name. A real
// standby that is behind is in ../reporting.replica.test.ts.
import { createServer } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { type HostingState, setHosting } from '../../src/copy/hosting.ts';
import { type OpenCopySide, openCopySide } from '../../src/copy/open.ts';
import { reportingCopySees } from '../../src/copy/reporting-copy.ts';
import type { Env } from '../../src/env.ts';
import { endReportingPools, reportingStatement } from '../../src/tenant-db.ts';
import { createMultiTenant, multiEnv } from '../multi.ts';

const NAME = 'erp_reporting_ts6ds06b';
const VARIABLE = 'REPORTING_TENANT_DATABASE_URL_B';

let env: Env;
let side: OpenCopySide;
let lane: SqlRunner;
beforeAll(async () => {
  env = await multiEnv();
  side = await openCopySide('b', env, 1);
  lane = side.lanes[0] as SqlRunner;
});
afterAll(async () => {
  await endReportingPools();
  await side.close();
});

/** The environment with database `b` having the copy at `url`. */
const withCopy = (url: URL): Env => ({ ...env, [VARIABLE]: url.toString() });

/** The client's URL of a tenant database with this file's application name. */
function standIn(databaseId: 'main' | 'b' = 'b'): URL {
  const name = databaseId === 'b' ? '_B' : '';
  const url = new URL(env[`CLIENT_TENANT_DATABASE_URL${name}`] as string);
  url.searchParams.set('application_name', NAME);
  return url;
}

const newTenant = async (): Promise<string> => (await createMultiTenant(env, 'main')).tenantId;

/** How many connections to the stand-in are open. */
const connections = async (): Promise<number> => {
  const [row] = await lane.query<{ n: number }>(
    'select count(*)::int as n from pg_stat_activity where application_name = $1',
    [NAME],
  );
  return Number(row?.n);
};

describe('reportingCopySees', () => {
  it('none: the database has no copy, whatever another one has', async () => {
    const tenantId = await newTenant();
    expect(await reportingCopySees(tenantId, 'b', env)).toBe('none');
    const other = { ...env, REPORTING_TENANT_DATABASE_URL: standIn('main').toString() };
    expect(await reportingCopySees(tenantId, 'b', other)).toBe('none');
  });

  it.each<[HostingState | null, 'yes' | 'behind']>([
    ['incoming', 'yes'],
    ['moved', 'yes'],
    ['active', 'behind'],
    ['read_only', 'behind'],
    [null, 'behind'],
  ])('a copy with the state %s: %s, and its pool is ended', async (state, expected) => {
    const tenantId = await newTenant();
    if (state) await setHosting(lane, tenantId, state, state === 'moved' ? 'main' : null);
    expect(await reportingCopySees(tenantId, 'b', withCopy(standIn()))).toBe(expected);
    await expect.poll(connections).toBe(0);
  });

  it('a pool that was open before stays open', async () => {
    const tenantId = await newTenant();
    await setHosting(lane, tenantId, 'incoming');
    const copy = withCopy(standIn());
    await reportingStatement('b', copy, copy[VARIABLE] as string, 'select 1');
    expect(await reportingCopySees(tenantId, 'b', copy)).toBe('yes');
    expect(await connections()).toBe(1);
    await endReportingPools();
    await expect.poll(connections).toBe(0);
  });

  it('behind: an address of another database, although the tenant is refused there', async () => {
    const tenantId = await newTenant();
    await setHosting(lane, tenantId, 'incoming');
    expect(await reportingCopySees(tenantId, 'b', withCopy(standIn('main')))).toBe('behind');
  });

  it('behind: an address that refuses, one that accepts and stays silent, and no URL at all', async () => {
    const tenantId = await newTenant();
    await setHosting(lane, tenantId, 'incoming');
    let open = 0;
    const silent = createServer((socket) => {
      open += 1;
      socket.on('error', () => {}).on('close', () => (open -= 1));
      socket.resume();
    });
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    onTestFinished(() => void silent.close());
    const url = standIn();
    url.hostname = '127.0.0.1';
    url.port = String((silent.address() as { port: number }).port);
    expect(await reportingCopySees(tenantId, 'b', withCopy(url))).toBe('behind');
    await expect.poll(() => open).toBe(0);

    await new Promise((resolve) => silent.close(resolve));
    expect(await reportingCopySees(tenantId, 'b', withCopy(url))).toBe('behind');
    const noUrl = { ...env, [VARIABLE]: 'not a url' };
    expect(await reportingCopySees(tenantId, 'b', noUrl)).toBe('behind');
  });
});
