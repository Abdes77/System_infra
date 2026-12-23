// Frozen contract test: docs/contracts/tenancy.md §5 (R33). One write path: authorize, pre-commit
// checks, validate, apply, one audit row and the outbox rows, the change-log rows and the one
// tick of the change feed, all in one transaction.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, OutboxEvent, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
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
// The change feed of one transaction, found by its number (§5.1): `feed.ticks` is shared by every
// tenant and every file of the run, so a tick is counted by its transaction and tenant only.
const TXID = `select pg_current_xact_id()::text as txid`;
const CHANGE_LOG = `select tenant_id::text, type_id::text, record_id::text, subject, user_id::text,
  kind, version, to_jsonb(l)::text as whole from tenant.change_log l
  where txid = $1::bigint order by kind, subject`;
const TICKS = `select count(*)::int as n from feed.ticks where txid = $1::bigint
  and tenant_id = $2::uuid`;
const SECRET = 'A field value the change log never holds';
const TYPE_ID = newTenantId();
const RECORD_ID = newTenantId();
const USER_ID = newTenantId();
// A record event (with a value beside the ids and the version) and two subject events.
const NAMED_EVENTS = (mark: string): OutboxEvent[] => [
  {
    topic: 'record.updated',
    payload: { typeId: TYPE_ID, id: RECORD_ID, version: 4, name: SECRET, mark },
  },
  {
    topic: 'contract.everyone',
    payload: { mark, note: SECRET },
    feed: { subject: 'contract.all' },
  },
  {
    topic: 'contract.user',
    payload: { mark, note: SECRET },
    feed: { subject: 'contract.one', userId: USER_ID },
  },
];

// The outbox rows of the `named` events: their payload holds the request as `mark`. Like OUTBOX,
// both outbox tables are read, since the flag decides which one the rows go to (§5.2).
const NAMED = `select count(*)::int as n
  from (select * from tenant.outbox_v2 union all select * from tenant.outbox) o
  where payload->>'mark' = $1`;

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
  // `named` adds events that name a record or carry `feed`; their payload holds the request as
  // `mark`, not as `request` (so OUTBOX does not list them), and they give the change-log rows.
  async function commit(
    fail: typeof failing = {},
    topics = TOPICS,
    named: (request: string) => OutboxEvent[] = () => [],
  ) {
    const request = newTenantId();
    const extra = named(request);
    let txid = '0';
    const actor = { userId: newTenantId(), staffId: newTenantId(), requestId: request };
    const file = insertSql('files', tenantRows.files?.(tenant.tenantId).row ?? {});
    const detail = { request, nested: { list: [1, 'two', null] } };
    const change: Change<unknown> = {
      actor,
      action: ACTION,
      object: { kind: 'file', id: request },
      authorize: async (tx) => {
        txid = String((await tx.query(TXID))[0]?.txid);
        step('authorize');
      },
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
        return [...topics.map((topic) => ({ topic, payload: { request, topic } })), ...extra];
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
      feed: {
        changeLog: await c.query(CHANGE_LOG, [txid]),
        ticks: await countOrCode(c, TICKS, [txid, tenant.tenantId]),
        named: await countOrCode(c, NAMED, [request]),
      },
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
    const { request, actor, detail, result, stages, audit, outbox, files, feed } = await commit(
      {},
      TOPICS,
      NAMED_EVENTS,
    );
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
    // The change feed: one change-log row per event that names a record or carries `feed`, with
    // no value of the payload but the ids and the version, and exactly one tick (§5.1).
    expect(feed.named).toBe(3);
    const log = { tenant_id, whole: expect.any(String) };
    const subject = { ...log, type_id: null, record_id: null, kind: 'subject', version: null };
    expect(feed.changeLog).toEqual([
      { ...subject, subject: 'contract.all', user_id: null },
      { ...subject, subject: 'contract.one', user_id: USER_ID },
      {
        ...log,
        type_id: TYPE_ID,
        record_id: RECORD_ID,
        subject: null,
        user_id: null,
        kind: 'updated',
        version: 4,
      },
    ]);
    for (const row of feed.changeLog) {
      expect(String(row.whole)).not.toContain(SECRET);
      expect(String(row.whole)).not.toContain(request);
    }
    expect(feed.ticks).toBe(1);
  });

  it.each([
    ...STAGES.map((stage): [string, Error] => [stage, new Error(`thrown in ${stage}`)]),
    ['authorize', new erp.ForbiddenError()],
    ['validate', new erp.ValidationError([{ path: 'name', code: 'required' }])],
  ])(
    'a throw in %s reaches the caller as it is and leaves no row behind (§5.1, R33)',
    async (stage, error) => {
      const { result, stages, audit, outbox, files, feed } = await commit(
        { stage, error },
        TOPICS,
        NAMED_EVENTS,
      );
      expect(result).toEqual({ thrown: error });
      expect((result as { thrown: unknown }).thrown).toBe(error);
      expect(stages).toEqual(STAGES.slice(0, STAGES.indexOf(stage) + 1));
      expect({ audit, outbox, files }).toEqual({ audit: [], outbox: [], files: 0 });
      expect(feed).toEqual({ changeLog: [], ticks: 0, named: 0 });
    },
  );

  it('a change without an event is refused and leaves no row behind (§5.1, R33)', async () => {
    const { result, audit, outbox, files, feed } = await commit({}, []);
    expect((result as { thrown: unknown }).thrown).toBeInstanceOf(erp.InvalidChangeError);
    expect({ audit, outbox, files }).toEqual({ audit: [], outbox: [], files: 0 });
    expect(feed).toEqual({ changeLog: [], ticks: 0, named: 0 });
  });

  // [role, statement, the answer: refused, or `rows` for a count above zero]
  const READ = `select count(*)::int as n
    from (select id from tenant.audit_log_v2 union all select id from tenant.audit_log) a`;
  const WRITES = [`update tenant.audit_log set action = 'x'`, 'delete from tenant.audit_log'];
  it.each([
    ['client', READ, 'rows'],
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

  it.each(['audit_log_v2', 'audit_log'])(
    'the client with another tenant set reads none of the audit rows of this tenant in %s (§5.3, §2.4)',
    async (table) => {
      await commit();
      // One row of this tenant in each table, so the count of the other tenant has rows to miss.
      const id = newId();
      await inTenant(
        'migrator',
        tenant.target,
        tenant.tenantId,
        (c) =>
          c.query(
            `insert into tenant.${table} (tenant_id, id, action, object_kind, object_id)
             values ($1::uuid, $2::uuid, $3, 'contract', 'planted')`,
            [tenant.tenantId, id, ACTION],
          ),
        true,
      );
      const other = await createTestTenant({ database: tenant.databaseId });
      try {
        const planted = `select count(*)::int as n from tenant.${table} where id = $1::uuid`;
        const all = `select count(*)::int as n from tenant.${table}`;
        const own = await inTenant('client', tenant.target, tenant.tenantId, (c) =>
          countOrCode(c, planted, [id]),
        );
        const foreign = await inTenant('client', other.target, other.tenantId, async (c) => [
          await countOrCode(c, planted, [id]),
          await countOrCode(c, all),
        ]);
        expect(own).toBe(1);
        expect(foreign).toEqual([0, 0]);
      } finally {
        await purgeTenant(other.tenantId);
      }
    },
  );
});
