// `personalSwitch.get` and `personalSwitch.set` (TUP5S03, docs/design/part-47.md section 8): the
// stop of the personal layer for everyone. Both need `jobs.manage`, which of the seeded roles only
// `owner` holds. The row is one for the whole database and tests run side by side, so no case
// commits a change of it: the changes run `storePersonalSwitch`, all that the handler of `set`
// does, in a transaction that is rolled back; through the API go only calls that are refused, and one
// of the seeded values whose audit row fails.
import type { PersonalSwitch } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { seedTenant, signInAs } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { staffAudit, staffAuditScope } from '../src/audit.ts';
import { storedPersonalSwitch, storePersonalSwitch } from '../src/procedures/personal-switch.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const PARTS = ['layout', 'fields', 'pages', 'share'] as const;
const all = (on: boolean) => ({ layout: on, fields: on, pages: on, share: on });
const UNTOUCHED = { ...all(true), reason: null, setBy: null, setAt: null };

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;
beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
});

type Input = Parameters<typeof storePersonalSwitch>[1];
type AuditRow = { action: string; target: string; detail: Record<string, unknown> };
const AUDIT = `select action, target, detail from platform.staff_audit
  where staff_id = $1::uuid and action like 'personalSwitch.%' order by at, id`;
const auditOf = (staffId: string, conn: SqlRunner = authDb('admin')) =>
  conn.query<AuditRow>(AUDIT, [staffId]);

/** Runs `work` as the admin role in a transaction that is rolled back; answers what it answered. */
async function rolledBack<T>(work: (tx: SqlRunner) => Promise<T>): Promise<T> {
  const done = new Error('rolled back');
  let got: { value: T } | undefined;
  await authDb('admin')
    .transaction(async (tx) => {
      got = { value: await work(tx) };
      throw done;
    })
    .catch((error: unknown) => {
      if (error !== done) throw error;
    });
  if (!got) throw new Error('the work did not end');
  return got.value;
}
/** One call of `personalSwitch.set` by the owner, as its handler makes it. */
const store = (tx: SqlRunner, input: Input) =>
  storePersonalSwitch(
    tx,
    input,
    staffAuditScope({
      staffId: owner.staffId,
      procedure: 'personalSwitch.set',
      input,
      requestId: 'personal-switch-test',
    }),
  );
const columns = async (tx: SqlRunner) =>
  (
    await tx.query(
      `select layout, fields, pages, share, reason, set_by::text as set_by,
              set_at = now() as just_now from platform.personal_switch`,
    )
  )[0];

/**
 * An input the contract refuses (400) once the caller is let in: a caller who must not be is told
 * 401 or 403 before that, and a gate that broke still leaves the shared row alone.
 */
const REFUSED = { ...all(true), reason: 'no' };
const get = (cookie: string) => staff.call('personalSwitch.get', undefined, cookie);
const set = (input: unknown, cookie: string) => staff.call('personalSwitch.set', input, cookie);

