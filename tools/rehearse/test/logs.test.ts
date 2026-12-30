// The pieces of `pnpm rehearse:logs` (KL1) that decide the result, without a database: the counts
// of one tenant, their sum, the pass rule and the log row, the statements that keep the rows before
// the switch and count them after it, and the load counting its writes per host.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { KL1, kl1Row, kl1Tenant, kl1Totals, kl1Verdict } from '../lib.mjs';
import { createLoad } from '../load.mjs';
import { REQUIRED_STEPS } from '../online.mjs';
import { LOGS_STEP, logsCountSql, SAVE_ACTIONS, snapshotSql } from '../upgrade.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';

const clean = {
  before: 900,
  beforeLost: 0,
  found: 400,
  duplicateIds: 0,
  equalTwins: 0,
  differentTwins: 0,
  oldLeft: 0,
  v2Rows: 1500,
};

describe('KL1 counts of one tenant', () => {
  it('is clean when every kept row is found and the writes match the rows', () => {
    expect(kl1Tenant(clean, { ok: 400, unknown: 0 })).toMatchObject({
      written: 400,
      found: 400,
      before: 900,
      lost: 0,
      doubled: 0,
    });
  });

  it('counts a kept row gone or changed, and good answers without a row, as lost', () => {
    expect(kl1Tenant({ ...clean, beforeLost: 2 }, { ok: 400 }).lost).toBe(2);
    expect(kl1Tenant({ ...clean, found: 397 }, { ok: 400 }).lost).toBe(3);
  });

  it('counts an id seen twice, an old row beside an equal twin and rows beyond the writes as doubled', () => {
    expect(kl1Tenant({ ...clean, duplicateIds: 1 }, { ok: 400 }).doubled).toBe(1);
    expect(kl1Tenant({ ...clean, equalTwins: 4 }, { ok: 400 }).doubled).toBe(4);
    expect(kl1Tenant({ ...clean, found: 402 }, { ok: 400 }).doubled).toBe(2);
  });

  it('lets a write without a good answer have been stored, but not twice', () => {
    expect(kl1Tenant({ ...clean, found: 401 }, { ok: 400, unknown: 1 }).doubled).toBe(0);
    expect(kl1Tenant({ ...clean, found: 400 }, { ok: 400, unknown: 1 }).doubled).toBe(0);
    expect(kl1Tenant({ ...clean, found: 403 }, { ok: 400, unknown: 1 }).doubled).toBe(2);
  });

  it('reads missing counts as 0 and keeps a different twin apart from doubled', () => {
    expect(kl1Tenant({}, undefined)).toMatchObject({ written: 0, found: 0, lost: 0, doubled: 0 });
    const t = kl1Tenant({ ...clean, differentTwins: 3, oldLeft: 3 }, { ok: 400 });
    expect(t).toMatchObject({ differentTwins: 3, oldLeft: 3, doubled: 0 });
  });

  it('sums the tenants', () => {
    const a = kl1Tenant(clean, { ok: 400 });
    const b = kl1Tenant({ ...clean, found: 199, before: 10 }, { ok: 200 });
    expect(kl1Totals({ [T1]: a, [T2]: b })).toEqual({
      written: 600,
      unknown: 0,
      found: 599,
      before: 910,
      lost: 1,
      doubled: 0,
      differentTwins: 0,
    });
  });
});

const good = () => ({
  requests: 6200,
  failed: 0,
  duringSwitch: 4800,
  audit: {
    written: 600,
    unknown: 0,
    found: 600,
    before: 910,
    lost: 0,
    doubled: 0,
    differentTwins: 0,
  },
  events: { events: 700, lost: 0, twice: 0 },
  mismatched: 0,
  copied: 1500,
  deleted: 1500,
  flag: 'v2',
  tenants: { [T1]: { written: 400 }, [T2]: { written: 200 } },
});

