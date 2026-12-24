// What reacts to a saved record (docs/design/part-46.md D4): the registry alone; each entry the
// server registers, in tenants where it does and does not react; what the entries keep the assistant
// from doing unasked; and that a process which only loads the assistant knows them all.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { type DecideInput, decide, reactsTo } from '../../src/assistant/index.ts';
import { reactionNames, reactionRegistry } from '../../src/assistant/reactions.ts';
import { type Permit, ruleOf } from '../../src/assistant/rules/index.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindInbox } from '../../src/inbox/binding.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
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
/** The names of the brief's table. */
const NAMES = ['formula.recompute', 'inbox', 'records.links.apply', 'schedule', 'workflows'];
const root = join(import.meta.dirname, '../../../..');
const actor = { userId: null, staffId: null, requestId: 'reactions-test' };

/** What the assistant is told for a create and for an update of the type. */
const answers = async (ctx: TenantContext, typeId: string) => ({
  created: await reactsTo(ctx, typeId, 'created'),
  updated: await reactsTo(ctx, typeId, 'updated'),
});
const NOBODY = { created: false, updated: false };
const BOTH = { created: true, updated: true };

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
    expect(await registry.reactsTo(ctx, 'deal', 'updated')).toBe(true);
    expect(asked).toEqual([
      [ctx, 'deal', 'created'],
      [ctx, 'note', 'updated'],
      [ctx, 'deal', 'updated'],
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

  it('does not react without the feature', async () => {
    const off = { ...ctx, features: ctx.features.filter((key) => key !== 'workflows.core') };
    expect(await answers(off, DEAL)).toEqual(NOBODY);
    expect(await answers(off, COMPANY)).toEqual(NOBODY);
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

  it('a binding that cannot be read counts as a reaction', async () => {
    const broken = { ...ctx, db: { read: () => Promise.reject(new Error('no connection')) } };
    expect(await answers(broken as unknown as TenantContext, CONTACT)).toEqual(BOTH);
  });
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
