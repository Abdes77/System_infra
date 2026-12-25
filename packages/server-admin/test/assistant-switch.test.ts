// `assistantSwitch.get` and `assistantSwitch.set` (TAS8S09r, docs/design/part-46.md section 3): the
// assistant's stop for everyone. Both need `jobs.manage` (of the seeded roles only `owner` holds
// it); a set writes the one row of `platform.assistant_switch` and its staff audit row in one
// transaction, and `assistantMode()` of the client API follows once its 5 s are over. The row is
// shared by every test file of the run, so it goes back to `on` after every case, and the cases
// without a row run in a transaction that is rolled back.
import type { AssistantSwitch } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { seedTenant, signInAs } from '@erp/server/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { assistantMode } from '../../server/src/assistant/mode.ts';
import { staffAuditScope } from '../src/audit.ts';
import { storeAssistantSwitch, storedAssistantSwitch } from '../src/procedures/assistant-switch.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const storedRow = async () =>
  (await sql('select mode, reason, set_by::text as set_by from platform.assistant_switch'))[0];
const UNTOUCHED = { mode: 'on', reason: null, set_by: null };

type AuditRow = { action: string; target: string; detail: Record<string, unknown> };
const AUDIT = `select action, target, detail from platform.staff_audit
  where staff_id = $1::uuid and action like 'assistantSwitch.%' order by at, id`;
const auditOf = (staffId: string) => sql<AuditRow>(AUDIT, [staffId]);

const get = (cookie: string) => staff.call('assistantSwitch.get', undefined, cookie);
const set = (input: unknown, cookie: string) => staff.call('assistantSwitch.set', input, cookie);

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
});
afterEach(async () => {
  await sql(
    `insert into platform.assistant_switch (id, mode) values (1, 'on')
     on conflict (id) do update set mode = 'on', reason = null, set_by = null, set_at = null`,
  );
});

