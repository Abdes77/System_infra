// `posts.switch` and `posts.status` of the staff API (TPO1S10, design part 58 sections 10 and 14.3):
// the switches with their audit rows, what is refused, and for how many companies posting is on. Test
// files share one database: a switch for everybody or for a network, and everything that is counted,
// stays in a transaction that is rolled back.
import type { PostSwitch, PostsStatus } from '@erp/api-contract-admin';
import { platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { person, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** `authDb` works in this transaction, which the case rolls back; null: as it is. */
const shared = vi.hoisted(() => ({ tx: null as SqlRunner | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      return {
        query: (text: string, params?: unknown[]) => (shared.tx ?? db).query(text, params),
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) =>
          shared.tx ? fn(shared.tx) : db.transaction(fn),
      };
    },
  };
});
/**
 * Runs `fn` in one transaction of the admin role that leaves nothing behind. Who turns several
 * switches in it turns `all` first, as packages/db/test/post-platform.test.ts does: in another order
 * the two files can wait for each other in a ring.
 */
const rolledBack = (begin: string, fn: (tx: SqlRunner) => Promise<void>) =>
  withConn('admin', 'platform', async (c) => {
    await c.query(begin);
    shared.tx = c;
    try {
      await fn(c);
    } finally {
      shared.tx = null;
      await c.query('rollback');
    }
  });

const REASON = 'The network blocked our app';
const owner = person();
// Its audit rows are not kept: the app writes each once more on a connection of its own, which would
// wait for the transaction of the case.
const quiet = person({ audit: async () => {} });

let mine = '';
let other = '';
beforeAll(async () => {
  mine = (await createTestTenant()).tenantId;
  other = (await createTestTenant()).tenantId;
});
afterAll(() =>
  sql('delete from platform.post_switches where tenant_id = any($1::uuid[])', [[mine, other]]),
);

const turn = (scope: string, off: boolean, by = owner, reason = REASON) =>
  by.ok<PostSwitch>('posts.switch', { scope, off, reason, staffId: by.staffId });
const rowsOf = (tenantId: string) =>
  sql('select scope, off, reason, set_by from platform.post_switches where tenant_id = $1::uuid', [
    tenantId,
  ]);
const isOff = (tenantId: string) => platformApi('client').post_switch(tenantId, 'linkedin');