describe('personalSwitch', () => {
  it('personalSwitch.get answers the owner the seeded row and leaves no audit row', async () => {
    expect(await get(owner.cookie)).toEqual({ status: 200, data: UNTOUCHED });
    expect(await auditOf(owner.staffId)).toEqual([]);
  });

  it.each(PARTS)('personalSwitch.set stops %s and nothing else', async (part) => {
    const reason = `Stop ${part}`;
    const values = { ...all(true), [part]: false };
    const got = await rolledBack(async (tx) => ({
      answer: await store(tx, { ...values, reason }),
      columns: await columns(tx),
      read: await storedPersonalSwitch(tx),
      client: await tx.query('select * from platform_api.personal_switch()'),
    }));
    expect(got.columns).toEqual({ ...values, reason, set_by: owner.staffId, just_now: true });
    expect(got.answer).toEqual({
      ...values,
      reason,
      setBy: owner.staffId,
      setAt: expect.any(String),
    } satisfies PersonalSwitch);
    expect(got.read).toEqual(got.answer);
    expect(got.client).toEqual([values]);
  });

  it('personalSwitch.set writes one audit row a call, with the whole reason and the values before, also when nothing changes', async () => {
    // Longer than the 200 characters the audit's summary of an input keeps.
    const reason = `The pages are slow. ${'x'.repeat(400)}`;
    const first = { ...all(true), pages: false, share: false };
    const rows = await rolledBack(async (tx) => {
      await store(tx, { ...first, reason: `  ${reason} ` });
      await store(tx, { ...first, reason: 'Once more' });
      return auditOf(owner.staffId, tx);
    });
    const common = { action: 'personalSwitch.set', target: 'personal:switch' };
    // Both rows carry the time of the one transaction; their ids keep their order.
    expect(rows).toMatchObject([
      { ...common, detail: { ...first, reason, previous: all(true) } },
      { ...common, detail: { ...first, reason: 'Once more', previous: first } },
    ]);
  });

  it('personalSwitch.set changes nothing when the audit row cannot be written', async () => {
    const audit = { staffId: owner.staffId, record: () => Promise.reject(new Error('no audit')) };
    // The error leaves the function, so the transaction its handler opened is rolled back.
    await rolledBack(async (tx) => {
      const change = { ...all(false), reason: 'No audit' };
      await expect(storePersonalSwitch(tx, change, audit)).rejects.toThrow('no audit');
    });
    expect(await storedPersonalSwitch()).toEqual(UNTOUCHED);
  });

  it('personalSwitch.set through the API keeps neither the change nor the row when the audit fails', async () => {
    let wrote = false;
    const failing = staffApp({
      reportError: () => {},
      audit: async (entry, conn) => {
        await staffAudit(entry, conn);
        wrote = true;
        throw new Error('no audit');
      },
    });
    // The seeded values: a handler without a transaction would leave the reason, and stop nothing.
    const input = { ...all(true), reason: 'No audit' };
    const res = await failing.call('personalSwitch.set', input, owner.cookie);
    expect([res.status, wrote]).toEqual([500, true]);
    expect(await storedPersonalSwitch()).toEqual(UNTOUCHED);
    expect(await auditOf(owner.staffId)).toEqual([]);
  });

  it('personalSwitch.get answers all off without a row, and a set writes the missing row again', async () => {
    const got = await rolledBack(async (tx) => {
      await tx.query('delete from platform.personal_switch');
      const without = await storedPersonalSwitch(tx);
      const answer = await store(tx, { ...all(true), fields: false, reason: 'Again' });
      const [audit] = await auditOf(owner.staffId, tx);
      return { without, answer, after: await storedPersonalSwitch(tx), audit };
    });
    expect(got.without).toEqual({ ...all(false), reason: null, setBy: null, setAt: null });
    expect(got.answer).toMatchObject({ ...all(true), fields: false, reason: 'Again' });
    expect(got.after).toEqual(got.answer);
    expect(got.audit?.detail).toMatchObject({ fields: false, reason: 'Again', previous: null });
  });

  it.each(PARTS)(
    'personalSwitch.set that writes a missing row stops %s and nothing else',
    async (part) => {
      const values = { ...all(true), [part]: false };
      const stored = await rolledBack(async (tx) => {
        await tx.query('delete from platform.personal_switch');
        await store(tx, { ...values, reason: 'Again' });
        return columns(tx);
      });
      expect(stored).toMatchObject({ ...values, reason: 'Again', set_by: owner.staffId });
    },
  );

  it('personalSwitch.set refuses a reason of 2 or 501 characters, counted without the space around it, and a missing value', async () => {
    const tooShort = {
      code: 'VALIDATION',
      status: 422,
      data: { issues: [{ path: 'reason', code: 'too_short' }] },
    };
    for (const reason of ['ab', '  ab ', 'ab\u0000']) {
      await expect(rolledBack((tx) => store(tx, { ...all(false), reason }))).rejects.toMatchObject(
        tooShort,
      );
    }
    for (const [input, status] of [
      [{ ...all(true), reason: 'ab' }, 400],
      [{ ...all(true), reason: '   ab   ' }, 400],
      [{ ...all(true), reason: 'x'.repeat(501) }, 400],
      [all(true), 400],
      [{ layout: true, fields: true, pages: true, reason: 'No share' }, 400],
      // A character the database cannot store does not count.
      [{ ...all(true), reason: 'ab\u0000' }, 422],
    ] as const) {
      const res = await set(input, owner.cookie);
      expect(res.status, `${JSON.stringify(input).slice(0, 90)}: ${JSON.stringify(res.data)}`).toBe(
        status,
      );
      if (status === 422) expect(res.data).toMatchObject(tooShort);
    }
    expect(await storedPersonalSwitch()).toEqual(UNTOUCHED);
    expect(await auditOf(owner.staffId)).toEqual([]);
  });

  it('personalSwitch is closed to the support role, which lacks jobs.manage', async () => {
    for (const res of [await get(support.cookie), await set(REFUSED, support.cookie)]) {
      expect(res).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    expect(await auditOf(support.staffId)).toEqual([]);
  });

  it('personalSwitch gives a tenant user’s session no answer', async () => {
    const name = `psw${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const email = `${name}@example.test`;
    const tenant = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
    const { cookie } = await signInAs(email, tenant.host);
    expect((await get(cookie)).status).toBe(401);
    expect((await set(REFUSED, cookie)).status).toBe(401);
    expect(await storedPersonalSwitch()).toEqual(UNTOUCHED);
  });
});
