// Saving without asking (TAS1S08): the one change that the user's words order is saved at once when
// their switch is off, and everything else is a card, whatever dies, changes or runs beside it. The
// workspace, the turns, the permit's reader and the record store are real; the model, the staff's
// switch and the published options are stand-ins. What happens "in between" runs in a check that
// `commitChange` makes before it writes, or when the staff's switch is read.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { Values, ValuesPatch } from '@erp/records';
import { call as callProcedure } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { insertSql } from '../../../db/test/contract/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { setMockFixtures, setModelTurnListenerForTests } from '../../src/adapters/model.ts';
import { dismissProposal, type ProposalAction } from '../../src/ai/actions.ts';
import { digestOf } from '../../src/ai/conversations.ts';
import { PRESS_WAIT_S } from '../../src/ai/evidence.ts';
import {
  beginProposal,
  finishProposal,
  type ProposalRow,
  reopenProposal,
} from '../../src/ai/proposals.ts';
import { countDailyKey, fillDailyKey } from '../../src/ai-limit.ts';
import { savesKey } from '../../src/assistant/index.ts';
import type { PermitAnswer } from '../../src/assistant/permit.ts';
import { registerRecordReaction } from '../../src/assistant/reactions.ts';
import { assistantState } from '../../src/assistant/state.ts';
import { finishUnasked } from '../../src/assistant/turns/autosave.ts';
import { callClock, NO_SAVE_AFTER_MS } from '../../src/assistant/turns/budget.ts';
import { permitOf } from '../../src/assistant/turns/permit.ts';
import { storeInTurn, turnProposals } from '../../src/assistant/turns/proposals.ts';
import { resumeTurn } from '../../src/assistant/turns/resume.ts';
import { cancelTurn, readTurn, takeLease } from '../../src/assistant/turns/store.ts';
import { registerAssistantTools } from '../../src/assistant/turns/tools.ts';
import { answerYes } from '../../src/assistant/turns/yes.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { procedures } from '../../src/procedures/index.ts';
import { grant } from '../ai/support.ts';
import { inChange } from '../schedule/support.ts';
import {
  create,
  fieldId,
  forget,
  type PermitWorld,
  permitWorld,
  turnOf,
  typeId,
  update,
} from './permit-support.ts';
import {
  asOwner,
  caller,
  changeRow,
  endedOf,
  leasedTurn,
  leaseOver,
  pressConfirm,
  type TestRun,
  type TurnUser,
  toolRun,
} from './turns-support.ts';

const stand = vi.hoisted(() => ({
  mode: 'on' as 'on' | 'ask_always' | 'read_only' | 'off',
  /** Runs once, the next time the staff's switch is read. */
  onMode: null as null | (() => Promise<unknown>),
  counterDown: false,
  /** New labels of options, by the id of the field: they are published after the request began. */
  options: {} as Record<string, { id: string; label: Record<string, string> }[]>,
}));
vi.mock('../../src/assistant/mode.ts', () => ({
  assistantMode: async () => {
    const run = stand.onMode;
    stand.onMode = null;
    await run?.();
    return stand.mode;
  },
}));
vi.mock('../../src/ai-limit.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/ai-limit.ts')>();
  const countDailyKey: typeof real.countDailyKey = async (key, ...more) => {
    if (stand.counterDown && key.startsWith('assistant-saves:')) throw new Error('store down');
    return real.countDailyKey(key, ...more);
  };
  return { ...real, countDailyKey };
});
vi.mock('../../src/role-access.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/role-access.ts')>();
  const publishedConfig: typeof real.publishedConfig = async (tenantId) => {
    const found = await real.publishedConfig(tenantId);
    if (!found) return found;
    const objects = found.effective.objects.map((each) => {
      const options = stand.options[each.id];
      return options ? { ...each, body: { ...(each.body as object), options } } : each;
    });
    return { ...found, effective: { ...found.effective, objects } as never };
  };
  return { ...real, publishedConfig };
});
vi.setConfig({ testTimeout: 60_000 });

// ---------- the workspace ----------

type Change = PermitAnswer['changes'][number];
const FEATURES = [
  'ai.chat',
  'ai.history',
  'ai.actions',
  'assistant.core',
  'assistant.autosave',
  'workflows.core',
];
const STEP = newId();
/** Runs when a contact is created. */
const WORKFLOW = {
  id: newId(),
  kind: 'workflow',
  key: 'x_on_contact',
  rev: 1,
  body: {
    name: { en: 'Greet' },
    enabled: true,
    trigger: { kind: 'record', typeId: typeId('contact'), on: ['created'] },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [{ id: STEP, type: 'condition', when: { formula: '1 = 1' } }],
  },
} as ConfigObject;

let world: PermitWorld;
let me: TenantContext;
let user: TurnUser;
/** The requests for a permit. */
let asked = 0;
/** Something reacts to every save from now on, as a new workflow or webhook would. */
let reacts = false;
registerRecordReaction('x_autosave_test', async () => reacts);