describe('posts.switch', () => {
  it('switches one company off and on again, with one audit row each, and no neighbour', async () => {
    const reason = `Asked for by the customer. ${'More. '.repeat(60)}`.trim();
    const scope = `tenant:${mine}`;
    const first = await turn(`tenant:${mine.toUpperCase()}`, true, owner, `  ${reason} `);
    const expected = { scope, tenantId: mine, off: true, reason, setBy: owner.staffId };
    expect(first).toEqual({ ...expected, at: expect.any(String) });
    expect(await rowsOf(mine)).toEqual([{ scope, off: true, reason, set_by: owner.staffId }]);
    expect([await isOff(mine), await isOff(other)]).toEqual([true, false]);

    const second = await turn(scope, false);
    expect(Date.parse(second.at)).toBeGreaterThan(Date.parse(first.at));
    // The row stays.
    expect(await rowsOf(mine)).toEqual([
      { scope, off: false, reason: REASON, set_by: owner.staffId },
    ]);
    expect(await isOff(mine)).toBe(false);
    // The reason whole, though the summary of the input cuts it.
    expect((await owner.audit()).map((r) => [r.action, r.target, r.detail.reason])).toEqual([
      ['posts.switch', `post_switch:${scope}`, reason],
      ['posts.switch', `post_switch:${scope}`, REASON],
    ]);
  });

  it('switches a network and everything off and on again', async () => {
    await rolledBack('begin', async (tx) => {
      const answers = async () => {
        const [row] = await tx.query(
          `select bool_or(off) filter (where scope = 'network:x') as x,
                  bool_or(off) filter (where scope = 'all') as every
             from platform.post_switches`,
        );
        return [row?.x, row?.every];
      };
      await turn('all', true, quiet);
      expect(await turn('network:x', true, quiet)).toMatchObject({
        scope: 'network:x',
        tenantId: null,
        off: true,
      });
      expect(await answers()).toEqual([true, true]);
      await turn('network:x', false, quiet);
      await turn('all', false, quiet);
      expect(await answers()).toEqual([false, false]);
    });
  });

  it('refuses what is no scope, a reason too short or too long, and an unknown company', async () => {
    const by = person();
    const tries = (scope: string, reason = REASON) =>
      by.refused('posts.switch', { scope, off: true, reason, staffId: by.staffId });
    const before = await sql('select count(*)::int as n from platform.post_switches');
    for (const scope of [
      '',
      'All',
      'network:',
      'network:facebok',
      'network:Facebook',
      'network:x ',
      'tenant:',
      'tenant:x',
      `TENANT:${mine}`,
      mine,
    ]) {
      expect(await tries(scope), scope).toEqual(['VALIDATION', 'scope format']);
    }
    const scope = `tenant:${other}`;
    for (const reason of ['', '  no  ', 'r'.repeat(501), '\u{1F6D1}'.repeat(2)]) {
      expect(await tries(scope, reason), reason).toEqual(['VALIDATION', 'reason length']);
    }
    expect(await tries(`tenant:${newId()}`)).toEqual(['NOT_FOUND']);
    expect(await rowsOf(other)).toEqual([]);
    expect(await sql('select count(*)::int as n from platform.post_switches')).toEqual(before);
    expect(await by.audit()).toEqual([]);
  });

  it('refuses a change another one typed, one nobody signed, and a member nobody knows', async () => {
    const by = person();
    const input = { scope: `tenant:${other}`, off: true, reason: REASON };
    expect(await by.refused('posts.switch', { ...input, staffId: owner.staffId })).toEqual([
      'CONFLICT',
      'other_staff',
    ]);
    expect(await by.refused('posts.switch', input)).toEqual(['VALIDATION', 'staffId required']);
    const extra = await by.app.call('posts.switch', { ...input, staffId: by.staffId, note: 'x' });
    expect(extra.status).toBe(400);
    expect(await rowsOf(other)).toEqual([]);
    expect(await by.audit()).toEqual([]);
  });

  it('stores no switch when its audit row fails', async () => {
    const by = person({
      audit: async () => {
        throw new Error('the audit row cannot be written');
      },
    });
    const { status } = await by.app.call('posts.switch', {
      scope: `tenant:${other}`,
      off: true,
      reason: REASON,
      staffId: by.staffId,
    });
    expect(status).toBe(500);
    expect(await rowsOf(other)).toEqual([]);
  });
});

