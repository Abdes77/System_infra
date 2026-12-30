// The two transactions of a tenant move (docs/design/part-30.md 2.19, 5.4 case 2): what is set
// inside them, that nothing stays set after them, and that neither reaches another tenant.
import { describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { readTenant, writeTenant } from '../../src/copy/session.ts';
import { newId } from '../../src/id.ts';
import { newTenantId } from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import { copyPair, insertRow } from './kit.ts';

const pair = copyPair('session');

const SETTINGS = `
  select current_setting('app.tenant_id', true) as tenant,
         current_setting('TimeZone') as timezone, current_setting('DateStyle') as datestyle,
         current_setting('IntervalStyle') as intervalstyle,
         current_setting('extra_float_digits') as digits,
         current_setting('session_replication_role') as role,
         current_setting('transaction_read_only') as read_only`;
const settings = async (c: SqlRunner) => (await c.query(SETTINGS))[0];

const userRole = (tenantId: string) => ({
  tenant_id: tenantId,
  user_id: newId(),
  role_id: newId(),
});
const rolesOf = (lane: SqlRunner, tenantId: string): Promise<number> =>
  readTenant(lane, tenantId, async (tx) => {
    const [row] = await tx.query<{ n: number }>('select count(*)::int as n from tenant.user_roles');
    return Number(row?.n);
  });
const addRole = (tx: SqlRunner, tenantId: string): Promise<void> =>
  insertRow(tx, 'tenant.user_roles', userRole(tenantId));

/** `idle`, or `idle in transaction…`, of a lane at rest, as another lane sees it. */
async function stateOf(lane: SqlRunner): Promise<unknown> {
  const [me] = await lane.query('select pg_backend_pid() as pid');
  const watcher = pair.source.lanes[3] as SqlRunner;
  const [row] = await watcher.query('select state from pg_stat_activity where pid = $1::int', [
    me?.pid,
  ]);
  return row?.state;
}

/** A transaction of the tenant without replica mode, always rolled back. */
async function plain(lane: SqlRunner, tenantId: string, fn: () => Promise<void>): Promise<void> {
  await lane.query('begin');
  try {
    await lane.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await fn();
  } finally {
    await lane.query('rollback');
  }
}

/** A stand-in lane that records what it is sent; `answer` may throw for a statement. */
function recorder(answer: (text: string) => void = () => {}) {
  const sent: string[] = [];
  let tenant: unknown;
  const lane: SqlRunner = {
    async query(text, params) {
      sent.push(text);
      if (params?.[0]) tenant = params[0];
      answer(text);
      return [{ tenant }] as never;
    },
  };
  return { lane, sent };
}

describe('the rights of the roles', () => {
  it('only the migrator may set replica mode and sees what other roles do', async () => {
    const rows = await pair.source.lane.query(
      `select rolname::text as role,
              has_parameter_privilege(oid, 'session_replication_role', 'SET') as replica,
              pg_has_role(oid, 'pg_read_all_stats', 'USAGE')
                or pg_has_role(oid, 'pg_read_all_stats', 'MEMBER') as stats
         from pg_roles
        where rolname in ('erp_migrator', 'erp_client', 'erp_admin', 'erp_dispatch') order by 1`,
    );
    expect(rows).toEqual([
      { role: 'erp_admin', replica: false, stats: false },
      { role: 'erp_client', replica: false, stats: false },
      { role: 'erp_dispatch', replica: false, stats: false },
      { role: 'erp_migrator', replica: true, stats: true },
    ]);
  });
});

describe('the settings', () => {
  it('hold inside both kinds of transaction, and the lane has its own again after them', async () => {
    const lane = pair.source.lanes[1] as SqlRunner;
    const tenantId = newTenantId();
    await lane.query(`select set_config('TimeZone', 'Asia/Tokyo', false),
      set_config('DateStyle', 'German', false), set_config('IntervalStyle', 'iso_8601', false),
      set_config('extra_float_digits', '0', false)`);
    const before = await settings(lane);
    expect(before).toMatchObject({ timezone: 'Asia/Tokyo', digits: '0', role: 'origin' });
    const inside = {
      tenant: tenantId,
      timezone: 'UTC',
      datestyle: expect.stringMatching(/^ISO\b/),
      intervalstyle: 'postgres',
      digits: '3',
    };

    expect(await readTenant(lane, tenantId, settings)).toEqual({
      ...inside,
      role: 'origin',
      read_only: 'on',
    });
    // Once a session has set it, a setting of its own is the empty string outside a transaction.
    const after = { ...before, tenant: '' };
    expect(await settings(lane)).toEqual(after);
    expect(await writeTenant(lane, tenantId, settings)).toEqual({
      ...inside,
      role: 'replica',
      read_only: 'off',
    });
    expect(await settings(lane)).toEqual(after);

    const fail = () => Promise.reject(new Error('stop'));
    await expect(readTenant(lane, tenantId, fail)).rejects.toThrow('stop');
    await expect(writeTenant(lane, tenantId, fail)).rejects.toThrow('stop');
    expect(await settings(lane)).toEqual(after);
    expect(await stateOf(lane)).toBe('idle');
  });

  it('sets the tenant before any other statement, and replica mode only for a write', async () => {
    const tenantId = newTenantId();
    const read = recorder();
    await readTenant(read.lane, tenantId, (tx) => tx.query('select 1'));
    expect(read.sent[0]).toBe('begin read only');
    expect(read.sent[1]).toContain(`set_config('app.tenant_id', $1, true)`);
    expect(read.sent.slice(2)).toEqual([
      'select 1',
      expect.stringContaining('app.tenant_id'),
      'commit',
    ]);
    expect(read.sent.join('\n')).not.toMatch(/session_replication_role|replica/);

    const write = recorder();
    await writeTenant(write.lane, tenantId, (tx) => tx.query('select 1'));
    expect(write.sent[0]).toBe('begin');
    expect(write.sent.slice(1, 4)).toEqual([
      read.sent[1],
      'set local session_replication_role = replica',
      'select 1',
    ]);
    expect(write.sent.at(-1)).toBe('commit');
    expect([...read.sent, ...write.sent].join('\n')).not.toContain(tenantId);
  });
});

describe('one tenant', () => {
  it('a read sees the rows of its tenant only and may write nothing', async () => {
    const { lane } = pair.source;
    const [a, b] = [newTenantId(), newTenantId()];
    await writeTenant(lane, a, (tx) => addRole(tx, a));
    await writeTenant(lane, b, (tx) => addRole(tx, b));
    const seen = await readTenant(lane, a, (tx) =>
      tx.query('select tenant_id from tenant.user_roles'),
    );
    expect(seen).toEqual([{ tenant_id: a }]);
    await expect(readTenant(lane, a, (tx) => addRole(tx, a))).rejects.toMatchObject({
      code: '25006',
    });
    expect(await rolesOf(lane, a)).toBe(1);
  });

  it('a forged row of tenant B in a write for A is refused with 42501 and nothing is written', async () => {
    const { lane } = pair.target;
    const [a, b] = [newTenantId(), newTenantId()];
    await writeTenant(lane, b, (tx) => addRole(tx, b));
    const batch = JSON.stringify([userRole(a), userRole(b)]);
    const forged = writeTenant(lane, a, async (tx) => {
      await addRole(tx, a);
      await tx.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         select tenant_id, user_id, role_id
           from jsonb_populate_recordset(null::tenant.user_roles, $1::text::jsonb)`,
        [batch],
      );
    });
    await expect(forged).rejects.toMatchObject({ code: '42501' });
    expect(await rolesOf(lane, a)).toBe(0);
    expect(await rolesOf(lane, b)).toBe(1);
  });

  it('a write for A neither changes, moves nor deletes a row of B', async () => {
    const { lane } = pair.target;
    const [a, b] = [newTenantId(), newTenantId()];
    await writeTenant(lane, b, (tx) => addRole(tx, b));
    await writeTenant(lane, a, async (tx) => {
      await tx.query('update tenant.user_roles set role_id = user_id');
      await tx.query('delete from tenant.user_roles where tenant_id = $1::uuid', [b]);
      await addRole(tx, a);
    });
    const unchanged = await readTenant(lane, b, (tx) =>
      tx.query('select 1 from tenant.user_roles where role_id <> user_id'),
    );
    expect(unchanged).toHaveLength(1);
    await expect(
      writeTenant(lane, a, (tx) =>
        tx.query('update tenant.user_roles set tenant_id = $1::uuid', [b]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect([await rolesOf(lane, a), await rolesOf(lane, b)]).toEqual([1, 1]);
  });
});

describe('replica mode', () => {
  it('a trigger and a foreign key fire in a plain transaction and not in writeTenant', async () => {
    const { lane } = pair.target;
    const tenantId = newTenantId();
    // While a tenant is `copying`, the guard trigger of the old records table notes changed ids.
    await writeTenant(lane, tenantId, (tx) =>
      insertRow(tx, 'tenant.storage_state', {
        tenant_id: tenantId,
        key: 'records',
        value: 'copying',
      }),
    );
    const noted = async (c: SqlRunner) =>
      (await c.query('select id from tenant.records_copy_dirty')).length;
    const record = () => ({ tenant_id: tenantId, id: newId(), type_id: newId() });
    const orphan = () => tenantRows.portal_codes?.(tenantId).row ?? {};
    const check = async () => {
      await plain(lane, tenantId, async () => {
        await insertRow(lane, 'tenant.records', record());
        expect(await noted(lane)).toBe(1);
      });
      await expect(
        plain(lane, tenantId, () => insertRow(lane, 'tenant.portal_codes', orphan())),
      ).rejects.toMatchObject({ code: '23503' });
    };

    await check();
    await writeTenant(lane, tenantId, async (tx) => {
      await insertRow(tx, 'tenant.records', record());
      await insertRow(tx, 'tenant.portal_codes', orphan());
    });
    const written = await readTenant(lane, tenantId, async (tx) => [
      (await tx.query('select 1 from tenant.records')).length,
      (await tx.query('select 1 from tenant.portal_codes')).length,
      await noted(tx),
    ]);
    expect(written).toEqual([1, 1, 0]);
    // The same lane fires them again afterwards.
    await check();
  });
});

describe('the end of a transaction', () => {
  it('a throw rolls back, comes out as it was, and leaves the lane usable', async () => {
    const { lane } = pair.source;
    const tenantId = newTenantId();
    const first = new Error('first');
    const failed = writeTenant(lane, tenantId, async (tx) => {
      await addRole(tx, tenantId);
      throw first;
    });
    await expect(failed).rejects.toBe(first);
    expect(await stateOf(lane)).toBe('idle');
    expect(await rolesOf(lane, tenantId)).toBe(0);
  });

  it('a rollback that fails does not hide the first error', async () => {
    const first = new Error('first');
    const { lane, sent } = recorder((text) => {
      if (text === 'rollback') throw new Error('second');
    });
    const failed = writeTenant(lane, newTenantId(), () => Promise.reject(first));
    await expect(failed).rejects.toBe(first);
    expect(sent.at(-1)).toBe('rollback');
    expect(sent).not.toContain('commit');
  });

  it.each(['begin', 'set local', 'commit'])('a failing "%s" ends in a rollback', async (start) => {
    const { lane, sent } = recorder((text) => {
      if (text.startsWith(start)) throw new Error('lost');
    });
    let ran = false;
    const failed = writeTenant(lane, newTenantId(), async () => {
      ran = true;
    });
    await expect(failed).rejects.toThrow('lost');
    expect(sent.at(-1)).toBe('rollback');
    expect(ran).toBe(start === 'commit');
  });

  it('a failed statement whose error was swallowed does not pass for a commit', async () => {
    const { lane } = pair.source;
    const tenantId = newTenantId();
    const swallowed = writeTenant(lane, tenantId, async (tx) => {
      await addRole(tx, tenantId);
      await tx.query('select 1 / 0').catch(() => {});
    });
    await expect(swallowed).rejects.toMatchObject({ code: '25P02' });
    expect(await stateOf(lane)).toBe('idle');
    expect(await rolesOf(lane, tenantId)).toBe(0);
  });

  it('a transaction that ended before its commit is an error', async () => {
    const { lane } = pair.source;
    const ended = readTenant(lane, newTenantId(), (tx) => tx.query('rollback'));
    await expect(ended).rejects.toThrow('ended before its commit');
    expect(await stateOf(lane)).toBe('idle');
  });

  it('its runner sends nothing after the end', async () => {
    let kept: SqlRunner | undefined;
    await readTenant(pair.source.lane, newTenantId(), async (tx) => {
      kept = tx;
    });
    await expect(kept?.query('select 1')).rejects.toThrow('has ended');
  });
});

describe('what is refused before anything is sent', () => {
  it.each([
    ['', 'an empty text'],
    ['acme', 'a name'],
    [`${newTenantId()}'`, 'a UUID and more'],
    [undefined as unknown as string, 'nothing'],
  ])('a tenant id that is not a UUID: %s (%s)', async (tenantId) => {
    const { lane, sent } = recorder();
    await expect(readTenant(lane, tenantId, async () => {})).rejects.toBeInstanceOf(TypeError);
    await expect(writeTenant(lane, tenantId, async () => {})).rejects.toBeInstanceOf(TypeError);
    expect(sent).toEqual([]);
  });

  it('a second call on a lane while the first runs; the first goes on', async () => {
    const { lane } = pair.source;
    const [a, b] = [newTenantId(), newTenantId()];
    await writeTenant(lane, a, async (tx) => {
      await expect(readTenant(lane, b, settings)).rejects.toThrow('open transaction');
      await expect(writeTenant(lane, b, settings)).rejects.toThrow('open transaction');
      expect(await settings(tx)).toMatchObject({ tenant: a, role: 'replica' });
      await addRole(tx, a);
    });
    expect(await rolesOf(lane, a)).toBe(1);
    // Another lane is free meanwhile.
    await readTenant(lane, a, async () => {
      expect(await rolesOf(pair.source.lanes[2] as SqlRunner, a)).toBe(1);
    });
  });

  it('a call on the runner of an open transaction: it would commit that one half way', async () => {
    const { lane } = pair.source;
    const [a, b] = [newTenantId(), newTenantId()];
    const stop = new Error('stop');
    const failed = writeTenant(lane, a, async (tx) => {
      await addRole(tx, a);
      await expect(readTenant(tx, b, settings)).rejects.toThrow('open transaction');
      await expect(writeTenant(tx, b, settings)).rejects.toThrow('open transaction');
      expect(await settings(tx)).toMatchObject({ tenant: a, role: 'replica' });
      throw stop;
    });
    await expect(failed).rejects.toBe(stop);
    expect(await rolesOf(lane, a)).toBe(0);
  });
});