/** What happens before the next write of an action, once each. */
const before = new Map<string, () => Promise<unknown>>();
const unregister = registerPreCommitCheck(async ({ action }) => {
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
const dies = async () => {
  throw new Error('killed');
};

const setAsking = (asks: boolean) =>
  asOwner(
    user.tenantId,
    `insert into tenant.assistant_settings (tenant_id, user_id, ask_before_saving)
     values ($1::uuid, $2::uuid, $3::boolean)
     on conflict (tenant_id, user_id) do update set ask_before_saving = excluded.ask_before_saving`,
    [user.userId, asks],
  );
/** The user holds these roles from now on, and no cache still says otherwise. */
const setRoles = async (roleIds: readonly string[]) => {
  await setUserRoles(user.db, user.actor, user.userId, roleIds);
  resetLoaderCaches();
};
const setFeature = (on: boolean, key = 'assistant.autosave') => grant(user.tenantId, { [key]: on });

beforeAll(async () => {
  world = await permitWorld([WORKFLOW]);
  user = world.as.all.user;
  await grant(user.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  const { ctx } = world.as.all;
  me = { ...ctx, features: [...new Set([...ctx.features, ...FEATURES])] } as TenantContext;
  // The process still holds the features of before.
  await me.runtimeNow?.({ fresh: true });
}, 120_000);
beforeEach(async () => {
  asked = 0;
  setModelTurnListenerForTests(() => {
    asked += 1;
  });
  await setAsking(false);
});
afterEach(async () => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  Object.assign(stand, { mode: 'on', onMode: null, counterDown: false, options: {} });
  reacts = false;
  const left = [...before.keys()];
  before.clear();
  await forget(user);
  expect(left).toEqual([]);
});
afterAll(unregister);

// ---------- turns ----------

const NAME = fieldId('deal.Name');
const STAGE = fieldId('deal.Stage');
const PROJECT = fieldId('project.Name');
let names = 0;
/** A name nobody has yet: one word with a capital. */
const fresh = () => {
  names += 1;
  return `Zed${[...String(names).padStart(3, '0')].map((d) => 'bcdfghklmn'[Number(d)]).join('')}`;
};

/** A turn with a message, and what the model answers when it is asked for the permit. */
async function turn(
  text: string,
  change: Change | null,
  place?: { typeId: string; recordId: string },
) {
  setMockFixtures([{ match: '', steps: [{ object: { changes: change ? [change] : [] } }] }]);
  const held = await leasedTurn(user, {
    ...turnOf({ text, ...(place ? { place } : {}) }),
    accessDigest: digestOf(me),
  });
  const run = runOf(held);
  return { run, call: caller(me, run), id: held.row.id };
}
type Turn = Awaited<ReturnType<typeof turn>>;
const runOf = (held: TestRun['held'], over: Partial<TestRun> = {}, ctx = me) =>
  toolRun(held, {
    deps: { state: (o) => assistantState(ctx, o), text: async () => 'Stopped.' },
    ...over,
  });

/** A turn that orders `Stage: Lost` of a new deal, and the call that proposes it. */
async function lost(over: Partial<{ name: string; text: string; record: string }> = {}) {
  const name = over.name ?? fresh();
  const id = await world.add('deal', name);
  const record = over.record ?? name;
  const text = over.text ?? `Set deal ${name} stage to Lost`;
  const place = record === 'this' ? { typeId: typeId('deal'), recordId: id } : undefined;
  const of = await turn(text, update(record, { Stage: 'Lost' }, 'deal'), place);
  const input = { typeId: typeId('deal'), id, expectedVersion: 1, values: { [STAGE]: 'lost' } };
  return { ...of, name, id, turnId: of.id, input };
}
const propose = ({ call, input }: { call: Turn['call']; input: unknown }) =>
  call('propose_update', input);

const rowsOf = (turnId: string) => turnProposals(user.db, user.userId, turnId);
async function rowOf(turnId: string): Promise<ProposalRow> {
  const [row, ...more] = await rowsOf(turnId);
  if (!row || more.length > 0) throw new Error(`the turn has ${more.length} more proposals`);
  return row;
}
async function savesOf(turnId: string): Promise<number> {
  const [found] = await asOwner<{ n: number }>(
    user.tenantId,
    `select count(*)::int as n from tenant.record_versions v
       join tenant.ai_proposals p on p.tenant_id = v.tenant_id and p.command_id = v.command_id
      where v.tenant_id = $1::uuid and p.turn_id = $2::uuid`,
    [turnId],
  );
  return found?.n ?? -1;
}
const auditOf = (action: string, key: string, value: string) =>
  asOwner<{ detail: Record<string, unknown> }>(
    user.tenantId,
    `select detail from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 and detail->>($3::text) = $4`,
    [action, key, value],
  );
/** The store's own audit rows of the user for the version that the proposal's command wrote. */
const storeRowsOf = async ({ commandId }: ProposalRow) =>
  (
    await asOwner<{ action: string }>(
      user.tenantId,
      `select a.action from tenant.record_versions v
         join tenant.audit_log a on a.tenant_id = v.tenant_id and a.object_id = v.record_id::text
        where v.tenant_id = $1::uuid and v.command_id = $2::uuid and a.actor_user_id = $3::uuid
          and a.action = case when v.version = 1 then 'record.create' else 'record.update' end`,
      [commandId, user.userId],
    )
  ).map(({ action }) => action);
const permitUsed = async (turnId: string) => {
  const row = await readTurn(user.db, user.userId, turnId);
  const { permit } = (row?.permit ?? {}) as { permit?: { changes: { used: boolean }[] } };
  return { saves: row?.saves, used: permit?.changes.map(({ used }) => used) };
};
const OPEN = { state: 'proposed', decided: false, decidedBy: null };
/** The turn has one open card and has saved nothing. */
async function isCard(turnId: string) {
  expect(await rowOf(turnId)).toMatchObject(OPEN);
  expect(await savesOf(turnId)).toBe(0);
}
async function isSaved(turnId: string) {
  expect(await rowOf(turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'switch' });
  expect(await savesOf(turnId)).toBe(1);
}
const SAVED = { proposed: true, state: 'confirmed: saved' };

// ---------- the four languages ----------

describe('switched off, and one closed sentence', () => {
  const updates: [string, (name: string) => string, Record<string, string>, string][] = [
    ['en', (n) => `Set deal ${n} stage to Lost`, { Stage: 'Lost' }, 'deal'],
    ['sv', (n) => `Sätt fas på affär ${n} till Lost`, { Fas: 'Lost' }, 'affär'],
    ['de', (n) => `Setze die Phase von Geschäft ${n} auf Lost`, { Phase: 'Lost' }, 'Geschäft'],
    ['ar', (n) => `اضبط المرحلة في صفقة "${n}" على Lost`, { المرحلة: 'Lost' }, 'صفقة'],
  ];
  it.each(updates)('%s: an update is saved at once', async (_lang, textOf, values, type) => {
    const name = fresh();
    const id = await world.add('deal', name);
    const of = await turn(textOf(name), update(name, values, type));
    const input = { typeId: typeId('deal'), id, expectedVersion: 1, values: { [STAGE]: 'lost' } };
    expect(await of.call('propose_update', input)).toMatchObject(SAVED);
    await isSaved(of.id);
    const row = await rowOf(of.id);
    const stored = await me.store.get(typeId('deal'), id);
    expect(stored).toMatchObject({ version: 2, values: { [STAGE]: 'lost' } });
    const [auto, ...more] = await auditOf('ai.action_auto', 'proposalId', row.id);
    expect(more).toEqual([]);
    expect(auto?.detail).toEqual({
      conversationId: null,
      turnId: of.id,
      proposalId: row.id,
      commandId: row.commandId,
      kind: 'update',
      typeId: typeId('deal'),
      recordId: id,
      version: 2,
      decidedBy: 'switch',
    });
    expect(await auditOf('ai.action_confirm', 'proposalId', row.id)).toEqual([]);
    expect(await storeRowsOf(row)).toEqual(['record.update']);
    expect(await permitUsed(of.id)).toEqual({ saves: 1, used: [true] });
    expect(asked).toBe(1);
  });

  const creates: [string, (name: string) => string, string, string][] = [
    ['en', (n) => `create project "${n}"`, 'project', 'Name'],
    ['sv', (n) => `skapa projekt "${n}"`, 'projekt', 'Name'],
    ['de', (n) => `Erstelle ein Projekt "${n}"`, 'Projekt', 'Name'],
    ['ar', (n) => `أنشئ مشروع "${n}"`, 'مشروع', 'Name'],
  ];
  it.each(creates)('%s: a create is saved at once', async (_lang, textOf, type, field) => {
    const name = fresh();
    const of = await turn(textOf(name), create(type, { [field]: name }));
    const input = { typeId: typeId('project'), values: { [PROJECT]: name } };
    expect(await of.call('propose_create', input)).toMatchObject(SAVED);
    await isSaved(of.id);
    const row = await rowOf(of.id);
    const stored = await me.store.get(typeId('project'), row.recordId as string);
    expect(stored).toMatchObject({ version: 1, values: { [PROJECT]: name } });
    expect(await storeRowsOf(row)).toEqual(['record.create']);
    const [auto] = await auditOf('ai.action_auto', 'proposalId', row.id);
    expect(auto?.detail).toMatchObject({ decidedBy: 'switch', commandId: row.commandId });
  });

  it('through `use_action` too', async () => {
    const of = await lost();
    await of.call('use_action', { action: 'records.update', input: of.input });
    await isSaved(of.turnId);
  });
});

it('a whole message through `assistant.send`, and sent again: one save, told in the answer', async () => {
  const name = fresh();
  const id = await world.add('deal', name);
  const text = `Set deal ${name} stage to Lost`;
  const input = { typeId: typeId('deal'), id, expectedVersion: 1, values: { [STAGE]: 'lost' } };
  setMockFixtures([
    {
      match: 'The message:',
      steps: [{ object: { changes: [update(name, { Stage: 'Lost' }, 'deal')] } }],
    },
    { match: text, steps: [{ toolCalls: [{ name: 'propose_update', input }] }, { text: 'Done.' }] },
  ]);
  const turnId = newId();
  const message = {
    turnId,
    conversationId: null,
    text,
    typed: [{ from: 0, to: text.length }],
  };
  for (let sent = 0; sent < 2; sent += 1) {
    const answer = await callProcedure(procedures.assistant.send, message, { context: me });
    expect(answer).toMatchObject({ state: 'done' });
    const cards = answer.message?.parts.filter(({ kind }) => kind === 'proposal');
    expect(cards).toMatchObject([{ state: 'confirmed' }]);
    await isSaved(turnId);
  }
  expect(await me.store.get(typeId('deal'), id)).toMatchObject({ version: 2 });
});

it.each([
  ['the fallback model answers', 'primary', 'done'],
  ['nobody answers', true, 'declined'],
] as const)(
  'saved, and then the model declines: one save, told in the answer; %s',
  async (_name, refusal, stopped) => {
    vi.stubEnv('AI_FALLBACK_MODEL', refusal === 'primary' ? 'fallback-model' : '');
    try {
      const name = fresh();
      const id = await world.add('deal', name);
      const text = `Set deal ${name} stage to Lost`;
      const input = { typeId: typeId('deal'), id, expectedVersion: 1, values: { [STAGE]: 'lost' } };
      const step = { toolCalls: [{ name: 'propose_update', input }] };
      setMockFixtures([
        {
          match: 'The message:',
          steps: [{ object: { changes: [update(name, { Stage: 'Lost' }, 'deal')] } }],
        },
        { match: text, steps: [step, { refusal, text: 'Done.' }] },
      ]);
      const turnId = newId();
      const typed = [{ from: 0, to: text.length }];
      const message = { turnId, conversationId: null, text, typed };
      let answer = await callProcedure(procedures.assistant.send, message, { context: me });
      if (refusal === 'primary') {
        // The save is behind it: the first model is not asked again, and the next call goes on.
        expect(answer).toMatchObject({ state: 'working' });
        await isSaved(turnId);
        answer = await callProcedure(procedures.assistant.continue, { turnId }, { context: me });
      }
      expect(answer).toMatchObject({ state: 'done', message: { stopped } });
      const cards = answer.message?.parts.filter(({ kind }) => kind === 'proposal');
      expect(cards).toMatchObject([{ state: 'confirmed', recordId: id }]);
      await isSaved(turnId);
      expect(await permitUsed(turnId)).toMatchObject({ saves: 1 });
      expect(await me.store.get(typeId('deal'), id)).toMatchObject({ version: 2 });
    } finally {
      vi.unstubAllEnvs();
    }
  },
);

// ---------- what is a card ----------

describe('a card, and no request for a permit', () => {
  it.each<[string, () => unknown]>([
    ['with the switch on', () => setAsking(true)],
    [
      'for a user who never chose',
      () =>
        asOwner(user.tenantId, 'delete from tenant.assistant_settings where tenant_id = $1::uuid'),
    ],
    [
      'while something reacts to the save',
      () => {
        reacts = true;
      },
    ],
    [
      'while staff has every save asked',
      () => {
        stand.mode = 'ask_always';
      },
    ],
  ])('%s', async (_name, sets) => {
    const of = await lost();
    await sets();
    expect(await propose(of)).toMatchObject({ note: expect.any(String) });
    await isCard(of.turnId);
    expect(asked).toBe(0);
  });

  it('without the feature, taken away since the request began', async () => {
    const of = await lost();
    await setFeature(false);
    try {
      await propose(of);
    } finally {
      await setFeature(true);
    }
    await isCard(of.turnId);
    expect(asked).toBe(0);
  });

  it('for a type that a workflow starts on', async () => {
    const name = fresh();
    const of = await turn(`create contact "${name}"`, create('contact', { Name: name }));
    await of.call('propose_create', {
      typeId: typeId('contact'),
      values: { [fieldId('contact.Name')]: name },
    });
    await isCard(of.id);
    expect(asked).toBe(0);
  });

  it('for a type whose saves a webhook is told', async () => {
    const { row } = tenantRows.webhook_endpoints(user.tenantId);
    const { text, params } = insertSql('webhook_endpoints', {
      ...row,
      events: ['record.updated'],
      type_ids: [typeId('deal')],
      status: 'active',
    });
    await grant(user.tenantId, { 'webhooks.core': true });
    await inChange(user.db, (tx) => tx.query(text, params));
    try {
      const of = await lost();
      const ctx = { ...me, features: [...me.features, 'webhooks.core'] } as TenantContext;
      await caller(ctx, of.run)('propose_update', of.input);
      await isCard(of.turnId);
      expect(asked).toBe(0);
    } finally {
      await asOwner(
        user.tenantId,
        'delete from tenant.webhook_endpoints where tenant_id = $1::uuid',
      );
      await grant(user.tenantId, { 'webhooks.core': false });
    }
  });

  it('for an `always` action, and for a `write` one that no permit can name', async () => {
    const { id, version } = await me.store.create(typeId('project'), {
      values: { [PROJECT]: fresh() } as Values,
    });
    const of = await turn('Delete it', null);
    const input = { typeId: typeId('project'), id, expectedVersion: version };
    const removal = await of.call('use_action', { action: 'records.remove', input });
    expect(removal).toMatchObject({ proposed: true });
    await isCard(of.id);
    const kinds = { action: 'notifications.prefsSet', input: { digestHour: 7 } };
    const features = [...me.features, 'notifications.inbox'];
    const more = { ...me, features, runtime: { ...me.runtime, features } } as TenantContext;
    const said = await caller(more, of.run)('use_action', kinds);
    expect(said).toMatchObject({ proposed: true });
    expect(await rowsOf(of.id)).toMatchObject([OPEN, OPEN]);
    expect(asked).toBe(0);
  });
});

describe('a card after all', () => {
  it('no permit, another value, and one value more', async () => {
    const none = await lost({ text: 'What about the stage?' });
    await propose(none);
    await isCard(none.turnId);

    const other = await lost();
    await propose({ ...other, input: { ...other.input, values: { [STAGE]: 'won' } } });
    await isCard(other.turnId);

    const more = await lost();
    const values = { ...more.input.values, [fieldId('deal.Probability')]: 5 };
    await propose({ ...more, input: { ...more.input, values } });
    await isCard(more.turnId);
    expect((await permitUsed(more.turnId)).used).toEqual([false]);
  });

  it('after second 22; proposed again in the next call it is still that card', async () => {
    const of = await lost();
    const late = runOf(of.run.held, { clock: callClock(Date.now() - NO_SAVE_AFTER_MS) });
    await caller(me, late)('propose_update', of.input);
    await isCard(of.turnId);
    const first = await rowOf(of.turnId);
    await permitOf(me, of.run.held, of.run);
    await propose(of);
    expect((await rowOf(of.turnId)).id).toBe(first.id);
    await isCard(of.turnId);
    expect(await permitUsed(of.turnId)).toEqual({ saves: 0, used: [false] });
  });

  it('after second 22, which came while the proposal was stored', async () => {
    const of = await lost();
    let startedAt = Date.now();
    const clock = { ...of.run.clock, maySave: () => callClock(startedAt).maySave() };
    before.set('ai.action_propose', async () => {
      startedAt -= NO_SAVE_AFTER_MS;
    });
    const said = await caller(me, runOf(of.run.held, { clock }))('propose_update', of.input);
    expect(said).toMatchObject({ state: 'proposed: waits for the user' });
    await isCard(of.turnId);
    expect(await permitUsed(of.turnId)).toEqual({ saves: 1, used: [true] });
  });

  it('an entry used between the look and the transaction: one open card, none `running`', async () => {
    const of = await lost();
    before.set('ai.action_propose', () =>
      changeRow(user, of.turnId, `permit = jsonb_set(permit, '{permit,changes,0,used}', 'true')`),
    );
    await propose(of);
    await isCard(of.turnId);
    expect((await permitUsed(of.turnId)).saves).toBe(0);
  });

  it('a turn that has saved 20 times, and the 201st save of a day', async () => {
    const full = await lost();
    await changeRow(user, full.turnId, 'saves = 20');
    // Only the transaction sees it: the row of the run is older.
    await propose(full);
    await isCard(full.turnId);
    expect(await permitUsed(full.turnId)).toEqual({ saves: 20, used: [false] });

    // Of tomorrow too: midnight may pass while this runs.
    const key = savesKey(user.tenantId, user.userId);
    const days = [new Date(), new Date(Date.now() + 86_400_000)];
    const { used } = await fillDailyKey(key, 1000, 1);
    try {
      for (const day of days) await fillDailyKey(key, 200, 200, day);
      const last = await lost();
      await propose(last);
      await isCard(last.turnId);
      expect(last.run.ended).toBeNull();
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from auth.verification where identifier like $1', [`rate-limit:${key}:%`]),
      );
    }
    expect(used).toBeGreaterThan(0);
    expect(await countDailyKey(key, 200)).toBe(true);
  });

  it('while the store of the counter is down, and the turn goes on', async () => {
    stand.counterDown = true;
    const of = await lost();
    await propose(of);
    await isCard(of.turnId);
    expect(of.run.ended).toBeNull();
    expect(await of.call('describe_schema')).not.toBe('stopped');
  });

  it('a text that the model was given cut: refused, and nothing is stored', async () => {
    const name = fresh();
    const note = fieldId('deal.Note');
    const { id } = await me.store.create(typeId('deal'), {
      values: { [NAME]: name, [note]: 'a long note '.repeat(400) } as Values,
    });
    const of = await turn(`Set deal ${name} note to x`, update(name, { Note: 'x' }, 'deal'));
    const read = JSON.stringify(
      await of.call('list_records', { typeId: typeId('deal'), limit: 50 }),
    );
    const cut = /a long note [^"]*/.exec(read)?.[0] as string;
    expect(cut.length).toBeLessThan(4_000);
    const input = { typeId: typeId('deal'), id, expectedVersion: 1, values: { [note]: cut } };
    expect(await of.call('propose_update', input)).toMatchObject({ error: 'cut_value' });
    expect([await rowsOf(of.id), await savesOf(of.id)]).toEqual([[], 0]);
  });
});

// ---------- one save a permit ----------

describe('one step', () => {
  it('the same change twice, and through both tools: one save', async () => {
    const of = await lost();
    // Beside each other: nobody waits for an answer, and only the locks decide.
    const both = { action: 'records.update', input: of.input };
    const beside = await Promise.all([
      propose(of),
      propose(of),
      of.call('use_action', both),
      of.call('use_action', both),
    ]);
    const { id: only } = await rowOf(of.turnId);
    expect(beside.map((said) => (said as { proposalId?: string }).proposalId)).toEqual(
      beside.map(() => only),
    );
    await isSaved(of.turnId);
    // The record has another version now: a repeat is the same change only while its checks pass.
    await of.call('propose_update', { ...of.input, expectedVersion: 2 });
    await of.call('use_action', {
      action: 'records.update',
      input: { ...of.input, expectedVersion: 2 },
    });
    await isSaved(of.turnId);
    // Beside the save or after it a model can still have the version from before: no conflict either.
    const { id } = await rowOf(of.turnId);
    expect(await of.call('propose_update', of.input)).toMatchObject({ proposalId: id });
    const again = { action: 'records.update', input: of.input };
    expect(await of.call('use_action', again)).toMatchObject({ proposalId: id });
    await isSaved(of.turnId);
    // Another change with that version is one.
    const { typeId: ofType, id: recordId, expectedVersion } = of.input;
    const other = { typeId: ofType, id: recordId, expectedVersion, values: { [STAGE]: 'won' } };
    expect(await of.call('propose_update', other)).toMatchObject({ error: 'version_conflict' });
  });

  it('a repeat after the save rests on what its tool read', async () => {
    const read = { typeId: typeId('company'), id: await world.add('company', fresh()) };
    registerAssistantTools({
      name: 'x_autosave_probe',
      description: 'Proposes the change it is given, from another record.',
      input: z.object({ change: z.unknown() }),
      kind: 'proposal',
      execute: async (_ctx, input) => ({
        propose: { kind: 'update', ...(input as { change: object }).change } as never,
        read: [read],
      }),
    });
    const of = await lost();
    await propose(of);
    const { id } = await rowOf(of.turnId);
    expect(await of.call('x_autosave_probe', { change: of.input })).toMatchObject({
      proposalId: id,
    });
    expect(of.run.waiting.at(-1)?.answer.grounds).toContainEqual(read);
    await isSaved(of.turnId);
  });

  it('25 creates, one in the permit: 1 save, 19 cards, 5 refused', async () => {
    const mine = fresh();
    const of = await turn(`create project "${mine}"`, create('project', { Name: mine }));
    const all = [...Array.from({ length: 12 }, fresh), mine, ...Array.from({ length: 12 }, fresh)];
    const said = [];
    // One after another, as the calls of one step run (turns.test.ts, `thirty calls run one after the
    // other`): beside each other the cards could fill the turn while the permit is asked for.
    for (const name of all) {
      const input = { typeId: typeId('project'), values: { [PROJECT]: name } };
      said.push(await of.call('propose_create', input));
    }
    const rows = await rowsOf(of.id);
    const states = rows.map(({ state }) => state).sort();
    expect(states).toEqual(['confirmed', ...Array.from({ length: 19 }, () => 'proposed')]);
    expect(
      said.filter((one) => (one as { error?: string }).error === 'too_many_proposals'),
    ).toHaveLength(5);
    expect(await savesOf(of.id)).toBe(1);
    expect(rows.find(({ state }) => state === 'confirmed')?.values).toEqual({ [PROJECT]: mine });
  });

  it('a message with two orders: no save, two cards', async () => {
    const [a, b] = [fresh(), fresh()];
    const of = await turn(
      `create project "${a}" and create project "${b}"`,
      create('project', { Name: a }),
    );
    for (const name of [a, b]) {
      await of.call('propose_create', { typeId: typeId('project'), values: { [PROJECT]: name } });
    }
    expect(await rowsOf(of.id)).toMatchObject([OPEN, OPEN]);
    expect(await savesOf(of.id)).toBe(0);
  });

  it('calls at the same moment for one entry, ten times over: one save, one card', async () => {
    for (let round = 0; round < 10; round += 1) {
      const of = await lost();
      const other = { ...of.input, values: { [STAGE]: 'won' } };
      const inputs = [of.input, of.input, other];
      if (round % 2 === 1) inputs.reverse();
      await Promise.all(inputs.map((input) => of.call('propose_update', input)));
      const rows = await rowsOf(of.turnId);
      const saved = rows.filter(({ state }) => state === 'confirmed');
      expect(saved.map(({ values }) => values)).toEqual([{ [STAGE]: 'lost' }]);
      expect(await savesOf(of.turnId)).toBe(1);
      expect(rows.filter(({ state }) => state === 'proposed')).toHaveLength(rows.length - 1);
      expect(await permitUsed(of.turnId)).toEqual({ saves: 1, used: [true] });
      await forget(user);
    }
  });
});

// ---------- cancelled, lost, refused ----------

describe('stopped in between', () => {
  it.each<[string, string, (turnId: string) => Promise<unknown>]>([
    ['a cancel', 'cancelled', (id) => cancelTurn(user.db, user.actor, id)],
    ['a lost lease', 'lost', (id) => changeRow(user, id, 'lease_id = gen_random_uuid()')],
  ])('%s before the transaction: nothing is stored', async (_name, ended, happens) => {
    const of = await lost();
    before.set('ai.action_propose', () => happens(of.turnId));
    await propose(of);
    expect(of.run.ended).toBe(ended);
    expect([await rowsOf(of.turnId), await savesOf(of.turnId)]).toEqual([[], 0]);
  });

  it('a cancel after it: an open card, for the user has asked to stop', async () => {
    const of = await lost();
    before.set('ai.action_propose', async () => {
      stand.onMode = () => cancelTurn(user.db, user.actor, of.turnId);
    });
    await propose(of);
    expect(of.run.ended).toBe('cancelled');
    await isCard(of.turnId);
  });

  it.each<[string, string | undefined, (turnId: string) => Promise<unknown>]>([
    ['a cancel', 'cancelled', (id) => cancelTurn(user.db, user.actor, id)],
    ['"ask before saving" switched on', undefined, () => setAsking(true)],
  ])(
    'F-TAS1-02: %s during the last read before the save: an open card',
    async (_, ended, happens) => {
      const of = await lost();
      // The last look alone asks for the rights of now, and then, as the last of what it looks up, for
      // the record: from that answer on nothing but the save is left.
      let isLast = false;
      let seen = 0;
      const freshAccess = async () => {
        isLast = true;
        if (!me.freshAccess) throw new Error('the context cannot ask for its rights again');
        return me.freshAccess();
      };
      const get: TenantContext['store']['get'] = async (...asked) => {
        const record = await me.store.get(...asked);
        if (isLast) {
          isLast = false;
          seen += 1;
          await happens(of.turnId);
        }
        return record;
      };
      const store = new Proxy(me.store, {
        get: (target, key) => {
          const member = key === 'get' ? get : Reflect.get(target, key, target);
          return typeof member === 'function' ? member.bind(target) : member;
        },
      });
      await propose({ ...of, call: caller({ ...me, store, freshAccess }, of.run) });
      expect(seen).toBe(1);
      expect(of.run.ended ?? undefined).toBe(ended);
      expect(await savesOf(of.turnId)).toBe(0);
      await isCard(of.turnId);
    },
  );

  it.each<[string, (ctx: TenantContext) => Partial<TenantContext>]>([
    [
      'a full `records.count`',
      () => ({ limits: { 'records.count': 5, 'limits.enforce': 1 } }) as never,
    ],
    [
      'a support session',
      (ctx) => ({ session: { ...ctx.session, supportStaffId: newId() } }) as never,
    ],
    [
      'a preview',
      ({ headers: given }) => {
        // From the store of the proposal on: before it no card can be drawn in a preview.
        const headers = new Headers(given);
        before.set('ai.action_propose', async () => headers.set('x-config-preview', '1'));
        return { headers };
      },
    ],
    [
      'a restricted workspace',
      ({ runtime }) =>
        ({
          runtime: { ...runtime, billing: { ...runtime.billing, stage: 'restricted' } },
        }) as never,
    ],
  ])('%s: `confirmProposal` itself refuses, and the card is open', async (_name, over) => {
    const latestDay = new Date().toISOString().slice(0, 10);
    const was = setQuotaUsage(
      quotaUsageCache({
        read: async () => [{ metric: 'records', latestDay, latest: 5, monthSum: 5 }],
      }),
    );
    try {
      const name = fresh();
      const of = await turn(`create project "${name}"`, create('project', { Name: name }));
      const run = runOf(of.run.held);
      const input = { typeId: typeId('project'), values: { [PROJECT]: name } };
      await caller({ ...me, ...over(me) } as TenantContext, run)('propose_create', input);
      expect(asked).toBe(1);
      await isCard(of.id);
      // It went as far as `running`.
      expect((await permitUsed(of.id)).used).toEqual([true]);
    } finally {
      setQuotaUsage(was);
    }
  });

  it('a refusal of the store: `failed`, its entry stays used, a new try is a card', async () => {
    const of = await lost();
    // The last look has passed, and a colleague changes the same field.
    const won = { expectedVersion: 1, values: { [STAGE]: 'won' } as ValuesPatch };
    const store: typeof me.store = {
      ...me.store,
      async update(...save) {
        await me.store.update(typeId('deal'), of.id, won);
        return me.store.update(...save);
      },
    };
    const said = await caller({ ...me, store }, of.run)('propose_update', of.input);
    expect(said).toMatchObject({ state: 'failed: conflict' });
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'failed', decidedBy: 'switch' });
    expect(await savesOf(of.turnId)).toBe(0);
    await of.call('propose_update', { ...of.input, expectedVersion: 2 });
    const states = (await rowsOf(of.turnId)).map(({ state }) => state).sort();
    expect(states).toEqual(['failed', 'proposed']);
    expect(await permitUsed(of.turnId)).toEqual({ saves: 1, used: [true] });
  });
});