describe('posts.status', () => {
  const status = () => quiet.ok<PostsStatus>('posts.status');

  it('shows the switches in force with their names, and what is known of each network', async () => {
    await rolledBack('begin', async (tx) => {
      await turn('all', true, quiet);
      await tx.query(`delete from platform.post_switches where scope <> 'all'`);
      await tx.query('delete from platform.post_networks');
      await tx.query(
        `insert into platform.post_networks (network, configured, at)
         values ('x', true, '2026-12-01T10:00:00Z'), ('tiktok', false, '2026-12-02T10:00:00Z')`,
      );
      await turn(`tenant:${mine}`, true, quiet);
      await turn(`tenant:${other}`, true, quiet);
      await turn('network:x', true, quiet);
      await turn('network:tiktok', false, quiet);
      const { switches, networks } = await status();
      expect(switches.map((s) => s.scope)).toEqual([
        'all',
        'network:x',
        `tenant:${other}`,
        `tenant:${mine}`,
      ]);
      const [tenant] = await sql('select name from platform.tenants where id = $1::uuid', [mine]);
      expect(switches[3]).toEqual({
        scope: `tenant:${mine}`,
        tenantId: mine,
        tenantName: tenant?.name,
        reason: REASON,
        setBy: quiet.staffId,
        // Nobody of that id signed in.
        setByName: null,
        at: expect.any(String),
      });
      const said = networks.map((n) => [n.network, n.configured, n.configuredAt]);
      expect(said).toEqual([
        ['facebook', null, null],
        ['instagram', null, null],
        ['linkedin', null, null],
        ['google_business', null, null],
        ['tiktok', false, '2026-12-02T10:00:00.000Z'],
        ['x', true, '2026-12-01T10:00:00.000Z'],
        ['youtube', null, null],
      ]);
    });
  });

  it('names who switched', async () => {
    // Of its own, in the transaction: a fresh database has no staff member, and other files delete theirs.
    const who = { id: newId(), name: 'Ada Example' };
    await rolledBack('begin', async (tx) => {
      await tx.query(
        `insert into staff."user" (id, name, email, created_at, updated_at)
         values ($1::uuid, $2, $1::text || '@staff.test', now(), now())`,
        [who.id, who.name],
      );
      await tx.query(
        `insert into platform.post_switches (scope, tenant_id, off, reason, set_by)
         values ('tenant:' || $1::text, $1::uuid, true, 'off for a test', $2::uuid)
         on conflict (scope) do update set off = true, set_by = excluded.set_by`,
        [mine, who.id],
      );
      const { switches } = await status();
      expect(switches.find((s) => s.tenantId === mine)).toMatchObject({
        setBy: who.id,
        setByName: who.name,
      });
    });
  });

  it('counts the companies posting is on for: by plan, given by staff, taken by staff', async () => {
    const keys = ['posts.core', 'posts.linkedin', 'posts.x'];
    await sql(
      'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
      [keys],
    );
    const made = async (closed = false) =>
      (await createTestTenant(closed ? { status: 'closed' } : {})).tenantId;
    const [byPlan, taken, coreTaken, given, withoutCore, closed] = [
      await made(),
      await made(),
      await made(),
      await made(),
      await made(),
      await made(true),
    ];
    // One picture of the database from the first count on: what other files change is not in it.
    await rolledBack('begin isolation level repeatable read', async (tx) => {
      const before = await status();
      const plan = `tpo1-${newId().slice(-12)}`;
      await tx.query(`insert into platform.plans (key, name) values ($1, 'Posting')`, [plan]);
      await tx.query(
        `insert into platform.plan_features (plan_key, feature_key)
         values ($1, 'posts.core'), ($1, 'posts.linkedin')`,
        [plan],
      );
      await tx.query('update platform.tenants set plan_key = $1 where id = any($2::uuid[])', [
        plan,
        [byPlan, taken, coreTaken, closed],
      ]);
      const overrides = {
        [byPlan]: { 'posts.linkedin': null },
        [taken]: { 'posts.linkedin': false },
        [coreTaken]: { 'posts.core': false },
        [given]: { 'posts.core': true, 'posts.x': true },
        [withoutCore]: { 'posts.x': true },
      };
      for (const [tenantId, features] of Object.entries(overrides)) {
        await tx.query(
          `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::text::jsonb)
           on conflict (tenant_id) do update set features = excluded.features`,
          [tenantId, JSON.stringify(features)],
        );
      }
      const after = await status();
      // By plan, one that lost LinkedIn alone, and the one it was given to.
      expect(after.tenants - before.tenants).toBe(3);
      const more = after.networks.map(
        (n, i) => [n.network, n.tenants - (before.networks[i]?.tenants ?? 0)] as const,
      );
      expect(Object.fromEntries(more)).toEqual({
        facebook: 0,
        instagram: 0,
        linkedin: 1,
        google_business: 0,
        tiktok: 0,
        x: 1,
        youtube: 0,
      });
    });
  });
});
