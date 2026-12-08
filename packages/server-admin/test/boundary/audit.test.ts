// The staff audit (R21): every staff procedure that changes something leaves exactly one
// `platform.staff_audit` row (staff id, procedure, target, input summary), written in the
// handler's own transaction when it has one; a refused or failed one leaves none.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  changesSomething,
  READ_ONLY_PROCEDURES,
  storableJson,
  storableText,
  summarizeInput,
} from '../../src/audit.ts';
import { type AdminContext, impl } from '../../src/procedures/base.ts';
import { staffMe } from '../../src/procedures/staff-me.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';

const paths = contractToJson(adminContract).procedures.map((p) => p.path);

/** Handlers for the test: `setGrace` changes nothing real; the others show the other paths. */
const router = {
  staff: { me: staffMe },
  overrides: {
    // Audited by the app after it answered.
    setGrace: impl.overrides.setGrace.handler(({ input }) => ({ tenantId: input.tenantId })),
    // Audited inside its own transaction.
    setFeature: impl.overrides.setFeature.handler(async ({ input, context }) => {
      await authDb('admin').transaction(async (tx) => {
        await tx.query('select 1');
        await context.audit.record(tx);
      });
      return { tenantId: input.tenantId };
    }),
    // Audits inside its transaction, then the transaction fails: no row.
    setLimit: impl.overrides.setLimit.handler(async ({ context }) => {
      await authDb('admin').transaction(async (tx) => {
        await context.audit.record(tx);
        throw new Error('the change failed');
      });
      return {};
    }),
    // Fails without auditing: no row.
    setPlan: impl.overrides.setPlan.handler(({ errors }) => {
      throw errors.NOT_FOUND();
    }),
  },
  tenantConfig: {
    // Audits in a transaction that rolls back, then retries in a second one that commits.
    draftDiscard: impl.tenantConfig.draftDiscard.handler(async ({ input, context }) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await authDb('admin').transaction(async (tx) => {
            await context.audit.record(tx);
            if (attempt === 0) throw new Error('serialization failure');
          });
          break;
        } catch (error) {
          if (attempt > 0) throw error;
        }
      }
      return { tenantId: input.tenantId, version: 1, pins: [] };
    }),
  },
  upgrades: {
    // Audits in a transaction that rolls back, then answers success anyway.
    rollback: impl.upgrades.rollback.handler(async ({ input, context }) => {
      await authDb('admin')
        .transaction(async (tx) => {
          await context.audit.record(tx);
          throw new Error('nothing to roll back');
        })
        .catch(() => undefined);
      return { tenantId: input.tenantId, version: 1, pins: [] };
    }),
  },
} as unknown as Router<never, AdminContext>;

const tenantId = () => crypto.randomUUID();

