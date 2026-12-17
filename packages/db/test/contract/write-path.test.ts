// Frozen contract test: docs/contracts/tenancy.md §5 (R33). One write path: authorize, pre-commit
// checks, validate, apply, one audit row and the outbox rows, all in one transaction.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, TestTenant } from '../../src/contract.ts';
import * as erp from '../../src/index.ts';
import { createTestTenant, newTenantId, purgeTenant } from '../../src/testing.ts';
import { tenantRows } from '../tenant-rows.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './support.ts';

const STAGES = ['authorize', 'check', 'validate', 'apply', 'audit', 'events'];
const ACTION = 'contract.write';
const TOPICS = ['contract.first', 'contract.second'];
const CONTEXT = `select current_setting('app.tenant_id', true) as tenant,
  current_setting('transaction_read_only') as read_only`;
const AUDIT = `select tenant_id::text, id::text, actor_user_id::text, actor_staff_id::text, action,
  object_kind, object_id, detail::text, request_id, abs(extract(epoch from now() - at)) < 300 as new
  from (select * from tenant.audit_log_v2 union all select * from tenant.audit_log) a
  where request_id = $1`;
const OUTBOX = `select tenant_id::text, topic, payload::text, attempts, processed_at is null as open,
  available_at <= now() as due, abs(extract(epoch from now() - created_at)) < 300 as new
  from (select * from tenant.outbox_v2 union all select * from tenant.outbox) o
  where payload->>'request' = $1 order by topic`;
const FILES = `select count(*)::int as n from tenant.files where id = ($1::jsonb->>'id')::uuid`;

describe('commitChange', () => {
  let tenant: TestTenant;
  let removeCheck = () => {};
  const log: string[] = [];
  const failing: { stage?: string; error?: Error } = {};
  const step = (stage: string) => {
    log.push(stage);
    if (failing.stage === stage) throw failing.error;
  };
  // Commits a change that writes one file row and logs its stages; `fail` makes one stage throw.
  async function commit(fail: typeof failing = {}, topics = TOPICS) {
    const request = newTenantId();
    const actor = { userId: newTenantId(), staffId: newTenantId(), requestId: request };
    const file = insertSql('files', tenantRows.files?.(tenant.tenantId).row ?? {});
    const detail = { request, nested: { list: [1, 'two', null] } };
    const change: Change<unknown> = {
      actor,
      action: ACTION,
      object: { kind: 'file', id: request },
      authorize: async () => step('authorize'),
      validate: async () => step('validate'),
      apply: async (tx) => {
        step('apply');
        await tx.query(file.text, file.params);
        return (await tx.query(CONTEXT))[0];
      },
      audit: () => {
        step('audit');
        return detail;
      },
      events: () => {
        step('events');
        return topics.map((topic) => ({ topic, payload: { request, topic } }));
      },
    };
    log.length = 0;
    Object.assign(failing, { stage: undefined, error: undefined }, fail);
    const done = erp.commitChange(erp.getTenantDb(tenant.tenantId), change);
    const result = await done.catch((e: unknown) => ({ thrown: e }));
    failing.stage = undefined;
    const stored = await inTenant('admin', tenant.target, tenant.tenantId, async (c) => ({
      audit: await c.query(AUDIT, [request]),
      outbox: await c.query(OUTBOX, [request]),
      files: await countOrCode(c, FILES, file.params),
    }));
    return { request, actor, detail, result, stages: [...log], ...stored };
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    removeCheck = erp.registerPreCommitCheck(async (c) => {
      if (c.action === ACTION) step('check');
    });
  });
  afterAll(async () => {
    removeCheck();
    await purgeTenant(tenant.tenantId);
  });

  it('runs the stages in order in one writable transaction of the tenant, returns what apply returns, and stores the audit row and one outbox row per event (§5.1, §5.2, R33)', async () => {
    const { tenantId: tenant_id } = tenant;
    const { request, actor, detail, result, stages, audit, outbox, files } = await commit();
    expect(stages).toEqual(STAGES);
    expect(result).toEqual({ tenant: tenant_id, read_only: 'off' });
    expect(files).toBe(1);
    const row = {
      tenant_id,
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      action: ACTION,
      new: true,
    };
    const about = { object_kind: 'file', object_id: request, request_id: request };
    const by = { actor_user_id: actor.userId, actor_staff_id: actor.staffId };
    expect(audit).toEqual([{ ...row, ...about, ...by, detail: expect.any(String) }]);
    expect(JSON.parse(String(audit[0]?.detail))).toEqual(detail);
    const event = { tenant_id, attempts: 0, open: true, due: true, new: true };
    const sent = outbox.map((o) => ({ ...o, payload: JSON.parse(String(o.payload)) }));
    expect(sent).toEqual(TOPICS.map((topic) => ({ ...event, topic, payload: { request, topic } })));
  });

  it.each([
    ...STAGES.map((stage): [string, Error] => [stage, new Error(`thrown in ${stage}`)]),
    ['authorize', new erp.ForbiddenError()],
    ['validate', new erp.ValidationError([{ path: 'name', code: 'required' }])],
  ])(
    'a throw in %s reaches the caller as it is and leaves no row behind (§5.1, R33)',
    async (stage, error) => {
      const { result, stages, audit, outbox, files } = await commit({ stage, error });
      expect(result).toEqual({ thrown: error });
      expect((result as { thrown: unknown }).thrown).toBe(error);
      expect(stages).toEqual(STAGES.slice(0, STAGES.indexOf(stage) + 1));
      expect({ audit, outbox, files }).toEqual({ audit: [], outbox: [], files: 0 });
    },
  );

  it('a change without an event is refused and leaves no row behind (§5.1, R33)', async () => {
    const { result, audit, outbox, files } = await commit({}, []);
    expect((result as { thrown: unknown }).thrown).toBeInstanceOf(erp.InvalidChangeError);
    expect({ audit, outbox, files }).toEqual({ audit: [], outbox: [], files: 0 });
  });

  // [role, statement, the answer: refused, or `rows` for a count above zero]
  const READ = `select count(*)::int as n
    from (select id from tenant.audit_log_v2 union all select id from tenant.audit_log) a`;
  const WRITES = [`update tenant.audit_log set action = 'x'`, 'delete from tenant.audit_log'];
  it.each([
    ['client', READ, DENIED],
    ['admin', READ, 'rows'],
    ...[...WRITES, 'truncate tenant.audit_log'].flatMap((text) => [
      ['client', text, DENIED] as const,
      ['admin', text, DENIED] as const,
    ]),
  ] as const)('audit rows as erp_%s: "%s" is %s (§5.3, R33)', async (role, text, expected) => {
    await commit();
    const got = await inTenant(role, tenant.target, tenant.tenantId, (c) => countOrCode(c, text));
    expect(typeof got === 'number' && got > 0 ? 'rows' : got).toBe(expected);
  });
});
