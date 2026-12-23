// The connections of a move (`copy/open.ts`, TS6DS06b): a lane is one backend for its whole life,
// and no error of opening one holds a URL or a password. In databases of its own, because the cases
// end backends and count them.
import { setTimeout as delay } from 'node:timers/promises';
import { inspect } from 'node:util';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { type OpenCopySide, openCopySide } from '../../src/copy/open.ts';
import { readTenant, writeTenant } from '../../src/copy/session.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { newTenantId } from '../../src/testing.ts';
import { insertRow, scratchMulti } from './kit.ts';

const multi = scratchMulti('open');

async function open(databaseId: string, lanes?: number): Promise<OpenCopySide> {
  const side = await openCopySide(databaseId, multi.env, lanes);
  onTestFinished(() => side.close());
  return side;
}

const pidOf = async (lane: SqlRunner): Promise<number> => {
  const [row] = await lane.query<{ pid: number }>('select pg_backend_pid() as pid');
  return row?.pid as number;
};

/** The migrator's backends in database `b`, as the local superuser sees them. */
const backends = (): number[] =>
  multi.b
    .psql(
      `select pid from pg_stat_activity
        where datname = current_database() and usename = 'erp_migrator' order by pid`,
    )
    .split('\n')
    .filter(Boolean)
    .map(Number);

/** Ends a backend, waits until it is gone, and gives the driver a moment to notice. */
async function endBackend(pid: number): Promise<void> {
  expect(multi.b.psql(`select pg_terminate_backend(${pid}, 5000)`)).toBe('t');
  await delay(100);
}

describe('openCopySide', () => {
  it('opens four backends of the migrator in the database of that id, and close ends them', async () => {
    const side = await openCopySide('b', multi.env);
    expect(side).toMatchObject({ databaseId: 'b' });
    const seen = await Promise.all(
      side.lanes.map(async (lane) => {
        const [row] = await lane.query<{ pid: number; who: string; own: string }>(
          `select pg_backend_pid() as pid, current_user::text as who,
                  (select value from hosting.settings where key = 'database_id') as own`,
        );
        return row;
      }),
    );
    expect(seen.map((row) => [row?.who, row?.own])).toEqual(Array(4).fill(['erp_migrator', 'b']));
    expect(seen.map((row) => row?.pid).sort((x, y) => Number(x) - Number(y))).toEqual(backends());
    await side.close();
    await expect.poll(backends).toEqual([]);
    await expect(side.lanes[0]?.query('select 1')).rejects.toThrow();
  });

  it('refuses a pooler, an unknown id, a text that is no URL and no lanes, and opens nothing', async () => {
    const at = (url: string): Env => ({ ...multi.env, MIGRATOR_TENANT_DATABASE_URL_B: url });
    const secret = 'Hidden_7c1';
    const failure = async (env: Env, id = 'b', lanes?: number): Promise<string> => {
      const error = await openCopySide(id, env, lanes).then(
        () => 'opened',
        (reason: unknown) => reason,
      );
      return inspect(error, { showHidden: true, depth: 9 });
    };
    const url = new URL(multi.env.MIGRATOR_TENANT_DATABASE_URL_B as string);
    url.password = secret;
    const wrong = await failure(at(url.toString()));
    expect(wrong).toContain('28P01');
    url.hostname = 'db-pooler.example.com';
    const pooler = await failure(at(url.toString()));
    expect(pooler).toContain('PoolerUrlError');
    const noUrl = await failure(at(`postgres://x:${secret}@[`));
    expect(noUrl).toContain('not a valid URL');
    for (const text of [wrong, pooler, noUrl]) {
      expect(text).not.toContain(secret);
      expect(text).not.toMatch(/postgres(ql)?:\/\//);
    }
    expect(await failure(multi.env, 'nowhere')).toContain('UnknownDatabaseError');
    expect(await failure(multi.env, 'b', 0)).toContain('at least one lane');
    await expect.poll(backends).toEqual([]);
  });
});

describe('a lane whose backend is ended inside writeTenant', () => {
  const LAST_CHECK = /^select current_setting\('app\.tenant_id'/;

  it.each([
    ['before the last check', (text: string) => LAST_CHECK.test(text)],
    ['between the last check and the commit', (text: string) => text === 'commit'],
  ])('%s: it rejects, and nothing runs on a new backend', async (_when, isMoment) => {
    const side = await open('b', 2);
    const [lane, other] = side.lanes as [SqlRunner, SqlRunner];
    const pid = await pidOf(lane);
    const before = backends();
    expect(before).toContain(pid);
    const sent: string[] = [];
    const cut: SqlRunner = {
      async query(text, params) {
        if (isMoment(text)) await endBackend(pid);
        sent.push(text);
        return lane.query(text, params);
      },
    };
    const tenantId = newTenantId();
    const written = writeTenant(cut, tenantId, (tx) =>
      insertRow(tx, 'tenant.user_roles', {
        tenant_id: tenantId,
        user_id: newId(),
        role_id: newId(),
      }),
    );
    await expect(written).rejects.toMatchObject({ code: 'CONNECTION_CLOSED' });
    expect(sent.filter(isMoment)).toHaveLength(1);

    // The lane stays closed; the other one goes on; no backend came in the place of the lost one.
    await expect(lane.query('select 1')).rejects.toMatchObject({ code: 'CONNECTION_CLOSED' });
    await expect(writeTenant(lane, tenantId, async () => {})).rejects.toThrow();
    const rows = await readTenant(other, tenantId, (tx) =>
      tx.query('select 1 from tenant.user_roles'),
    );
    expect(rows).toEqual([]);
    expect(backends()).toEqual(before.filter((one) => one !== pid));
  });
});