async function rows(staffId: string, target?: string) {
  const found = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select staff_id::text as staff_id, action, target, jsonb_typeof(detail) as kind,
              detail::text as detail
         from platform.staff_audit
        where staff_id = $1 and ($2::text is null or target = $2) order by at`,
      [staffId, target ?? null],
    ),
  );
  return found.map((r) => ({
    staff_id: String(r.staff_id),
    action: String(r.action),
    target: r.target === null ? null : String(r.target),
    kind: String(r.kind),
    detail: JSON.parse(String(r.detail)) as unknown,
  }));
}

describe('the staff audit', () => {
  let owner: StaffTestSession;
  let support: StaffTestSession;
  beforeAll(async () => {
    owner = await signInStaff('owner');
    support = await signInStaff('support');
  });
  const app = staffApp({ router, reportError: () => {} });

  it('names only procedures of the contract as read-only, and audits the rest', () => {
    expect([...READ_ONLY_PROCEDURES].filter((p) => !paths.includes(p))).toEqual([]);
    expect(changesSomething('tenants.create')).toBe(true);
    expect(changesSomething('support.start')).toBe(true);
    expect(changesSomething('tenants.list')).toBe(false);
    expect(paths.filter(changesSomething).length).toBeGreaterThan(10);
  });

  it('a changing procedure leaves exactly one row with staff id, procedure, target and input', async () => {
    const id = tenantId();
    const res = await app.call('overrides.setGrace', { tenantId: id, graceDays: 7 }, owner.cookie);
    expect(res.status).toBe(200);
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      staff_id: owner.staffId,
      action: 'overrides.setGrace',
      target: `tenant:${id}`,
      kind: 'object',
      detail: { input: { tenantId: id, graceDays: 7 } },
    });
  });

  it('a change sent as multipart leaves the same row: its target and input', async () => {
    // oRPC reads a `multipart/form-data` body as it reads JSON; the audit must read it too.
    const id = tenantId();
    const form = new FormData();
    form.set('data', JSON.stringify({ json: { tenantId: id, graceDays: 7 }, meta: [], maps: [] }));
    const res = await app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/overrides/setGrace`, {
        method: 'POST',
        headers: { origin: `https://${ADMIN_TEST_HOST}`, cookie: owner.cookie },
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ json: { tenantId: id } });
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      staff_id: owner.staffId,
      action: 'overrides.setGrace',
      target: `tenant:${id}`,
      detail: { input: { tenantId: id, graceDays: 7 } },
    });
  });

  it('a change audited in its own transaction leaves exactly one row', async () => {
    const id = tenantId();
    const input = { tenantId: id, key: 'builder', enabled: true };
    expect((await app.call('overrides.setFeature', input, owner.cookie)).status).toBe(200);
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ action: 'overrides.setFeature' });
  });

  it('a change whose transaction rolls back leaves none', async () => {
    const id = tenantId();
    const res = await app.call(
      'overrides.setLimit',
      { tenantId: id, key: 'seats', value: 3 },
      owner.cookie,
    );
    expect(res.status).toBe(500);
    expect(await rows(owner.staffId, `tenant:${id}`)).toHaveLength(0);
  });

  it('a change recorded in a transaction that rolled back, then retried, leaves exactly one row', async () => {
    const id = tenantId();
    const res = await app.call(
      'tenantConfig.draftDiscard',
      { tenantId: id, expectedRev: 0 },
      owner.cookie,
    );
    expect(res.status).toBe(200);
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ action: 'tenantConfig.draftDiscard' });
  });

  it('a success whose own audit rolled back still leaves exactly one row', async () => {
    const id = tenantId();
    const res = await app.call('upgrades.rollback', { tenantId: id }, owner.cookie);
    expect(res.status).toBe(200);
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ action: 'upgrades.rollback', target: `tenant:${id}` });
  });

  it('a failed procedure leaves none', async () => {
    const id = tenantId();
    const res = await app.call('overrides.setPlan', { tenantId: id, planKey: 'x' }, owner.cookie);
    expect(res.status).toBe(404);
    expect(await rows(owner.staffId, `tenant:${id}`)).toHaveLength(0);
  });

  it('a procedure refused at the gate leaves none', async () => {
    const id = tenantId();
    // support lacks plans.write.
    const refused = await app.call(
      'overrides.setPlan',
      { tenantId: id, planKey: 'x' },
      support.cookie,
    );
    expect(refused.status).toBe(403);
    // nobody signed in.
    const anonymous = await app.call('overrides.setGrace', { tenantId: id }, '');
    expect(anonymous.status).toBe(401);
    expect(await rows(support.staffId)).toHaveLength(0);
    const any = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where target = $1', [`tenant:${id}`]),
    );
    expect(any).toHaveLength(0);
  });

  it('a procedure that is refused as invalid leaves none, and a read leaves none', async () => {
    const plain = staffApp();
    const id = tenantId();
    // Every procedure has a handler now, so the refusal is the input's: not a tenant id (422), an
    // unknown tenant (404).
    expect((await plain.call('tenants.export', { tenantId: 'x' }, owner.cookie)).status).toBe(422);
    expect((await plain.call('tenants.export', { tenantId: id }, owner.cookie)).status).toBe(404);
    expect((await plain.call('staff.me', undefined, owner.cookie)).status).toBe(200);
    expect(await rows(owner.staffId, `tenant:${id}`)).toHaveLength(0);
    const me = await rows(owner.staffId);
    expect(me.filter((r) => r.action === 'staff.me' || r.action === 'tenants.export')).toEqual([]);
  });

  it('an input the database cannot store as sent still leaves its audit row', async () => {
    // `jsonb` refuses a NUL character and half a surrogate pair. The handler never sees the three
    // fields the contract does not know, so the change happens: it must not go unrecorded.
    const id = tenantId();
    const odd = {
      tenantId: id,
      graceDays: 7,
      note: 'a\u0000b',
      half: '\ud83d',
      'k\u0000': 1,
      // Six plain characters, no NUL: kept as they are.
      literal: '\\u0000',
    };
    const res = await app.call('overrides.setGrace', odd, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]?.detail).toMatchObject({
      input: {
        tenantId: id,
        graceDays: 7,
        note: 'a\uFFFDb',
        half: '\uFFFD',
        'k\uFFFD': 1,
        literal: '\\u0000',
      },
    });

    // A long text cut in the middle of a pair (the summary keeps 200 characters).
    const cut = tenantId();
    const long = `${'x'.repeat(199)}\u{1F600} and more`;
    const cutRes = await app.call(
      'overrides.setGrace',
      { tenantId: cut, graceDays: 7, note: long },
      owner.cookie,
    );
    expect(cutRes.status, JSON.stringify(cutRes.data)).toBe(200);
    const cutRows = await rows(owner.staffId, `tenant:${cut}`);
    expect(cutRows).toHaveLength(1);
    expect(cutRows[0]?.detail).toMatchObject({ input: { note: `${'x'.repeat(199)}\uFFFD…` } });

    // The target is built from the input too.
    const nul = `${tenantId()}\u0000`;
    const nulRes = await app.call(
      'overrides.setGrace',
      { tenantId: nul, graceDays: 7 },
      owner.cookie,
    );
    expect(nulRes.status, JSON.stringify(nulRes.data)).toBe(200);
    expect(await rows(owner.staffId, `tenant:${nul.replace('\u0000', '\uFFFD')}`)).toHaveLength(1);
  });

  it('a change sent as a form leaves the same row as one sent as JSON', async () => {
    // The router reads the input from the field `data` of a multipart body as well.
    const id = tenantId();
    const form = new FormData();
    form.set('data', JSON.stringify({ json: { tenantId: id, graceDays: 3 } }));
    const res = await app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/overrides/setGrace`, {
        method: 'POST',
        headers: { origin: `https://${ADMIN_TEST_HOST}`, cookie: owner.cookie },
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ json: { tenantId: id } });
    const found = await rows(owner.staffId, `tenant:${id}`);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      action: 'overrides.setGrace',
      target: `tenant:${id}`,
      detail: { input: { tenantId: id, graceDays: 3 } },
    });
  });

  it('makes text and JSON storable without touching what already is', () => {
    expect(storableText('a\u0000b\ud83d')).toBe('a\uFFFDb\uFFFD');
    expect(storableText('plain \u{1F600} \n\t')).toBe('plain \u{1F600} \n\t');
    expect(storableText('\udc00\ud83d\ud83d\ude00\ude00')).toBe('\uFFFD\uFFFD\u{1F600}\uFFFD');
    const kept = { 'a"b\\': 'line\nbreak \u0001 \\u0000 \\\\ud800 \u{1F600}', n: [1, null, true] };
    expect(storableJson(JSON.stringify(kept))).toBe(JSON.stringify(kept));
    expect(
      JSON.parse(storableJson(JSON.stringify({ 'k\u0000': ['\u0000', '\udc00x', '\\\u0000'] }))),
    ).toEqual({ 'k\uFFFD': ['\uFFFD', '\uFFFDx', '\\\uFFFD'] });
  });

  it('keeps a summary of the input, not the input', () => {
    const long = 'x'.repeat(500);
    expect(
      summarizeInput({ tenantId: 't', reason: long, ops: [{ a: 1 }], tenantIds: ['a', 'b'] }),
    ).toEqual({
      tenantId: 't',
      reason: `${'x'.repeat(200)}…`,
      ops: '[1 items]',
      tenantIds: ['a', 'b'],
    });
  });
});