// ---------- H13 ----------

describe('H13: what was typed means something else by now', () => {
  const rename = async (type: string, id: string, to: string) => {
    const now = await me.store.get(typeId(type), id);
    await me.store.update(typeId(type), id, {
      expectedVersion: now?.version ?? 0,
      values: { [fieldId(`${type}.Name`)]: to } as ValuesPatch,
    });
  };
  const person = (id: string, name: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query(`update auth."user" set name = $2 where id = $1::uuid`, [id, name]),
    ).then(clearPeopleCache);

  /** A change of `field` to what `piece` names, what gives that name to another, and what undoes it. */
  const cases: Record<
    string,
    () => Promise<{
      of: Turn;
      id: string;
      values: object;
      swap(): Promise<unknown>;
      back?(): unknown;
    }>
  > = {
    async record() {
      const of = await lost();
      const swap = async () => {
        await rename('deal', of.id, fresh());
        await world.add('deal', of.name);
      };
      return { of: { ...of, id: of.turnId }, id: of.id, values: { [STAGE]: 'lost' }, swap };
    },
    async reference() {
      const [deal, company] = [fresh(), fresh()];
      const id = await world.add('deal', deal);
      const companyId = await world.add('company', company);
      const of = await turn(
        `Set deal ${deal} company to ${company}`,
        update(deal, { Company: company }, 'deal'),
      );
      const swap = async () => {
        await rename('company', companyId, fresh());
        await world.add('company', company);
      };
      return { of, id, values: { [fieldId('deal.Company')]: companyId }, swap };
    },
    async person() {
      const deal = fresh();
      const id = await world.add('deal', deal);
      const owner = world.id('person Anna Berg');
      const of = await turn(
        `Set deal ${deal} owner to Anna Berg`,
        update(deal, { Owner: 'Anna Berg' }, 'deal'),
      );
      const other = world.as.reader.user.userId;
      const swap = async () => {
        await person(owner, 'Eva Lind');
        await person(other, 'Anna Berg');
      };
      const back = async () => {
        await person(other, 'Someone Else');
        await person(owner, 'Anna Berg');
      };
      return { of, id, values: { [fieldId('deal.Owner')]: owner }, swap, back };
    },
    async option() {
      const of = await lost();
      const swap = async () => {
        stand.options[STAGE] = [
          { id: 'lost', label: { en: 'Gone' } },
          { id: 'won', label: { en: 'Lost' } },
        ];
      };
      return { of: { ...of, id: of.turnId }, id: of.id, values: { [STAGE]: 'lost' }, swap };
    },
  };

  it.each(Object.keys(cases))('%s: saved while nothing changes', async (what) => {
    const made = await cases[what]?.();
    if (!made) throw new Error('no case');
    const input = { typeId: typeId('deal'), id: made.id, expectedVersion: 1, values: made.values };
    await made.of.call('propose_update', input);
    await isSaved(made.of.id);
  });

  for (const what of Object.keys(cases)) {
    it.each(['the permit and the save', 'the transaction and the write'])(
      `${what}: renamed, and its name given to another, between %s`,
      async (when) => {
        const made = await cases[what]?.();
        if (!made) throw new Error('no case');
        const { of, id, values, swap, back } = made;
        try {
          if (when.startsWith('the permit')) {
            expect(await permitOf(me, of.run.held, of.run)).not.toBeNull();
            await swap();
          } else {
            before.set('ai.action_propose', async () => {
              stand.onMode = swap;
            });
          }
          const { version = 0 } = (await me.store.get(typeId('deal'), id)) ?? {};
          await of.call('propose_update', {
            typeId: typeId('deal'),
            id,
            expectedVersion: version,
            values,
          });
          await isCard(of.id);
        } finally {
          await back?.();
        }
      },
    );
  }

  it.each(['its name', 'this'])(
    'changed by a colleague after the message, said by %s',
    async (by) => {
      for (const when of ['before', 'after'] as const) {
        const name = fresh();
        const of = await lost(
          by === 'this'
            ? { name, text: "Set this deal's stage to Lost", record: 'this' }
            : { name },
        );
        // Another field than the one that is saved: the store would merge the two.
        const change = () =>
          me.store.update(typeId('deal'), of.id, {
            expectedVersion: 1,
            values: { [fieldId('deal.Probability')]: 7 } as ValuesPatch,
          });
        if (when === 'before') await change();
        else
          before.set('ai.action_propose', async () => {
            stand.onMode = change;
          });
        const expectedVersion = when === 'before' ? 2 : 1;
        await propose({ ...of, input: { ...of.input, expectedVersion } });
        await isCard(of.turnId);
        // The words were understood: it is the record that stands in the way.
        expect((await permitUsed(of.turnId)).used).toEqual([when === 'after']);
      }
    },
  );

  it('"this", unchanged: saved', async () => {
    const of = await lost({ text: "Set this deal's stage to Lost", record: 'this' });
    await propose(of);
    await isSaved(of.turnId);
  });
});