describe('assistantSwitch', () => {
  it('stores the mode with its reason and one audit row, and assistantMode follows after 5 s', async () => {
    // Ahead of the clock, so what another file of this worker read before is no answer here.
    const at = Date.now() + 60_000;
    expect(await assistantMode(at)).toBe('on');
    // Longer than the 200 characters the audit's summary of an input keeps.
    const reason = `The model answers nonsense. ${'x'.repeat(300)}`;
    const res = await set({ mode: 'read_only', reason: `  ${reason} ` }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const after = res.data as AssistantSwitch;
    expect(after).toEqual({
      mode: 'read_only',
      reason,
      setBy: owner.staffId,
      setAt: expect.any(String),
    });
    expect(Math.abs(Date.now() - Date.parse(after.setAt as string))).toBeLessThan(60_000);
    expect(await storedRow()).toEqual({ mode: 'read_only', reason, set_by: owner.staffId });

    expect(await assistantMode(at + 4_999)).toBe('on');
    expect(await assistantMode(at + 5_000)).toBe('read_only');

    // The read answers the same and leaves no audit row.
    expect(await get(owner.cookie)).toEqual({ status: 200, data: after });
    const audits = await auditOf(owner.staffId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: 'assistantSwitch.set',
      target: 'assistant:switch',
      detail: { mode: 'read_only', reason, previous: 'on' },
    });
  });

  it('refuses the support role, which lacks jobs.manage, without an audit row', async () => {
    for (const res of [
      await get(support.cookie),
      await set({ mode: 'ask_always', reason: 'Not mine to change' }, support.cookie),
    ]) {
      expect(res).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    expect(await storedRow()).toEqual(UNTOUCHED);
    expect(await auditOf(support.staffId)).toEqual([]);
  });

  it('gives a tenant user’s session no answer', async () => {
    const name = `asw${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const email = `${name}@example.test`;
    const tenant = await seedTenant({ subdomain: name, plan: 'standard', users: [email] });
    const { cookie } = await signInAs(email, tenant.host);
    expect((await get(cookie)).status).toBe(401);
    expect((await set({ mode: 'ask_always', reason: 'From a tenant' }, cookie)).status).toBe(401);
    expect(await storedRow()).toEqual(UNTOUCHED);
  });

  it('refuses a reason of 2 or 501 characters, counted without the space around it, and an unknown mode', async () => {
    const before = await auditOf(owner.staffId);
    for (const [input, status] of [
      [{ mode: 'ask_always', reason: 'ab' }, 400],
      [{ mode: 'ask_always', reason: '   ab   ' }, 400],
      [{ mode: 'ask_always', reason: 'x'.repeat(501) }, 400],
      [{ mode: 'ask_always' }, 400],
      [{ mode: 'paused', reason: 'No such mode' }, 400],
      // A character the database cannot store does not count.
      [{ mode: 'ask_always', reason: 'ab\u0000' }, 422],
    ] as const) {
      const res = await set(input, owner.cookie);
      expect(res.status, `${JSON.stringify(input).slice(0, 60)}: ${JSON.stringify(res.data)}`).toBe(
        status,
      );
    }
    expect(await storedRow()).toEqual(UNTOUCHED);
    expect(await auditOf(owner.staffId)).toEqual(before);
    for (const reason of ['abc', 'x'.repeat(500)]) {
      expect((await set({ mode: 'ask_always', reason }, owner.cookie)).status).toBe(200);
    }
  });

  it('names the mode each change replaced when two arrive together', async () => {
    const before = (await auditOf(owner.staffId)).length;
    const modes = ['ask_always', 'read_only'];
    const answers = await Promise.all(
      modes.map((mode) => set({ mode, reason: `Two at once: ${mode}` }, owner.cookie)),
    );
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    const last = (await storedRow())?.mode as string;
    const first = modes.find((mode) => mode !== last) as string;
    const added = (await auditOf(owner.staffId)).slice(before);
    expect(new Map(added.map((a) => [a.detail.mode, a.detail.previous]))).toEqual(
      new Map([
        [first, 'on'],
        [last, first],
      ]),
    );
  });

  it('F-71: a set for a mode someone else has changed meanwhile changes nothing', async () => {
    const stop = { mode: 'off', reason: 'It writes nonsense', expected: 'on' };
    expect((await set(stop, owner.cookie)).status).toBe(200);
    const [row, audits] = [await storedRow(), await auditOf(owner.staffId)];
    // Read before the stop, sent after it.
    const late = { mode: 'ask_always', reason: 'As agreed this morning', expected: 'on' };
    expect(await set(late, owner.cookie)).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data: { reason: 'stale' } },
    });
    expect(await storedRow()).toEqual(row);
    expect(await auditOf(owner.staffId)).toEqual(audits);
    // Of two that saw the same mode one is stored.
    const both = await Promise.all(
      ['ask_always', 'read_only'].map((mode) =>
        set({ mode, reason: 'Two saw the same', expected: 'off' }, owner.cookie),
      ),
    );
    expect(both.map((a) => a.status).sort()).toEqual([200, 409]);
    // Whoever says nothing of what they saw stops it in any case.
    expect((await set({ mode: 'off', reason: 'Stop' }, owner.cookie)).status).toBe(200);
    expect((await set({ ...stop, expected: 'paused' }, owner.cookie)).status).toBe(400);
  });

  it('changes nothing when the audit row cannot be written', async () => {
    const change = { mode: 'read_only' as const, reason: 'No audit', staffId: owner.staffId };
    const audit = { record: () => Promise.reject(new Error('no audit')) };
    await expect(
      authDb('admin').transaction((tx) => storeAssistantSwitch(tx, change, audit)),
    ).rejects.toThrow('no audit');
    expect(await storedRow()).toEqual(UNTOUCHED);
  });

  it('answers off without a row, and a set writes the missing row again', async () => {
    const done = new Error('rolled back');
    const got: Record<string, unknown> = {};
    const work = async (tx: SqlRunner) => {
      await tx.query('delete from platform.assistant_switch');
      got.without = await storedAssistantSwitch(tx);
      const change = { mode: 'ask_always' as const, reason: 'Again', staffId: owner.staffId };
      const audit = staffAuditScope({
        staffId: owner.staffId,
        procedure: 'assistantSwitch.set',
        input: { mode: change.mode, reason: change.reason },
        requestId: 'assistant-switch-test',
      });
      got.answer = await storeAssistantSwitch(tx, change, audit);
      got.after = await storedAssistantSwitch(tx);
      got.audit = (await tx.query<AuditRow>(AUDIT, [owner.staffId])).at(-1)?.detail;
      throw done;
    };
    await expect(authDb('admin').transaction(work)).rejects.toBe(done);
    expect(got.without).toEqual({ mode: 'off', reason: null, setBy: null, setAt: null });
    expect(got.answer).toMatchObject({ mode: 'ask_always', reason: 'Again', setBy: owner.staffId });
    expect(got.after).toEqual(got.answer);
    expect(got.audit).toMatchObject({ mode: 'ask_always', reason: 'Again', previous: null });
    expect(await storedRow()).toEqual(UNTOUCHED);
  });
});
