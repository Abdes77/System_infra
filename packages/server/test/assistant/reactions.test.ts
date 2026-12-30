// What reacts to a saved record (docs/design/part-46.md D4): the registry alone; each entry the
// server registers, in tenants where it does and does not react; what the entries keep the assistant
// from doing unasked; and that a process which only loads the assistant knows them all.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { type DecideInput, decide, reactsTo } from '../../src/assistant/index.ts';
import { REACTION_NAMES, reactionNames, reactionRegistry } from '../../src/assistant/reactions.ts';
import { type Permit, ruleOf } from '../../src/assistant/rules/index.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import { invoicingReact } from '../../src/invoicing/reaction.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { calendarsReact } from '../../src/schedule/calendars/sync.ts';
import { keyFor } from '../api-keys/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { COMPANY, crmWorkspace, DEAL, objectOf, type Workspace } from '../procedures/support.ts';
import { inChange } from '../schedule/support.ts';
import { contextOf } from './support.ts';

const typeOf = (key: string) => objectOf('record_type', key).id;
const CONTACT = typeOf('contact');
const NOTE = typeOf('note');
const BOOKING = typeOf('schedule_booking');
const CONVERSATION = typeOf('inbox_conversation');
const MESSAGE = typeOf('inbox_message');
const LEAD = typeOf('lead');
/** What must be registered before a "no" counts. */
const NAMES = [...REACTION_NAMES];
const root = join(import.meta.dirname, '../../../..');
const actor = { userId: null, staffId: null, requestId: 'reactions-test' };

/** What the assistant is told for a create and for an update of the type. */
const answers = async (ctx: TenantContext, typeId: string) => ({
  created: await reactsTo(ctx, typeId, 'created'),
  updated: await reactsTo(ctx, typeId, 'updated'),
});
const NOBODY = { created: false, updated: false };
const BOTH = { created: true, updated: true };

