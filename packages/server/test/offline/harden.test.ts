// The hardening pass of track T21B (T21BS05; docs/design/part-21.md 4.2, 5.4): each repair of
// the pass has a case titled `T21B harden: …` that fails without it, and the controls the pass
// found in place but untested have a case titled `T21B harden proof: …`.
//
// Repairs:
// - `offline.policy` leaves out a working set whose stored filter no longer checks against the
//   type as the caller sees it (a field hidden from the caller after the set was stored): the
//   answer would name that field to the caller, and `records.list` refuses it to their device.
// - a label or a filter holding text PostgreSQL does not store (a NUL character, half of a
//   surrogate pair) is a `VALIDATION` issue, never a failed statement (a 500) nor a silently
//   changed label.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, crmWorkspace, DEAL, NAME, type Workspace } from '../procedures/support.ts';
import {
  asMigrator,
  grantOffline,
  offlineAudits,
  offlineEvents,
  rpc,
  tenantRows,
} from './support.ts';

const app = testApp();
let a: Workspace;

interface Policy {
  eligible: boolean;
  reason: string | null;
  workingSets: { typeId: string; filter: unknown; maxRows: number }[];
}
interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

type Session = { cookie: string };
const as = <T = unknown>(session: Session, procedure: string, input?: unknown) =>
  rpc<T>(app, session, a.host, procedure, input);
const admin = <T = unknown>(procedure: string, input?: unknown) =>
  as<T>(a.members.admin.session, procedure, input);
const allow = (allowed = true) =>
  admin('offline.settingsSet', { allowed, maxDays: 3, roleIds: null });

const deviceRows = () =>
  tenantRows<{ id: string; user_id: string; label: string; revoked_at: Date | null }>(
    a.tenantId,
    `select id::text as id, user_id::text as user_id, label, revoked_at
       from tenant.offline_devices order by created_at, id`,
  );
const workingSetRows = () =>
  tenantRows(
    a.tenantId,
    'select type_id::text as type_id, filter, max_rows from tenant.offline_working_sets order by type_id',
  );
/** Everything a refused call must leave as it was. */
const snapshot = async () => ({
  devices: await deviceRows(),
  workingSets: await workingSetRows(),
  audits: await offlineAudits(a.tenantId),
  events: await offlineEvents(a.tenantId),
});

/** The answer is `VALIDATION` with exactly these issues, and nothing was written. */
async function refusedWith(
  session: Session,
  procedure: string,
  input: unknown,
  issues: { path: string; code: string }[],
): Promise<void> {
  const before = await snapshot();
  const r = await as<Refusal>(session, procedure, input);
  expect(r.status, JSON.stringify(r.data)).toBe(422);
  expect(r.data.code).toBe('VALIDATION');
  expect(r.data.data?.issues?.map(({ path, code }) => ({ path, code }))).toEqual(issues);
  expect(await snapshot()).toEqual(before);
}

/** A filter on the deal's amount, a field the role `limited` reads deals without. */
const AMOUNT_EMPTY = { v: 1, root: { op: 'empty', arg: { field: AMOUNT } } };
const nameIs = (value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: NAME }, right: { value } },
});

beforeAll(async () => {
  a = await crmWorkspace();
  await grantOffline(a.tenantId);
  expect((await allow()).status).toBe(200);
}, 120_000);

describe('T21B harden: offline.policy and stale working sets', () => {
  it('T21B harden: offline.policy leaves out a working set whose stored filter names a field hidden from the caller', async () => {
    // Stored while every reader saw the amount (the write check refuses it today): the row as
    // an earlier configuration left it.
    await asMigrator(a.tenantId, async (query) => {
      await query(
        `insert into tenant.offline_working_sets (tenant_id, type_id, filter, max_rows)
         values ($1, $2::uuid, $3::jsonb, 25)
         on conflict (tenant_id, type_id) do update
           set filter = excluded.filter, max_rows = excluded.max_rows`,
        [a.tenantId, DEAL, JSON.stringify(AMOUNT_EMPTY)],
      );
    });
    try {
      // Control: the admin sees the amount, so the set is theirs as stored.
      const full = await as<Policy>(a.members.admin.session, 'offline.policy');
      expect(full.status).toBe(200);
      expect(full.data.workingSets).toEqual([{ typeId: DEAL, filter: AMOUNT_EMPTY, maxRows: 25 }]);
      // `limited` reads deals without the amount: the set is left out, and no part of the answer
      // names the hidden field.
      const limited = await as<Policy>(a.members.limited.session, 'offline.policy');
      expect(limited.status).toBe(200);
      expect(limited.data.eligible).toBe(true);
      expect(limited.data.workingSets).toEqual([]);
      expect(JSON.stringify(limited.data)).not.toContain(AMOUNT);
      // A filter `limited` may use stays theirs.
      const named = await admin('offline.workingSetSet', {
        typeId: DEAL,
        filter: nameIs('Big deal'),
        maxRows: 25,
      });
      expect(named.status, JSON.stringify(named.data)).toBe(200);
      const after = await as<Policy>(a.members.limited.session, 'offline.policy');
      expect(after.data.workingSets).toEqual([
        { typeId: DEAL, filter: nameIs('Big deal'), maxRows: 25 },
      ]);
    } finally {
      expect((await admin('offline.workingSetRemove', { typeId: DEAL })).status).toBe(200);
    }
  });
});