describe('KL1 verdict', () => {
  it('passes a clean switch under load', () => {
    expect(kl1Verdict(good())).toEqual({ pass: true, reasons: [] });
  });

  it('names every target missed', () => {
    const r = {
      ...good(),
      requests: KL1.minRequests - 1,
      failed: 2,
      audit: { ...good().audit, lost: 1, doubled: 3, differentTwins: 1 },
      events: { events: 700, lost: 4, twice: 1 },
      mismatched: 5,
    };
    const { pass, reasons } = kl1Verdict(r);
    expect(pass).toBe(false);
    expect(reasons).toEqual([
      '2 request(s) failed',
      `${KL1.minRequests - 1} requests, fewer than ${KL1.minRequests}`,
      '1 audit row(s) lost',
      '3 audit row(s) doubled',
      '4 event(s) lost',
      '1 event(s) run twice',
      'mismatched 5',
      '1 old row(s) whose twin differs',
    ]);
  });

  it('refuses a reading that shows no switch under load', () => {
    expect(kl1Verdict({ ...good(), flag: 'legacy' }).reasons).toEqual([
      'the flag is legacy, not v2',
    ]);
    expect(kl1Verdict({ ...good(), copied: 0 }).reasons).toEqual([
      'the switch copied no audit row',
    ]);
    expect(kl1Verdict({ ...good(), duringSwitch: 0 }).reasons).toEqual([
      'no request was made while the switch ran',
    ]);
    expect(kl1Verdict({ ...good(), mismatched: null }).pass).toBe(false);
    expect(kl1Verdict({ ...good(), tenants: {} }).reasons).toEqual([
      'no tenant of the load was counted',
    ]);
    expect(
      kl1Verdict({ ...good(), tenants: { [T1]: { written: 400 }, [T2]: { written: 0 } } }).reasons,
    ).toEqual([`no write of the load in tenant ${T2}`]);
  });

  it('writes the log row with the reading and the verdict', () => {
    const r = good();
    const row = kl1Row('2026-12-18', 'T11AS10', r, kl1Verdict(r));
    expect(row).toBe(
      '| 2026-12-18 | T11AS10 | KL1 | 0 failed of 6200 (4800 during the switch); audit 0 lost, 0 doubled ' +
        '(600 rows of 600 writes, 910 rows before the switch); events 0 lost of 700; mismatched 0; ' +
        'copied 1500, deleted 1500 | target met; pnpm rehearse:logs |',
    );
    const missed = { ...r, failed: 1 };
    expect(kl1Row('2026-12-18', 'T11AS10', missed, kl1Verdict(missed))).toContain(
      '| target missed: 1 request(s) failed; pnpm rehearse:logs |',
    );
  });
});

describe('KL1 statements', () => {
  it('requires the switch among the online steps of the release', () => {
    expect(REQUIRED_STEPS).toContain(LOGS_STEP);
  });

  it('keeps the rows readers see of the named tenants only', () => {
    const text = snapshotSql([T1, T2]);
    expect(text).toContain('create table kl1.before');
    expect(text).toContain('from tenant.audit_log_v2');
    expect(text).toContain('where not exists (select from tenant.audit_log_v2 t');
    expect(text).toContain(`array['${T1}', '${T2}']::uuid[]`);
  });

  it('counts the saves of the load users since the load began, per tenant', () => {
    const text = logsCountSql({
      tenantIds: [T1],
      emails: ['Sales@acme.test'],
      since: '2026-12-18 08:00:00+00',
    });
    expect(text).toContain("lower(email) in ('sales@acme.test')");
    for (const action of SAVE_ACTIONS) expect(text).toContain(`'${action}'`);
    expect(text).toContain("s.at >= '2026-12-18 08:00:00+00'::timestamptz");
    for (const key of [
      'before',
      'beforeLost',
      'found',
      'duplicateIds',
      'equalTwins',
      'differentTwins',
      'oldLeft',
      'v2Rows',
    ]) {
      expect(text).toContain(`'${key}'`);
    }
  });
});

describe('the load counts its writes', () => {
  it('per host: answered 2xx as ok, the rest as unknown', async () => {
    let creates = 0;
    let updates = 0;
    const session = (host: string) => ({
      email: 'x@test',
      host,
      call: async (procedure: string, input: { id?: string }) => {
        if (procedure === 'records.create') {
          creates++;
          return { status: 200, data: { id: `c${creates}`, version: 1, values: {} }, text: '{}' };
        }
        if (procedure === 'records.update') {
          updates++;
          if (updates % 3 === 0) return { status: 500, text: 'boom' };
          if (updates % 3 === 1) throw new Error('reset');
          return { status: 200, data: { id: input.id, version: 2, values: {} }, text: '{}' };
        }
        if (procedure === 'records.get') return { status: 404, text: '' };
        return { status: 200, data: { rows: [] }, text: '{}' };
      },
    });
    const state = (host: string) => ({
      session: session(host),
      writtenType: 't',
      nameField: 'f',
      listedType: 'l',
      readIds: ['r1'],
      idle: [] as { id: string; version: number }[],
    });
    const load = createLoad([state('a.localhost'), state('b.localhost')], { rate: 1000 });
    load.start();
    for (let i = 0; i < 200 && updates < 6; i++) await new Promise((r) => setTimeout(r, 10));
    const stats = await load.stop();
    const writes = stats.writes as Record<string, { ok: number; unknown: number }>;
    expect(Object.keys(writes).sort()).toEqual(['a.localhost', 'b.localhost']);
    const sum = (k: 'ok' | 'unknown') => Object.values(writes).reduce((n, w) => n + w[k], 0);
    // Every create is answered; one update in three is answered 2xx, two are not.
    const goodUpdates = Math.floor((updates + 1) / 3);
    expect(sum('ok')).toBe(creates + goodUpdates);
    expect(sum('unknown')).toBe(updates - goodUpdates);
  });
});