const roleWith = (key: string, rules: object) =>
  ({
    id: newId(),
    kind: 'role',
    key: `x_access_${key}`,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as unknown as ConfigObject;

// ---------- the registry alone ----------

describe('the registry', () => {
  const ctx = {} as TenantContext;
  const no = async () => false;

  it('says yes while nobody registered', async () => {
    expect(await reactionRegistry().reactsTo(ctx, 'deal', 'updated')).toBe(true);
  });

  it('says no only when every entry says no, and asks each with the type and the event', async () => {
    const registry = reactionRegistry();
    const asked: unknown[] = [];
    registry.register('first', no);
    registry.register('second', async (...args) => {
      asked.push(args);
      return args[1] === 'deal' && args[2] === 'updated';
    });
    registry.register('third', no);
    expect(await registry.reactsTo(ctx, 'deal', 'created')).toBe(false);
    expect(await registry.reactsTo(ctx, 'note', 'updated')).toBe(false);
    expect(await registry.reactsTo(ctx, 'deal', 'updated', ['name'])).toBe(true);
    expect(asked).toEqual([
      [ctx, 'deal', 'created'],
      [ctx, 'note', 'updated'],
      [ctx, 'deal', 'updated', ['name']],
    ]);
  });

  it('counts an entry that fails, or that answers anything but no, as yes', async () => {
    const failing = [
      async () => Promise.reject(new Error('no connection')),
      () => {
        throw new Error('at once');
      },
      async () => undefined,
      async () => null,
    ];
    for (const entry of failing) {
      const registry = reactionRegistry();
      registry.register('good', no);
      registry.register('odd', entry as never);
      expect(await registry.reactsTo(ctx, 'deal', 'created'), String(entry)).toBe(true);
    }
  });

  it('takes a name twice with the same function only', async () => {
    const registry = reactionRegistry();
    registry.register('one', no);
    registry.register('one', no);
    expect(registry.names()).toEqual(['one']);
    expect(() => registry.register('one', async () => false)).toThrow(
      /"one" is already registered/,
    );
    expect(await registry.reactsTo(ctx, 'deal', 'created')).toBe(false);
  });
});

describe('F-50: a process in which not every file that registers was loaded', () => {
  const ctx = {} as TenantContext;
  const no = async () => false;

  it('is told yes, whatever the entries that are there say', async () => {
    const registry = reactionRegistry(['access', 'workflows']);
    registry.register('workflows', no);
    expect(await registry.reactsTo(ctx, 'deal', 'updated')).toBe(true);
    registry.register('access', no);
    expect(await registry.reactsTo(ctx, 'deal', 'updated')).toBe(false);
  });
});

// ---------- the entries of the server ----------

/** A workflow on the records of a type that does nothing. */
function workflow(key: string, typeId: string, trigger: object, enabled = true): ConfigObject {
  const stepId = newId();
  return {
    id: newId(),
    kind: 'workflow',
    key: `x_reacts_${key}`,
    rev: 1,
    body: {
      name: { en: key },
      enabled,
      trigger: { kind: 'record', typeId, ...trigger },
      runAs: { kind: 'trigger' },
      start: stepId,
      steps: [{ id: stepId, type: 'condition', when: { formula: '1 = 1' } }],
    },
  } as ConfigObject;
}

/** A tenant with workflows on some types, its schedule and inbox bound during the test. */
let w: Workspace;
let ctx: TenantContext;

beforeAll(async () => {
  const companyName = objectOf('field', 'name', COMPANY).id;
  w = await crmWorkspace('standard', [
    workflow('created', DEAL, { on: ['created'] }),
    // Its fields and condition would keep it from starting; that is not looked at.
    workflow('updated', COMPANY, {
      on: ['updated'],
      fields: [companyName],
      when: { formula: '1 = 2' },
    }),
    workflow('deleted', CONTACT, { on: ['deleted'] }),
    workflow('disabled', NOTE, { on: ['created', 'updated'] }, false),
  ]);
  await overrideFeatures(w.tenantId, { 'workflows.core': true });
  ctx = await contextOf(w.members.admin.session, w.host);
}, 180_000);

describe('workflows', () => {
  it('reacts to the event its trigger names, whatever its fields and condition', async () => {
    expect(ctx.features).toContain('workflows.core');
    expect(await answers(ctx, DEAL)).toEqual({ created: true, updated: false });
    expect(await answers(ctx, COMPANY)).toEqual({ created: false, updated: true });
  });

  it('does not react for a workflow on deletes only, nor for a disabled one', async () => {
    expect(await answers(ctx, CONTACT)).toEqual(NOBODY);
    expect(await answers(ctx, NOTE)).toEqual(NOBODY);
  });

  // The job reads the tenant's features when it runs, which is after the save (F-56).
  it('says the same whatever features the request was read with', async () => {
    const off = { ...ctx, features: [] };
    for (const typeId of [DEAL, COMPANY, CONTACT, NOTE])
      expect(await answers(off, typeId), typeId).toEqual(await answers(ctx, typeId));
    expect(Object.values(await answers(off, DEAL))).toContain(true);
  });

  it('reacts from the moment a workflow is published, not while it is a draft', async () => {
    const draft = await getDraft(w.db);
    const { rev: _, ...object } = workflow('late', NOTE, { on: ['updated'] });
    const view = await applyDraftOps(w.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [{ op: 'add', object } as never],
    });
    expect(await answers(ctx, NOTE)).toEqual(NOBODY);
    await publish(w.db, actor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    expect(await answers(ctx, NOTE)).toEqual({ created: false, updated: true });
  }, 30_000);
});

describe('schedule and inbox', () => {
  const INBOX_TYPES = [CONVERSATION, MESSAGE, LEAD];

  it('do not react while they are not bound', async () => {
    for (const typeId of [BOOKING, ...INBOX_TYPES]) {
      expect(await answers(ctx, typeId), typeId).toEqual(NOBODY);
    }
  });

  it('the schedule reacts to its booking type only', async () => {
    await bindSchedule(w.db, actor, await publishedSchema(w.tenantId));
    expect(await answers(ctx, BOOKING)).toEqual(BOTH);
    for (const typeId of [...INBOX_TYPES, CONTACT]) {
      expect(await answers(ctx, typeId), typeId).toEqual(NOBODY);
    }
  });

  it('the inbox reacts to its three types only', async () => {
    await bindInbox(w.db, actor, await publishedSchema(w.tenantId));
    for (const typeId of INBOX_TYPES) expect(await answers(ctx, typeId), typeId).toEqual(BOTH);
    expect(await answers(ctx, CONTACT)).toEqual(NOBODY);
  });

  it('react while their binding is stale, because it may be bound again', async () => {
    const goneField = (table: string, type: string) =>
      inChange(w.db, (tx) =>
        tx.query(
          `update tenant.${table} set bindings = jsonb_set(bindings, $2::text[], to_jsonb($3::text))
            where tenant_id = $1::uuid`,
          [tx.tenantId, [type, 'fields', 'status'], newId()],
        ),
      );
    await goneField('schedule_settings', 'schedule_booking');
    await goneField('inbox_settings', 'inbox_conversation');
    expect(await answers(ctx, BOOKING)).toEqual(BOTH);
    expect(await answers(ctx, CONVERSATION)).toEqual(BOTH);
    expect(await answers(ctx, CONTACT)).toEqual(NOBODY);
  });

  // For every entry the jobs register nothing reacts to a contact here.
  it('F-50: a process that loads the jobs alone, which know no `access`, says yes', () => {
    const script = `
      await import('./packages/server/src/jobs/index.ts');
      const { getTenantDb } = await import('./packages/db/src/index.ts');
      const { reactionNames, reactsTo } = await import('./packages/server/src/assistant/reactions.ts');
      const tenant = { id: '${w.tenantId}' };
      const ctx = { tenant, db: getTenantDb(tenant.id), schema: { types: [] }, features: [] };
      const names = reactionNames();
      console.log('PART ' + JSON.stringify([names.length > 0, names.includes('access'),
        await reactsTo(ctx, '${CONTACT}', 'updated')]));
      process.exit(0);`;
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', script],
      { cwd: root, encoding: 'utf8' },
    );
    const line = run.stdout.split('\n').find((l) => l.startsWith('PART '));
    expect(line, run.stderr).toBe('PART [true,false,true]');
  }, 60_000);

  it('a binding that cannot be read counts as a reaction', async () => {
    const broken = { ...ctx, db: { read: () => Promise.reject(new Error('no connection')) } };
    expect(await answers(broken as unknown as TenantContext, CONTACT)).toEqual(BOTH);
  });
});

// ---------- what leaves the workspace, and stored totals (the merge of main) ----------

describe('webhooks', () => {
  let own: Workspace;
  let as: TenantContext;
  const cleared = () =>
    inChange(own.db, (tx) =>
      tx.query('delete from tenant.webhook_deliveries where tenant_id = $1::uuid', [tx.tenantId]),
    );
  const endpoint = (events: string[], typeIds: string[] | null, status = 'active') =>
    inChange(own.db, async (tx) => {
      await tx.query('delete from tenant.webhook_endpoints where tenant_id = $1::uuid', [
        tx.tenantId,
      ]);
      const { row } = tenantRows.webhook_endpoints(tx.tenantId);
      const { text, params } = insertSql('webhook_endpoints', {
        ...row,
        events,
        type_ids: typeIds,
        status,
      });
      return tx.query(text, params);
    });

  beforeAll(async () => {
    own = await crmWorkspace('standard');
    await overrideFeatures(own.tenantId, { 'webhooks.core': true });
    as = await contextOf(own.members.admin.session, own.host);
  }, 180_000);

  it('react to the events and the types an endpoint asks for', async () => {
    expect(as.features).toContain('webhooks.core');
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    await endpoint(['record.updated'], [DEAL]);
    expect(await answers(as, DEAL)).toEqual({ created: false, updated: true });
    expect(await answers(as, CONTACT)).toEqual(NOBODY);
    await endpoint(['record.created', 'record.updated'], null);
    expect(await answers(as, CONTACT)).toEqual(BOTH);
    // Another tenant's endpoint says nothing here.
    expect(await answers(ctx, CONTACT)).toEqual(NOBODY);
  });

  it('react while the endpoint is paused, and not once it is disabled', async () => {
    await endpoint(['record.updated'], null, 'paused');
    expect((await answers(as, DEAL)).updated).toBe(true);
    // F-56: the fan-out reads the tenant's features when it runs, not those of this request.
    const off = { ...as, features: as.features.filter((key) => key !== 'webhooks.core') };
    expect((await answers(off, DEAL)).updated).toBe(true);
    await endpoint(['record.updated'], null, 'disabled');
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    await endpoint(['record.deleted'], null);
    expect(await answers(as, DEAL)).toEqual(NOBODY);
  });

  it('F-56: react to an update while a call can wait that reads the record when it is made', async () => {
    // "Tell me about new deals" alone: the call for the creation may be a retry, or be held.
    for (const status of ['active', 'paused']) {
      await endpoint(['record.created'], [DEAL], status);
      expect(await answers(as, DEAL), status).toEqual(BOTH);
      expect(await answers(as, CONTACT), status).toEqual(NOBODY);
    }
    // The endpoint asks for nothing of the type any more, and a call it had still waits.
    await endpoint(['record.deleted'], null);
    for (const [status, updated] of [
      ['queued', true],
      ['held', true],
      ['delivered', false],
      ['expired', false],
    ] as const) {
      await cleared();
      const { row } = tenantRows.webhook_deliveries(own.tenantId);
      const { text, params } = insertSql('webhook_deliveries', { ...row, type_id: DEAL, status });
      await inChange(own.db, (tx) => tx.query(text, params));
      expect(await answers(as, DEAL), status).toEqual({ created: false, updated });
      expect(await answers(as, CONTACT), status).toEqual(NOBODY);
    }
    await cleared();
  });
});

describe('F-58: an API key', () => {
  it('reacts to every type its role can read, while it works', async () => {
    const deals = roleWith('deals', { [DEAL]: { read: { allow: true } } });
    const writes = roleWith('writes', { [DEAL]: { create: { allow: true } } });
    const own = await crmWorkspace('standard', [deals, writes]);
    const as = await contextOf(own.members.admin.session, own.host);
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    // One that ended, one that was taken back, one of a role that is gone, one that only writes.
    await keyFor(own, deals.id, { expiresAt: new Date(Date.now() - 60_000) });
    await keyFor(own, deals.id, { status: 'revoked' });
    await keyFor(own, newId());
    await keyFor(own, writes.id);
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    await keyFor(own, deals.id);
    expect(await answers(as, DEAL)).toEqual(BOTH);
    expect(await answers(as, CONTACT)).toEqual(NOBODY);
    // Another tenant's key says nothing here.
    const other = await crmWorkspace('standard');
    const there = await contextOf(other.members.admin.session, other.host);
    expect(await answers(there, DEAL)).toEqual(NOBODY);
  }, 60_000);
});

describe('the outside calendar', () => {
  it('reacts to a booking by itself, and to nothing without its feature', async () => {
    // Alone: the entry `schedule` says yes to the same type.
    const alone = reactionRegistry();
    alone.register('schedule.calendars', calendarsReact);
    const own = await crmWorkspace('standard');
    const as = await contextOf(own.members.admin.session, own.host);
    const on = { ...as, features: [...as.features, 'schedule.calendars'] } as TenantContext;
    expect(await alone.reactsTo(on, BOOKING, 'updated')).toBe(false);
    await bindSchedule(own.db, actor, await publishedSchema(own.tenantId));
    expect(await alone.reactsTo(on, BOOKING, 'updated')).toBe(true);
    expect(await alone.reactsTo(on, BOOKING, 'created')).toBe(true);
    expect(await alone.reactsTo(on, CONTACT, 'updated')).toBe(false);
    const off = { ...on, features: on.features.filter((key) => key !== 'schedule.calendars') };
    expect(await alone.reactsTo(off, BOOKING, 'updated')).toBe(false);
  }, 60_000);
});

describe('invoicing', () => {
  // The job writes the amounts and a version of the draft, with events of their own.
  it('reacts to an invoice and its lines, whatever the features, and to nothing an invoice names', async () => {
    const off = { ...ctx, features: [] };
    for (const key of ['invoice', 'invoice_line']) {
      expect(await answers(ctx, typeOf(key)), key).toEqual(BOTH);
      expect(await answers(off, typeOf(key)), key).toEqual(BOTH);
    }
    expect(await answers(ctx, typeOf('product'))).toEqual(NOBODY);
  });

  it('reacts to a saved invoice and to its lines, whose figures the job writes again', async () => {
    const alone = reactionRegistry();
    alone.register('invoicing.recalc', invoicingReact);
    const own = await crmWorkspace('standard');
    const as = await contextOf(own.members.admin.session, own.host);
    for (const typeId of [typeOf('invoice'), typeOf('invoice_line')]) {
      expect(await answers(as, typeId), typeId).toEqual(BOTH);
      expect(await alone.reactsTo(as, typeId, 'updated'), typeId).toBe(true);
      // The job reads the features when it runs, not those of this request.
      expect(await alone.reactsTo({ ...as, features: [] }, typeId, 'created'), typeId).toBe(true);
    }
    for (const typeId of [typeOf('product'), COMPANY, CONTACT]) {
      expect(await answers(as, typeId), typeId).toEqual(NOBODY);
    }
    // A workspace without the invoice types.
    const without = { ...as, schema: { ...as.schema, types: [] } } as TenantContext;
    expect(await alone.reactsTo(without, typeOf('invoice'), 'updated')).toBe(false);
  }, 60_000);
});

// ---------- a run that is not over, and who may read (TAS8S11r) ----------

/** A record type no other type is linked with, with one field and a computed one. */
const ALONE = newId();
const ALONE_NAME = newId();
const ALONE_TWICE = newId();
const aloneType = [
  {
    id: ALONE,
    kind: 'record_type',
    key: 'x_alone',
    rev: 1,
    body: { name: { en: 'Alone' }, pluralName: { en: 'Alones' }, storage: 'json' },
  },
  {
    id: ALONE_NAME,
    kind: 'field',
    key: 'x_alone_number',
    rev: 1,
    body: { typeId: ALONE, type: 'number', name: { en: 'Number' }, order: 1 },
  },
  {
    id: ALONE_TWICE,
    kind: 'field',
    key: 'x_alone_twice',
    rev: 1,
    body: {
      typeId: ALONE,
      type: 'number',
      name: { en: 'Twice' },
      order: 2,
      computed: { formula: 'x_alone_number * 2' },
    },
  },
] as unknown as ConfigObject[];

describe('F-39: a workflow run that is not over', () => {
  let own: Workspace;
  let as: TenantContext;
  /** A run in `status` on a record of `typeId`, of a workflow with `steps`; the way to end it. */
  async function run(status: string, typeId: string | null, steps: object[] = []) {
    const [id, workflowId, hash] = [newId(), newId(), `h-${newId()}`];
    await inChange(own.db, async (tx) => {
      await tx.query(
        `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
         values ($1::uuid, $2::uuid, $3, $4::jsonb)`,
        [tx.tenantId, workflowId, hash, JSON.stringify({ steps })],
      );
      return tx.query(
        `insert into tenant.workflow_runs (tenant_id, id, workflow_id, def_hash, config_version,
           trigger_kind, trigger_key, type_id, record_id, principal_kind, principal_role_id, status)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 1, 'button', $5, $6::uuid, $7::uuid, 'role',
                 $8::uuid, $9)`,
        [
          tx.tenantId,
          id,
          workflowId,
          hash,
          `btn:${id}`,
          typeId,
          typeId && newId(),
          newId(),
          status,
        ],
      );
    });
    return (to: string) =>
      inChange(own.db, (tx) =>
        tx.query(
          `update tenant.workflow_runs set status = $3, finished_at = now()
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id, to],
        ),
      );
  }

  beforeAll(async () => {
    own = await crmWorkspace('standard', aloneType);
    await overrideFeatures(own.tenantId, { 'workflows.core': true });
    as = await contextOf(own.members.admin.session, own.host);
  }, 180_000);

  it('reacts to every save its next step could read, until it is over', async () => {
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    for (const status of ['waiting', 'running', 'paused']) {
      const end = await run(status, DEAL);
      expect(await answers(as, DEAL), status).toEqual(BOTH);
      // A formula and a template read what the deal is linked with.
      expect(await answers(as, COMPANY), status).toEqual(BOTH);
      expect(await answers(as, ALONE), status).toEqual(NOBODY);
      await end('done');
      expect(await answers(as, DEAL), status).toEqual(NOBODY);
    }
    for (const status of ['done', 'failed', 'cancelled']) await run(status, DEAL);
    expect(await answers(as, DEAL)).toEqual(NOBODY);
  });

  it('reacts to the types its steps name, also without a record of its own', async () => {
    const end = await run('waiting', null, [
      { id: newId(), type: 'wait', hours: 1 },
      { id: newId(), type: 'updateRecord', target: { kind: 'formula', typeId: ALONE } },
    ]);
    expect(await answers(as, ALONE)).toEqual(BOTH);
    expect(await answers(as, DEAL)).toEqual(NOBODY);
    await end('cancelled');
    expect(await answers(as, ALONE)).toEqual(NOBODY);
  });

  it('of another tenant is nothing to this one', async () => {
    const end = await run('waiting', CONTACT);
    expect(await answers(as, CONTACT)).toEqual(BOTH);
    expect(await answers(ctx, CONTACT)).toEqual(NOBODY);
    await end('done');
  });
});

describe('F-40: a field that decides who may see a record', () => {
  const STAGE = objectOf('field', 'stage', DEAL).id;
  const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
  const DEAL_NAME = objectOf('field', 'name', DEAL).id;
  const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
  const isWon = {
    v: 1,
    root: { op: 'not', arg: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
  };
  const contextWith = async (role: ConfigObject) => {
    const own = await crmWorkspace('standard', [...aloneType, role]);
    return contextOf(own.members.admin.session, own.host);
  };
  const updated = (as: TenantContext, typeId: string, fieldIds?: string[]) =>
    reactsTo(as, typeId, 'updated', fieldIds);

  it('is asked in an update, for the condition of any role and any of its actions', async () => {
    for (const action of ['read', 'update', 'delete']) {
      const as = await contextWith(
        roleWith(action, {
          [DEAL]: { read: { allow: true }, [action]: { allow: true, when: isWon } },
        }),
      );
      expect(await updated(as, DEAL, [STAGE]), action).toBe(true);
      expect(await updated(as, DEAL, [DEAL_NAME, STAGE]), action).toBe(true);
      expect(await updated(as, DEAL, [DEAL_NAME]), action).toBe(false);
      // Who does not say which fields is asked for all.
      expect(await updated(as, DEAL), action).toBe(true);
      expect(await updated(as, COMPANY), action).toBe(false);
      expect(await reactsTo(as, DEAL, 'created'), action).toBe(false);
    }
  }, 60_000);

  it('is asked for a link a rule follows', async () => {
    const as = await contextWith(
      roleWith('via', {
        [COMPANY]: { read: { allow: true } },
        [DEAL]: { read: { allow: true, via: [{ field: DEAL_COMPANY }] } },
      }),
    );
    expect(await updated(as, DEAL, [DEAL_COMPANY])).toBe(true);
    expect(await updated(as, DEAL, [STAGE])).toBe(false);
  }, 60_000);

  it('is asked for what a rule wants of the record a link leads to', async () => {
    // Who may update the company sees its deals: the update rule of the company decides too.
    const named = {
      v: 1,
      root: { op: 'eq', left: { field: COMPANY_NAME }, right: { value: 'A' } },
    };
    const as = await contextWith(
      roleWith('via_update', {
        [COMPANY]: { read: { allow: true }, update: { allow: true, when: named } },
        [DEAL]: { read: { allow: true, via: [{ field: DEAL_COMPANY, action: 'update' }] } },
      }),
    );
    expect(await updated(as, DEAL, [DEAL_COMPANY])).toBe(true);
    expect(await updated(as, COMPANY, [COMPANY_NAME])).toBe(true);
    expect(await updated(as, DEAL, [STAGE])).toBe(false);
  }, 60_000);

  it('is asked for every field when the condition reads a computed one', async () => {
    const big = { v: 1, root: { op: 'gt', left: { field: ALONE_TWICE }, right: { value: 10 } } };
    const as = await contextWith(
      roleWith('computed', { [ALONE]: { read: { allow: true, when: big } } }),
    );
    expect(await updated(as, ALONE, [ALONE_NAME])).toBe(true);
    expect(await updated(as, DEAL, [STAGE])).toBe(true);
  }, 60_000);

  it('F-51: is asked for a new record too when the condition reads a computed one', async () => {
    // The template's total of a quote is summed from its lines.
    const [quote, line] = [typeOf('quote'), typeOf('quote_line')];
    const total = objectOf('field', 'total', quote).id;
    const some = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: total } } } };
    const as = await contextWith(
      roleWith('sum', { [quote]: { read: { allow: true, when: some } } }),
    );
    // A new line gives a quote its total, which lets the role see it.
    expect(await reactsTo(as, line, 'created', [objectOf('field', 'quote', line).id])).toBe(true);
    // A role that reads no computed field: a new record moves nobody else's.
    const plain = await contextWith(
      roleWith('plain', { [DEAL]: { read: { allow: true, when: isWon } } }),
    );
    expect(await reactsTo(plain, DEAL, 'created', [STAGE])).toBe(false);
  }, 60_000);

  it('F-95: is asked for the condition of a named action too', async () => {
    // Who may export a deal (CSV, PDF) is a right of its own, finer than reading it.
    for (const rule of [
      { allow: true, when: isWon },
      { allow: true, via: [{ field: DEAL_COMPANY }] },
    ]) {
      const field = 'when' in rule ? STAGE : DEAL_COMPANY;
      const as = await contextWith(
        roleWith('named', {
          [COMPANY]: { read: { allow: true } },
          [DEAL]: { read: { allow: true }, actions: { export: rule } },
        }),
      );
      expect(await updated(as, DEAL, [field])).toBe(true);
      expect(await updated(as, DEAL)).toBe(true);
      expect(await updated(as, DEAL, [DEAL_NAME])).toBe(false);
      expect(await updated(as, COMPANY)).toBe(false);
      expect(await reactsTo(as, DEAL, 'created', [field])).toBe(false);
    }
    // A named action that allows nothing tells no record from another.
    const off = await contextWith(
      roleWith('refused', {
        [DEAL]: { read: { allow: true }, actions: { export: { allow: false, when: isWon } } },
      }),
    );
    expect(await updated(off, DEAL, [STAGE])).toBe(false);
  }, 60_000);

  it('is not asked without such a role, nor for the owner of the system', async () => {
    const mine = {
      v: 1,
      root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    };
    const as = await contextWith(
      roleWith('own', { [DEAL]: { read: { allow: true, when: mine } } }),
    );
    expect(await updated(as, DEAL)).toBe(false);
  }, 60_000);
});

// ---------- what this keeps from happening ----------

describe('an unasked save', () => {
  /** `decide` for an update the user's words named, where only what reacts can still ask. */
  const decided = async (typeId: string, fieldId: string, value: unknown) => {
    const recordId = newId();
    const values = [{ fieldId, value }];
    const permit: Permit = {
      source: 'words',
      changes: [{ kind: 'update', typeId, recordId, values, used: false }],
    };
    const rule = ruleOf('records.update');
    if (rule?.class !== 'write' || !rule.covers) throw new Error('records.update has no covers');
    const entry = rule.covers(permit, {
      typeId,
      id: recordId,
      commandId: newId(),
      expectedVersion: 1,
      values: { [fieldId]: value },
    });
    const input: DecideInput = {
      class: rule.class,
      mode: 'on',
      autosave: true,
      askBeforeSaving: false,
      covered: entry !== null,
      reacts: await reactsTo(ctx, typeId, 'updated'),
      savesInTurn: 0,
      dayAllowed: true,
    };
    return { covered: input.covered, reacts: input.reacts, decision: decide(input) };
  };
  const ASKED = { covered: true, reacts: true, decision: 'ask' };
  const field = (typeId: string, key: string) => objectOf('field', key, typeId).id;

  beforeAll(async () => {
    const schema = await publishedSchema(w.tenantId);
    await bindSchedule(w.db, actor, schema);
    await bindInbox(w.db, actor, schema);
  });

  it('an unasked update cannot cancel a booking', async () => {
    expect(await decided(BOOKING, field(BOOKING, 'status'), 'cancelled')).toEqual(ASKED);
  });

  it('an unasked update cannot close a conversation or change a lead', async () => {
    const status = field(CONVERSATION, 'status');
    expect(await decided(CONVERSATION, status, 'closed')).toEqual(ASKED);
    expect(await decided(LEAD, field(LEAD, 'name'), 'Pat')).toEqual(ASKED);
  });

  it('the same update of a type nothing reacts to runs', async () => {
    const name = objectOf('field', 'first_name', CONTACT).id;
    expect(await decided(CONTACT, name, 'Pat')).toEqual({
      covered: true,
      reacts: false,
      decision: 'run',
    });
  });
});

// ---------- every process ----------

describe('the names', () => {
  it('are those of the table in a process that loads only the assistant', () => {
    const script = `
      await import('./packages/server/src/assistant/index.ts');
      const { reactionNames } = await import('./packages/server/src/assistant/reactions.ts');
      console.log('NAMES ' + JSON.stringify(reactionNames()));
      process.exit(0);`;
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '--eval', script],
      { cwd: root, encoding: 'utf8' },
    );
    const line = run.stdout.split('\n').find((l) => l.startsWith('NAMES '));
    expect(line, run.stderr).toBe(`NAMES ${JSON.stringify(NAMES)}`);
    // The entries tried above are the same ones.
    expect(reactionNames()).toEqual(NAMES);
  }, 60_000);
});