describe('T21B harden: text PostgreSQL does not store', () => {
  const NUL = 'Laptop\u0000';
  const HALF = 'Phone \ud800';

  it('T21B harden: an enrolment label with a NUL character or half a surrogate pair is VALIDATION label invalid', async () => {
    for (const label of [NUL, HALF, '\u0000']) {
      await refusedWith(a.members.sales.session, 'offline.enroll', { label }, [
        { path: 'label', code: 'invalid' },
      ]);
    }
    // Control: a label of ordinary text, accents and emoji included, is stored as given.
    const ok = await as<{ deviceId: string }>(a.members.sales.session, 'offline.enroll', {
      label: 'Téléphone 📱',
    });
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    const row = (await deviceRows()).find((d) => d.id === ok.data.deviceId);
    expect(row?.label).toBe('Téléphone 📱');
  });

  it('T21B harden: a working-set filter holding a NUL character or half a surrogate pair is VALIDATION filter invalid_shape', async () => {
    for (const value of [NUL, HALF]) {
      await refusedWith(
        a.members.admin.session,
        'offline.workingSetSet',
        { typeId: DEAL, filter: nameIs(value), maxRows: 10 },
        [{ path: 'filter', code: 'invalid_shape' }],
      );
    }
    // In a member name of the document as well.
    await refusedWith(
      a.members.admin.session,
      'offline.workingSetSet',
      { typeId: DEAL, filter: { v: 1, root: nameIs('x').root, 'a\u0000': 1 }, maxRows: 10 },
      [{ path: 'filter', code: 'invalid_shape' }],
    );
  });
});

describe('T21B harden proof: the controls of design 5.4 in place', () => {
  it('T21B harden proof: an enrolment that passed its first check while offline use is turned off leaves no active device', async () => {
    expect((await allow()).status).toBe(200);
    const member = a.members.viewer;
    const key = `tenant.offline_devices:${a.tenantId}:${member.userId}`;
    // Hold the enrolment's own lock, so the call stops after its first eligibility check.
    let locked!: () => void;
    let release!: () => void;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holder = withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
      locked();
      await released;
      await c.query('commit');
    });
    await isLocked;
    const before = (await offlineAudits(a.tenantId)).length;
    try {
      const enrolling = as<Refusal>(member.session, 'offline.enroll', { label: 'Racing' });
      // Wait until the enrolment waits for the lock: it passed its first check.
      const deadline = Date.now() + 20_000;
      for (;;) {
        const [row] = await withConn('migrator', 'tenant', (c) =>
          c.query(
            `select count(*)::int as n from pg_locks l
              where l.locktype = 'advisory' and not l.granted
                and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended($1, 0)`,
            [key],
          ),
        );
        if ((row as { n: number } | undefined)?.n === 1) break;
        if (Date.now() > deadline) throw new Error('the enrolment never waited for its lock');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      // Offline use is turned off while it waits.
      expect((await allow(false)).status).toBe(200);
      release();
      await holder;
      const r = await enrolling;
      expect(r.status, JSON.stringify(r.data)).toBe(403);
      expect(r.data).toMatchObject({ code: 'FORBIDDEN', data: { reason: 'not_allowed' } });
    } finally {
      release();
      await holder;
    }
    const active = (await deviceRows()).filter(
      (d) => d.user_id === member.userId && d.revoked_at === null,
    );
    expect(active).toEqual([]);
    const audits = await offlineAudits(a.tenantId);
    expect(audits.slice(before).map((x) => x.action)).toEqual(['offline.settings_set']);
  });
});