// ---------- after a kill ----------

describe('killed', () => {
  /** The next call of the turn: what it does before it asks the model. */
  async function next(turnId: string) {
    await leaseOver(user, turnId);
    const taken = await takeLease(user.db, user.actor, turnId);
    if (!('lease' in taken)) throw new Error(`no lease: ${taken.none}`);
    await resumeTurn(me, taken, callClock(Date.now()));
    return taken;
  }
  /** Moves the begin of a proposal back by the time a press waits for the call that began it. */
  const begunBefore = (id: string) =>
    asOwner(
      user.tenantId,
      `update tenant.ai_proposals set decided_at = decided_at - make_interval(secs => $3::int)
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id, PRESS_WAIT_S],
    );
  /** The call dies before the write of `action`, or right after the proposal is stored. */
  async function killedAt(action: string) {
    const of = await lost();
    if (action === 'stored')
      before.set('ai.action_propose', async () => {
        stand.onMode = dies;
      });
    else before.set(action, dies);
    await propose(of);
    expect(of.run.ended).toBe('error');
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'running', decidedBy: 'switch' });
    return of;
  }

  it.each(['stored', 'record.update', 'ai.action_auto'])(
    'at `%s`: one save, none lost',
    async (action) => {
      const of = await killedAt(action);
      expect(await savesOf(of.turnId)).toBe(action === 'ai.action_auto' ? 1 : 0);
      await next(of.turnId);
      await next(of.turnId);
      await isSaved(of.turnId);
      const row = await rowOf(of.turnId);
      expect(await auditOf('ai.action_auto', 'proposalId', row.id)).toHaveLength(1);
      expect(await permitUsed(of.turnId)).toEqual({ saves: 1, used: [true] });
    },
  );

  const changes: [string, (turnId: string) => unknown, (() => unknown)?][] = [
    ['the setting', () => setAsking(true)],
    [
      'the mode',
      () => {
        stand.mode = 'ask_always';
      },
      () => {
        stand.mode = 'on';
      },
    ],
    ['the feature', () => setFeature(false), () => setFeature(true)],
    [
      'the assistant',
      () => setFeature(false, 'assistant.core'),
      () => setFeature(true, 'assistant.core'),
    ],
    ['the rights of the user', () => setRoles([]), () => setRoles(me.config.heldRoleIds)],
    [
      'a new workflow',
      () => {
        reacts = true;
      },
    ],
    [
      'the twenty hours that passed',
      async (turnId) => {
        await changeRow(user, turnId, `created_at = created_at - interval '20 hours'`);
        await asOwner(
          user.tenantId,
          `update tenant.ai_proposals set expires_at = now() - interval '19 hours'
            where tenant_id = $1::uuid and turn_id = $2::uuid`,
          [turnId],
        );
      },
    ],
  ];
  it.each(changes)('and %s in between: an open card with a new hour', async (_n, happens, back) => {
    // Turned down in one turn, and confirmed in another.
    for (const press of ['dismiss', 'confirm'] as const) {
      const of = await killedAt('stored');
      try {
        await happens(of.turnId);
        await next(of.turnId);
      } finally {
        await back?.();
      }
      await isCard(of.turnId);
      const row = await rowOf(of.turnId);
      expect(Date.parse(row.expiresAt) - Date.now()).toBeGreaterThan(58 * 60_000);
      await endedOf(me, user, of.turnId);
      await changeRow(user, of.turnId, `state = 'done', lease_id = null, lease_until = null`);
      if (press === 'dismiss') {
        await dismissProposal(me, row.id);
        expect(await rowOf(of.turnId)).toMatchObject({ state: 'dismissed' });
      } else {
        await pressConfirm(me, row.id);
        expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'user' });
        expect(await savesOf(of.turnId)).toBe(1);
      }
      await setAsking(false);
      reacts = false;
      await forget(user);
    }
  });

  it.each(changes)(
    '%s between the transaction and the save: an open card',
    async (_n, happens, back) => {
      const of = await lost();
      before.set('ai.action_propose', async () => {
        stand.onMode = async () => happens(of.turnId);
      });
      try {
        const said = await propose(of);
        expect(said).toMatchObject({ state: 'proposed: waits for the user' });
      } finally {
        await back?.();
      }
      await isCard(of.turnId);
    },
  );

  it('a press finishes it: nothing was saved, so the user decided; saved before, the switch', async () => {
    for (const [action, by, audit] of [
      ['stored', 'user', 'ai.action_confirm'],
      ['ai.action_auto', 'switch', 'ai.action_auto'],
    ] as const) {
      const of = await killedAt(action);
      await endedOf(me, user, of.turnId);
      const { id } = await rowOf(of.turnId);
      await pressConfirm(me, id);
      expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: by });
      const [detail, ...more] = await auditOf(audit, 'proposalId', id);
      expect([detail?.detail.decidedBy, more]).toEqual([by, []]);
      expect(await savesOf(of.turnId)).toBe(1);
    }
  });

  it('F-TAS1-03: a press took it over while the switch was saving: the audit names the user', async () => {
    const of = await killedAt('record.update');
    const bySwitch = await rowOf(of.turnId);
    await endedOf(me, user, of.turnId);
    // The press has begun it; now the call of the switch, which knows the row of before, says that it
    // has saved.
    const { row } = await beginProposal(me, bySwitch);
    expect(row).toMatchObject({ state: 'running', decidedBy: 'user' });
    await finishProposal(me, bySwitch, { done: { recordId: of.id, version: 2 } });
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'user' });
    expect(await auditOf('ai.action_auto', 'proposalId', row.id)).toEqual([]);
    const [audit, ...more] = await auditOf('ai.action_confirm', 'proposalId', row.id);
    expect([audit?.detail.decidedBy, more]).toEqual(['user', []]);
  });

  it('F-TAS1-03: opened again while the switch was saving: the audit names no user', async () => {
    const of = await killedAt('record.update');
    const bySwitch = await rowOf(of.turnId);
    // The next call has opened it; now the first one, which only was slow, says that it has saved.
    expect(await reopenProposal(me, bySwitch)).toBeNull();
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'proposed', decidedBy: null });
    await finishProposal(me, bySwitch, { done: { recordId: of.id, version: 2 } });
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'switch' });
    expect(await auditOf('ai.action_confirm', 'proposalId', bySwitch.id)).toEqual([]);
    const [audit, ...more] = await auditOf('ai.action_auto', 'proposalId', bySwitch.id);
    expect([audit?.detail.decidedBy, more]).toEqual(['switch', []]);
  });

  it('its row removed while the switch was saving: the audit still tells of the save', async () => {
    const of = await killedAt('record.update');
    const bySwitch = await rowOf(of.turnId);
    await asOwner(
      user.tenantId,
      'delete from tenant.ai_proposals where tenant_id = $1::uuid and id = $2::uuid',
      [bySwitch.id],
    );
    const done = { recordId: of.id, version: 2 };
    expect(await finishProposal(me, bySwitch, { done })).toEqual(done);
    const [audit, ...more] = await auditOf('ai.action_auto', 'proposalId', bySwitch.id);
    expect([audit?.detail.decidedBy, more]).toEqual(['switch', []]);
  });

  it('F-TAS1-05: what a press took over is not opened under it, by a dismiss or by the turn', async () => {
    const of = await killedAt('stored');
    const bySwitch = await rowOf(of.turnId);
    const pressed = { state: 'running', decidedBy: 'user' };
    // Read before the press, written after it.
    await beginProposal(me, bySwitch);
    expect(await reopenProposal(me, bySwitch)).toBeNull();
    expect(await rowOf(of.turnId)).toMatchObject(pressed);
    // The next call of the turn, for which the switch may save no more, leaves it to the press too.
    await setAsking(true);
    const { lease } = of.run.held;
    expect(await finishUnasked(me, bySwitch, { lease, begun: 'before' })).toMatchObject(pressed);
    expect(await savesOf(of.turnId)).toBe(0);
    await endedOf(me, user, of.turnId);
    await expect(dismissProposal(me, bySwitch.id)).rejects.toMatchObject({ code: 'not_open' });
    await pressConfirm(me, bySwitch.id);
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'user' });
  });

  it('F-TAS1-04: left alone, it can be put away once its call must be over, and only then', async () => {
    const of = await killedAt('stored');
    await endedOf(me, user, of.turnId);
    const { id } = await rowOf(of.turnId);
    await expect(dismissProposal(me, id)).rejects.toMatchObject({ code: 'not_open' });
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'running', decidedBy: 'switch' });
    await begunBefore(id);
    await dismissProposal(me, id);
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'dismissed', decidedBy: null });
    await expect(pressConfirm(me, id)).rejects.toMatchObject({ code: 'not_open' });
    expect(await savesOf(of.turnId)).toBe(0);
  });

  it('F-TAS1-04: one that was saved is told as saved, not put away', async () => {
    const of = await killedAt('ai.action_auto');
    await endedOf(me, user, of.turnId);
    const { id } = await rowOf(of.turnId);
    await begunBefore(id);
    await expect(dismissProposal(me, id)).rejects.toMatchObject({ code: 'not_open' });
    expect(await rowOf(of.turnId)).toMatchObject({ state: 'confirmed', decidedBy: 'switch' });
  });
});

// ---------- rows of every kind ----------

describe('rows that the switch began, written by the test', () => {
  /** Stores a row as `running`, with the permit entry of the change as used. */
  async function begun(action: ProposalAction) {
    const of = await lost();
    await permitOf(me, of.run.held, of.run);
    const at = action.kind === 'update' ? { ...action, recordId: of.id } : action;
    const draft = { id: newId(), commandId: newId(), action: at };
    const { row } = await storeInTurn(me, of.run, { name: 'use_action', input: {} }, draft, {
      dependsOn: [],
      begin: { decidedBy: 'switch', also: async () => {} },
    });
    const values =
      at.kind === 'create' || at.kind === 'update'
        ? Object.entries(at.values).map(([id, value]) => ({ fieldId: id, value }))
        : [];
    const entry = {
      kind: at.kind,
      typeId: 'typeId' in at ? at.typeId : '',
      ...(at.kind === 'update' ? { recordId: at.recordId } : {}),
      values,
      used: true,
    };
    const permit = JSON.stringify({
      state: 'given',
      permit: { source: 'words', changes: [entry] },
      names: [],
    });
    await changeRow(user, of.turnId, `saves = 1, permit = '${permit}'::jsonb`);
    return { row, lease: of.run.held.lease, turnId: of.turnId };
  }
  const KINDS: Record<string, () => ProposalAction> = {
    create: () => ({
      kind: 'create',
      typeId: typeId('project'),
      recordId: newId(),
      values: { [PROJECT]: fresh() },
    }),
    update: () => ({
      kind: 'update',
      typeId: typeId('deal'),
      recordId: '',
      expectedVersion: 1,
      values: { [STAGE]: 'lost' },
    }),
    workflow: () => ({ kind: 'workflow', workflowId: WORKFLOW.id }),
    action: () => ({
      kind: 'action',
      // Of the class `write`, but no permit can name it.
      procedure: 'print.render',
      input: { pageId: newId(), recordId: newId() },
    }),
  };

  it.each(['on', 'ask_always', 'read_only', 'off'] as const)(
    '%s: saved only when on, and only what has the class `write`',
    async (mode) => {
      for (const [kind, action] of Object.entries(KINDS)) {
        const { row, lease, turnId } = await begun(action());
        stand.mode = mode;
        const after = await finishUnasked(me, row, { lease, begun: 'now' });
        stand.mode = 'on';
        const saves = mode === 'on' && (kind === 'create' || kind === 'update');
        expect([kind, after.state, await savesOf(turnId)]).toEqual(
          saves ? [kind, 'confirmed', 1] : [kind, 'proposed', 0],
        );
        await forget(user);
      }
    },
  );

  it.each([
    ['once', 'emailDomains.check', 'running'],
    ['safe', 'notifications.archive', 'unknown'],
  ])(
    'a `%s` action that a killed call began is never run, and no card again',
    async (_r, path, state) => {
      const { row, lease } = await begun({ kind: 'action', procedure: path, input: {} });
      let runs = 0;
      const mode = async () => {
        runs += 1;
        return 'on' as const;
      };
      const after = await finishUnasked(me, row, { lease, begun: 'before' }, { mode });
      expect(after.state).toBe(state);
      expect(runs).toBeLessThan(3);
      expect((await finishUnasked(me, after, { lease, begun: 'before' })).state).toBe(state);
    },
  );

  it('the switch never starts an open card', async () => {
    const of = await lost();
    await setAsking(true);
    await propose(of);
    await setAsking(false);
    const row = await rowOf(of.turnId);
    for (const begin of ['now', 'before'] as const) {
      await finishUnasked(me, row, { lease: of.run.held.lease, begun: begin });
      await isCard(of.turnId);
    }
  });
});

// ---------- "yes" ----------

it('a "yes" after a turn that saved by itself goes to the model', async () => {
  const of = await lost();
  await propose(of);
  await isSaved(of.turnId);
  const { conversationId } = await endedOf(me, user, of.turnId);
  await changeRow(user, of.turnId, `state = 'done', lease_id = null, lease_until = null`);
  const said = async () => {
    const calls = [{ name: 'yes', outcome: 'asked', input: { lastSeq: 2 } }];
    const held = await leasedTurn(user, {
      text: 'yes',
      conversationId,
      accessDigest: digestOf(me),
      calls,
    });
    return answerYes(me, held, callClock(Date.now()));
  };
  expect(await said()).toBe('model');
  // What a person confirmed is told as before.
  await asOwner(
    user.tenantId,
    `update tenant.ai_proposals set decided_by = 'user' where tenant_id = $1::uuid and turn_id = $2::uuid`,
    [of.turnId],
  );
  expect(await said()).toMatchObject({ about: [(await rowOf(of.turnId)).id] });
});
