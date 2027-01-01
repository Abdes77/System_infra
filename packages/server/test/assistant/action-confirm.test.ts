// Confirming any other action of the assistant (TAS1S06b): what runs once and what may run again, a
// call killed at every point, what is found of an action afterwards, the stop of staff and the card at
// the press. The workspace, the turns and the handlers are real; a handler is watched or held up, and a
// call "dies" in a check that `commitChange` makes before it writes.
import { ERRORS } from '@erp/api-contract';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { registerPreCommitCheck, TenantBusyError, TenantMovingError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { ValuesPatch } from '@erp/records';
import { call as callProcedure, ORPCError } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ConfirmedBy,
  confirmProposal,
  dismissProposal,
  type ProposalAction,
  ProposalRefusal,
} from '../../src/ai/actions.ts';
import { createConversation, digestOf } from '../../src/ai/conversations.ts';
import { DONE, evidenceOf } from '../../src/ai/evidence.ts';
import { type ProposalRow, readProposals, reopenProposal } from '../../src/ai/proposals.ts';
import { showParts } from '../../src/ai/shown.ts';
import { runAction } from '../../src/assistant/index.ts';
import type { AssistantMode } from '../../src/assistant/mode.ts';
import { givenSchema, inputToRun } from '../../src/assistant/propose.ts';
import { allRules, ruleOf } from '../../src/assistant/rules/index.ts';
import { offeredAction, type RunDeps } from '../../src/assistant/run.ts';
import { storeInTurn, turnProposals } from '../../src/assistant/turns/proposals.ts';
import { lockPeriod } from '../../src/finance/periods.ts';
import type { RequestContext, TenantContext } from '../../src/middleware/context.ts';
import { impl, procedures } from '../../src/procedures/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { callAs } from '../isolation/api.ts';
import { entryOf } from '../isolation/registry.ts';
import { createWorld, refresh, type World } from '../isolation/world.ts';
import { COMPANY, DEAL, NAME, objectOf, ROLE_IDS, STAGE } from '../procedures/support.ts';
import { type AnyRouter, contextOf } from './support.ts';
import {
  asOwner,
  caller,
  changeRow,
  endedOf,
  hashSeen,
  leasedTurn,
  type TurnUser,
  toolRun,
} from './turns-support.ts';

// The switch of staff is one row for the whole platform, and another file sets it while this one runs.
const staff = vi.hoisted(() => ({ next: [] as string[], mode: 'on' }));
vi.mock('../../src/assistant/mode.ts', () => ({
  assistantMode: async () => staff.next.shift() ?? staff.mode,
}));

type Obj = Record<string, unknown>;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const MODES: readonly AssistantMode[] = ['on', 'ask_always', 'read_only', 'off'];
const seeder = { userId: null, staffId: null, requestId: 'test.action-confirm' };

const app = testApp();
let w: World;
/** The member whose turns these are, and a colleague with the same rights. */
let me: TenantContext;
let colleague: TenantContext;
let user: TurnUser;
let dealId: string;

/** What happens before the next write of an action, once each. */
const before = new Map<string, () => Promise<unknown>>();
const unregister = registerPreCommitCheck(async ({ action }) => {
  const run = before.get(action);
  before.delete(action);
  await run?.();
});
/** The call dies there; what it wrote before stays. */
const dies = async () => {
  throw new Error('killed');
};

const addDeal = async (name = 'Roof', values: Obj = {}) =>
  (
    await me.store.create(DEAL, {
      values: { [NAME]: name, [STAGE]: 'lead', ...values } as ValuesPatch,
    })
  ).id;

beforeAll(async () => {
  w = await createWorld(app);
  const { ids, db } = w.a;
  for (const id of [ids.ownerId, ids.spareId]) {
    await setUserRoles(db, seeder, id, [w.shared.roleId, ROLE_IDS.admin]);
  }
  await refresh(w.a);
  const roles = createRoleCache({ ttlMs: 0 });
  me = await contextOf(w.a.owner, ids.host, {}, roles);
  colleague = await contextOf(await signInAs(w.a.spareEmail, ids.host), ids.host, {}, roles);
  user = {
    tenantId: ids.tenantId,
    db: me.db,
    userId: me.user.id,
    actor: { userId: me.user.id, staffId: null, requestId: seeder.requestId },
  };
  dealId = await addDeal();
}, 180_000);
afterAll(unregister);
beforeEach(() => {
  staff.mode = 'on';
});
afterEach(() => {
  const left = [[...before.keys()], [...staff.next]];
  before.clear();
  staff.next = [];
  expect(left).toEqual([[], []]);
});

// ---------- turns and proposals ----------

const act = (procedure: string, input: Obj): ProposalAction => ({
  kind: 'action',
  procedure,
  input,
});
const comment = (body = 'Call them back', recordId = dealId) =>
  act('comments.create', { typeId: DEAL, recordId, body });
/** An action of each `repeat` that the member may do now. */
const REPEATS = ['once', 'command', 'safe'] as const;
async function actionOf(repeat: (typeof REPEATS)[number]): Promise<ProposalAction> {
  const { commentId, notificationId } = w.a.ids;
  if (repeat === 'command') return comment();
  if (repeat === 'once')
    return act('notifications.markRead', { ids: [notificationId], read: true });
  return act('comments.edit', { id: commentId, body: `Edited ${newId()}` });
}

/** A new turn of the user. */
async function newRun() {
  // No earlier turn takes a place of the user.
  await asOwner(
    user.tenantId,
    `update tenant.assistant_turns set updated_at = now() - interval '1 hour',
       lease_until = case when lease_id is not null then now() - interval '1 second' end
      where tenant_id = $1`,
  );
  return toolRun(await leasedTurn(user, { accessDigest: digestOf(me) }));
}
/** The answer of the turn is written, and nobody works on it. */
async function endRun({ held }: ReturnType<typeof toolRun>): Promise<void> {
  const { turnId } = held.lease;
  await endedOf(me, user, turnId);
  await changeRow(user, turnId, `state = 'done', lease_id = null, lease_until = null`);
}
/** Stores a proposal in a new turn, whose answer is written then and which nobody works on. */
async function proposed(action: ProposalAction): Promise<ProposalRow> {
  const run = await newRun();
  const draft = { id: newId(), commandId: newId(), action };
  const { row } = await storeInTurn(me, run, { name: 'use_action', input: {} }, draft, {
    dependsOn: [],
  });
  await endRun(run);
  return row;
}
/** A proposal of the old chat. */
async function ofTheChat(action: ProposalAction): Promise<ProposalRow> {
  const id = newId();
  await createConversation(user.db, user.actor, {
    accessDigest: digestOf(me),
    messageId: newId(),
    text: 'Please',
    answer: {
      parts: [{ kind: 'proposal', proposalId: id }],
      stopped: 'done',
      grounds: {},
      groundsOverflow: false,
      model: 'stand-in',
      tokens: 1,
      proposals: [{ id, commandId: newId(), action }],
    },
    keepDays: 1,
  });
  return rowOf({ id });
}

const rowOf = async ({ id }: { id: string }) =>
  (await readProposals(user.db, user.userId, [id])).get(id) as ProposalRow;
const setRow = (row: ProposalRow, sets: string) =>
  asOwner(
    user.tenantId,
    `update tenant.ai_proposals set ${sets} where tenant_id = $1 and id = $2`,
    [row.id],
  );
/** The row as a call leaves it that began it `seconds` ago and was killed before or after its run. */
async function begunAgo(row: ProposalRow, seconds: number): Promise<ProposalRow> {
  const at = `now() - interval '${seconds} seconds'`;
  await setRow(row, `state = 'running', decided_by = 'user', decided_at = ${at}`);
  return rowOf(row);
}
const stateOf = async (row: ProposalRow) => (await rowOf(row)).state;
const shown = async (row: ProposalRow, ctx = me) =>
  (await showParts(ctx, [[{ kind: 'proposal', proposalId: row.id }]]))[0]?.[0] as Obj;

/** Never opened before, or opened again: nobody decided it. */
const OPEN = { state: 'proposed', decided: false, decidedBy: null, result: null };

/** The audit rows of a proposal after the one that stored it. */
const auditOf = (row: ProposalRow) =>
  asOwner<{ action: string; detail: Obj }>(
    user.tenantId,
    `select action, detail from tenant.audit_log
      where tenant_id = $1 and object_id = $2 and action <> 'ai.action_propose' order by at, id`,
    [row.id],
  );

/** What a press came to: `done`, or the code of its refusal. */
const outcomeOf = async (run: Promise<unknown>): Promise<string> => {
  try {
    await run;
    return 'done';
  } catch (error) {
    if (error instanceof ProposalRefusal) return error.code;
    throw error;
  }
};
/** The user reads the card and presses Confirm. */
const press = async (row: ProposalRow, deps: RunDeps = {}, ctx = me) => {
  const cardHash = await hashSeen(ctx, row.id);
  return outcomeOf(confirmProposal(ctx, row.id, { decidedBy: 'user', cardHash }, deps));
};
/** The next call of the turn finishes what the one before it began. */
const goOn = (row: ProposalRow, deps: RunDeps = {}, ctx = me) => {
  const lease = { turnId: row.turnId as string, userId: ctx.user.id, leaseId: newId() };
  const by: ConfirmedBy = { decidedBy: row.decidedBy ?? 'user', lease, begun: 'before' };
  return outcomeOf(confirmProposal(ctx, row.id, by, deps));
};

/** The real handlers, but the one of the row runs in `around`; `runs` counts how often it was reached. */
function watched(
  row: ProposalRow,
  around: (run: () => Promise<unknown>) => Promise<unknown> = (run) => run(),
) {
  const path = (row.procedure as string).split('.');
  const reached = { runs: 0 };
  const at = (of: unknown) => path.reduce((node, key) => (node as Obj)[key], of);
  const real = at(procedures) as Parameters<typeof callProcedure>[0];
  type Handled = { context: RequestContext; input: unknown };
  const handler = (at(impl) as { handler(run: (o: Handled) => unknown): unknown }).handler(
    ({ context, input }) => {
      reached.runs += 1;
      return around(() => callProcedure(real, input, { context, path }) as Promise<unknown>);
    },
  );
  const put = (of: Obj, [key = '', ...rest]: string[]): Obj => ({
    ...of,
    [key]: rest.length === 0 ? handler : put(of[key] as Obj, rest),
  });
  const router = put(procedures as unknown as Obj, path) as unknown as AnyRouter;
  // An error that is meant is not reported.
  return { reached, deps: { router, report: () => {} } satisfies RunDeps };
}
/** What a handler throws for each code of `runAction`. */
const thrownFor = (code: string): Error => {
  if (code === 'INTERNAL') return new Error('a fault of the handler');
  if (code === 'TENANT_BUSY') return new TenantBusyError();
  if (code === 'TENANT_MOVING') return new TenantMovingError(user.tenantId, 'main');
  if (code === 'SERVICE_UNAVAILABLE') {
    return Object.assign(new Error('no connection'), { code: 'ECONNREFUSED', syscall: 'connect' });
  }
  return new ORPCError(code, { status: ERRORS[code as keyof typeof ERRORS].status });
};
const refuses = (code: string) => async () => {
  throw thrownFor(code);
};
/** So that a case says what it means: this is the code the action ends with. */
const endsWith = async ({ procedure, input, commandId }: ProposalRow, deps: RunDeps) => {
  const given = inputToRun(procedure as string, input, commandId);
  const ran = await runAction(me, procedure as string, given, 'confirmed', deps);
  return ran.ok ? 'ok' : ran.code;
};

// ---------- once ----------

describe('twenty confirms at once', () => {
  it.each(REPEATS)('%s: the handler ran once, and every answer is true', async (repeat) => {
    const action = await actionOf(repeat);
    expect(action.kind === 'action' && ruleOf(action.procedure)).toMatchObject({ repeat });
    const row = await proposed(action);
    const { reached, deps } = watched(row);
    const cardHash = await hashSeen(me, row.id);
    const by = { decidedBy: 'user', cardHash } as const;
    const outcomes = await Promise.all(
      Array.from({ length: 20 }, () => outcomeOf(confirmProposal(me, row.id, by, deps))),
    );
    expect(reached.runs).toBe(1);
    expect(outcomes).toContain('done');
    expect(outcomes.filter((o) => o !== 'done' && o !== 'running')).toEqual([]);
    expect(await rowOf(row)).toMatchObject({ state: 'confirmed', result: { done: true } });
    // A press after it, also with the card of then.
    expect(await outcomeOf(confirmProposal(me, row.id, by, deps))).toBe('done');
    expect(await press(row, deps)).toBe('done');
    expect(reached.runs).toBe(1);
    const writes = (await auditOf(row)).map(({ action: a }) => a);
    expect(writes).toEqual(['ai.action_start', 'ai.action_confirm']);
  });
});

describe('an action that runs once', () => {
  it('killed after the handler, pressed again after 3 minutes: `unknown`, and it ran once', async () => {
    const row = await proposed(await actionOf('once'));
    const { reached, deps } = watched(row);
    before.set('ai.action_confirm', dies);
    await expect(press(row, deps)).rejects.toThrow('killed');
    expect(await shown(row)).toMatchObject({ state: 'running' });
    expect(await press(row, deps)).toBe('running');

    await setRow(row, `decided_at = now() - interval '3 minutes'`);
    expect(await shown(row)).toMatchObject({ state: 'unknown' });
    expect(await press(row, deps)).toBe('not_open');
    expect(await goOn(row, deps)).toBe('not_open');
    expect(await outcomeOf(dismissProposal(me, row.id))).toBe('not_open');
    expect([reached.runs, await stateOf(row)]).toEqual([1, 'running']);
  });

  it('killed before the handler: nobody knows, so it does not run again', async () => {
    const row = await begunAgo(await proposed(await actionOf('once')), 20);
    const { reached, deps } = watched(row);
    expect([await press(row, deps), await goOn(row, deps)]).toEqual(['running', 'running']);
    await begunAgo(row, 121);
    expect([await press(row, deps), await goOn(row, deps)]).toEqual(['not_open', 'not_open']);
    expect(reached.runs).toBe(0);
  });

  it('a first call that ends after it was shown `unknown`: `confirmed` wins', async () => {
    const row = await proposed(await actionOf('once'));
    const { deps } = watched(row, async (run) => {
      await setRow(row, `decided_at = now() - interval '3 minutes'`);
      expect(await shown(row)).toMatchObject({ state: 'unknown' });
      expect(await press(row)).toBe('not_open');
      return run();
    });
    expect(await press(row, deps)).toBe('done');
    expect(await stateOf(row)).toBe('confirmed');
  });

  it('only the call that stored it `running` may run it: with its lease, once', async () => {
    const run = toolRun(await leasedTurn(user, { accessDigest: digestOf(me) }));
    const draft = { id: newId(), commandId: newId(), action: await actionOf('once') };
    const { row } = await storeInTurn(me, run, { name: 'use_action', input: {} }, draft, {
      dependsOn: [],
      begin: { decidedBy: 'words', also: async () => {} },
    });
    const { reached, deps } = watched(row);
    const { lease } = run.held;
    const by = { decidedBy: 'words', begun: 'now' } as const;
    // Without the lease it has no place yet; with it but `before` it is a repeat.
    expect(await outcomeOf(confirmProposal(me, row.id, by, deps))).toBe('not_open');
    expect(
      await outcomeOf(confirmProposal(me, row.id, { ...by, lease, begun: 'before' }, deps)),
    ).toBe('running');
    expect(reached.runs).toBe(0);
    expect(await outcomeOf(confirmProposal(me, row.id, { ...by, lease }, deps))).toBe('done');
    expect(reached.runs).toBe(1);
  });

  it('begun by the switch it is no "yes" of the user: an `always` action opens again', async () => {
    const run = toolRun(await leasedTurn(user, { accessDigest: digestOf(me) }));
    const draft = { id: newId(), commandId: newId(), action: comment() };
    const { row } = await storeInTurn(me, run, { name: 'use_action', input: {} }, draft, {
      dependsOn: [],
      begin: { decidedBy: 'switch', also: async () => {} },
    });
    const { reached, deps } = watched(row);
    const by = { decidedBy: 'switch', begun: 'now', lease: run.held.lease } as const;
    expect(await outcomeOf(confirmProposal(me, row.id, by, deps))).toBe('assistant_off');
    expect(reached.runs).toBe(0);
    expect(await rowOf(row)).toMatchObject(OPEN);
  });
});

describe('an action that may run again', () => {
  it.each(['command', 'safe'] as const)(
    '%s, begun 20 seconds ago: a press waits, the next call of the turn finishes it at once',
    async (repeat) => {
      const row = await begunAgo(await proposed(await actionOf(repeat)), 20);
      const { reached, deps } = watched(row);
      expect(await press(row, deps)).toBe('running');
      expect([reached.runs, await stateOf(row)]).toEqual([0, 'running']);
      // Without a lease nothing says that the first call is over.
      const by = { decidedBy: 'user', begun: 'before' } as const;
      expect(await outcomeOf(confirmProposal(me, row.id, by, deps))).toBe('running');
      expect(await goOn(row, deps)).toBe('done');
      expect([reached.runs, await stateOf(row)]).toEqual([1, 'confirmed']);
    },
  );

  it.each(['command', 'safe'] as const)(
    '%s, begun 41 seconds ago: a press runs it',
    async (repeat) => {
      const row = await begunAgo(await proposed(await actionOf(repeat)), 41);
      const { reached, deps } = watched(row);
      expect(await press(row, deps)).toBe('done');
      expect([reached.runs, await stateOf(row)]).toEqual([1, 'confirmed']);
    },
  );

  it('a command whose id the log may have forgotten is not sent again', async () => {
    const row = await begunAgo(await proposed(comment()), 13 * 24 * 60 * 60 + 60);
    const { reached, deps } = watched(row);
    expect(await shown(row)).toMatchObject({ state: 'unknown' });
    expect([await press(row, deps), await goOn(row, deps)]).toEqual(['not_open', 'not_open']);
    expect(reached.runs).toBe(0);
  });
});

// ---------- what was saved is never `failed` ----------

describe('a command that was saved by a call that was killed', () => {
  /** The comment is there, the row says `running`. */
  async function saved() {
    const row = await proposed(comment());
    before.set('ai.action_confirm', dies);
    await expect(press(row)).rejects.toThrow('killed');
    await begunAgo(row, 60);
    return row;
  }
  const without = (key: string): TenantContext => ({
    ...me,
    features: me.features.filter((f) => f !== key),
  });

  it.each<[string, () => Promise<string>, (row: ProposalRow) => Promise<unknown>]>([
    ['nothing changed', async () => 'on', (row) => press(row)],
    ['the assistant is off', async () => 'off', (row) => press(row)],
    ['`ai.actions` is gone', async () => 'on', (row) => goOn(row, {}, without('ai.actions'))],
    ['the feature is gone', async () => 'on', (row) => goOn(row, {}, without('records.comments'))],
    ['the quota is used up', async () => 'on', (row) => press(row, watchedRefusal(row))],
  ])('%s: shown and answered `confirmed`', async (_name, mode, run) => {
    const row = await saved();
    staff.mode = await mode();
    expect(await shown(row)).toMatchObject({ state: 'confirmed' });
    expect(await run(row)).toBe('done');
    expect(await rowOf(row)).toMatchObject({ state: 'confirmed', result: { done: true } });
  });
  const watchedRefusal = (row: ProposalRow) => watched(row, refuses('QUOTA_EXCEEDED')).deps;

  it('the role is taken away: `confirmed`, and nothing of it is told', async () => {
    const row = await saved();
    const { ids, db } = w.a;
    await setUserRoles(db, seeder, ids.ownerId, []);
    try {
      const now = await contextOf(w.a.owner, ids.host, {}, createRoleCache({ ttlMs: 0 }));
      expect(await goOn(row, {}, { ...now, features: me.features })).toBe('done');
    } finally {
      await setUserRoles(db, seeder, ids.ownerId, [w.shared.roleId, ROLE_IDS.admin]);
    }
    expect(await stateOf(row)).toBe('confirmed');
  });

  it.each(['INTERNAL', 'TENANT_BUSY', 'TENANT_MOVING', 'SERVICE_UNAVAILABLE'])(
    '%s after the commit: `confirmed`; before it the row stays `running`',
    async (code) => {
      const after = await proposed(comment());
      const late = watched(after, async (run) => {
        await run();
        await refuses(code)();
      });
      expect(await press(after, late.deps)).toBe('done');
      expect(await stateOf(after)).toBe('confirmed');

      const never = await proposed(comment());
      const { deps } = watched(never, refuses(code));
      expect(await endsWith(never, deps)).toBe(code);
      expect(await press(never, deps)).toBe('running');
      expect(await stateOf(never)).toBe('running');
    },
  );

  it('a repeat that is refused after the first run saved: `confirmed`', async () => {
    const row = await begunAgo(await proposed(comment()), 60);
    const { deps } = watched(row, async (run) => {
      await run();
      await refuses('FORBIDDEN')();
    });
    expect(await press(row, deps)).toBe('done');
    expect(await stateOf(row)).toBe('confirmed');
  });
});

describe('a refusal', () => {
  it.each<[string, string]>([
    ['FORBIDDEN', 'forbidden'],
    ['NOT_FOUND', 'not_found'],
    ['CONFLICT', 'conflict'],
    ['QUOTA_EXCEEDED', 'quota'],
    ['TENANT_READ_ONLY', 'read_only'],
    ['RATE_LIMITED', 'invalid'],
  ])('of the first run by %s: `failed`; of a repeat: `unknown`, for good', async (code, told) => {
    for (const repeat of ['command', 'safe'] as const) {
      const first = await proposed(await actionOf(repeat));
      const refusing = watched(first, refuses(code)).deps;
      expect(await endsWith(first, refusing)).toBe(code);
      expect(await press(first, refusing)).toBe(told);
      expect(await rowOf(first)).toMatchObject({ state: 'failed', result: { code: told } });
      expect(await press(first)).toBe('not_open');

      const again = await begunAgo(await proposed(await actionOf(repeat)), 60);
      expect(await press(again, watched(again, refuses(code)).deps)).toBe(told);
      expect(await rowOf(again)).toMatchObject({ state: 'unknown', result: null });
      const { reached, deps } = watched(again);
      expect([await press(again, deps), await goOn(again, deps)]).toEqual(['not_open', 'not_open']);
      expect(await outcomeOf(dismissProposal(me, again.id))).toBe('not_open');
      expect([reached.runs, await shown(again)]).toMatchObject([0, { state: 'unknown' }]);
    }
  });

  it('a first run that ends after a refused repeat: `confirmed` wins over `unknown`', async () => {
    const row = await proposed(await actionOf('safe'));
    const { deps } = watched(row, async (run) => {
      await setRow(row, `decided_at = now() - interval '41 seconds'`);
      expect(await press(row, watched(row, refuses('FORBIDDEN')).deps)).toBe('forbidden');
      expect(await stateOf(row)).toBe('unknown');
      return run();
    });
    expect(await press(row, deps)).toBe('done');
    expect(await stateOf(row)).toBe('confirmed');
  });
});

// ---------- the evidence ----------

describe('every action with a command id leaves evidence', () => {
  const paths = [...allRules()]
    .filter(([, rule]) => 'repeat' in rule && rule.repeat === 'command')
    .map(([path]) => path);

  it('the rules name at least the eleven of cac16ad20', () => {
    expect(paths.length).toBeGreaterThanOrEqual(11);
  });

  it.each(paths)('%s: found when done, by this user alone', async (path) => {
    const entry = entryOf(path);
    if (!entry) throw new Error(`no input for ${path}`);
    await refresh(w.a);
    await entry.prepare?.(
      (p, input) => callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, p, input),
      w.a.ids,
    );
    const { commandId: _, ...input } = entry.input(w.a.ids) as Obj;
    const row = await begunAgo(await proposed(act(path, input)), 0);
    const look = (of = row) => me.db.read((tx) => evidenceOf(tx, of));
    expect(await look()).toBeNull();
    const ran = await runAction(me, path, inputToRun(path, input, row.commandId), 'confirmed');
    expect(ran).toMatchObject({ ok: true });
    expect(await look()).toEqual(DONE);
    // Done with this command id, but not by the user of the proposal.
    expect(await look({ ...row, userId: colleague.user.id })).toBeNull();
    // Another proposal of the same action.
    expect(await look({ ...row, commandId: newId() })).toBeNull();
    expect(await shown(row)).toMatchObject({ state: 'confirmed' });
  });

  it('a booking that was cancelled before is found by its state, one a colleague cancels later is not', async () => {
    const booked = async () => {
      await entryOf('schedule.book')?.prepare?.(
        (p, input) => callAs(app, { host: w.a.ids.host, cookie: w.a.owner.cookie }, p, input),
        w.a.ids,
      );
      const input = entryOf('schedule.book')?.input(w.a.ids);
      const ran = await runAction(me, 'schedule.book', input, 'confirmed');
      expect(ran).toMatchObject({ ok: true });
      return ((ran as { output: Obj }).output as { id: string }).id;
    };
    const cancel = (bookingId: string) =>
      runAction(colleague, 'schedule.cancel', { bookingId, commandId: newId() }, 'confirmed');
    const look = (row: ProposalRow) => me.db.read((tx) => evidenceOf(tx, row));

    const early = await booked();
    expect(await cancel(early)).toMatchObject({ ok: true });
    const late = await booked();
    const [found, not] = [
      await begunAgo(await proposed(act('schedule.cancel', { bookingId: early })), 0),
      await begunAgo(await proposed(act('schedule.cancel', { bookingId: late })), 0),
    ];
    expect(await cancel(late)).toMatchObject({ ok: true });
    expect([await look(found), await look(not)]).toEqual([DONE, null]);
  });

  it('nothing is found of the other actions', async () => {
    for (const repeat of ['once', 'safe'] as const) {
      const row = await begunAgo(await proposed(await actionOf(repeat)), 0);
      const { procedure, input } = row;
      expect(await runAction(me, procedure as string, input, 'confirmed')).toMatchObject({
        ok: true,
      });
      expect(await me.db.read((tx) => evidenceOf(tx, row))).toBeNull();
    }
  });
});

// ---------- the user's own pages ----------

describe("the user's own pages", () => {
  interface Page {
    id: string;
    title: string;
    version: number;
  }
  const pages = async (title: string): Promise<Page[]> => {
    const ran = await runAction(me, 'personal.pages.list', {}, 'none');
    expect(ran).toMatchObject({ ok: true });
    return (ran as { output: { pages: Page[] } }).output.pages.filter((p) => p.title === title);
  };
  const root = () => ({ id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hello' } } });
  const create = (title: string) => act('personal.pages.create', { title, root: root() });
  const done = async (path: string, input: Obj) =>
    expect(await runAction(me, path, input, 'confirmed')).toMatchObject({ ok: true });
  const made = async (title: string): Promise<Page> => {
    await done('personal.pages.create', { title, root: root(), commandId: newId() });
    return (await pages(title))[0] as Page;
  };
  /** Confirmed and saved by a call that was killed before it could say so, a minute ago. */
  async function killedAfter(action: ProposalAction): Promise<ProposalRow> {
    const row = await proposed(action);
    before.set('ai.action_confirm', dies);
    await expect(press(row)).rejects.toThrow('killed');
    return begunAgo(row, 60);
  }

  it('create: a page that was removed since is made again by no press and no call of the turn', async () => {
    const title = `Kept ${newId()}`;
    const row = await killedAfter(create(title));
    const [page] = await pages(title);
    await done('personal.pages.remove', { id: page?.id });
    expect([await press(row), await goOn(row)]).toEqual(['running', 'running']);
    const late = await begunAgo(row, 180);
    expect(await shown(late)).toMatchObject({ state: 'unknown' });
    expect([await press(late), await goOn(late)]).toEqual(['not_open', 'not_open']);
    expect(await pages(title)).toEqual([]);
  });

  it('create: a page that is still there stays the only one', async () => {
    const title = `Kept ${newId()}`;
    const row = await killedAfter(create(title));
    expect([await press(row), await goOn(row)]).toEqual(['running', 'running']);
    expect(await pages(title)).toHaveLength(1);
  });

  it('update: runs once', async () => {
    const to = `New ${newId()}`;
    const { id } = await made(`Old ${newId()}`);
    const input = { id, title: to, expectedVersion: 1 };
    const row = await killedAfter(act('personal.pages.update', input));
    expect([await press(row), await goOn(row)]).toEqual(['running', 'running']);
    expect(await pages(to)).toMatchObject([{ id, version: 2 }]);
  });

  it('remove: a repeat finds no page and takes no other', async () => {
    const title = `Gone ${newId()}`;
    const { id } = await made(title);
    const other = await made(`Other ${newId()}`);
    const row = await killedAfter(act('personal.pages.remove', { id }));
    expect(await pages(title)).toEqual([]);
    expect(await goOn(row)).toBe('not_found');
    expect(await stateOf(row)).toBe('unknown');
    expect(await pages(other.title)).toEqual([other]);
  });
});

// ---------- the stop of staff ----------

const KINDS = ['create', 'update', 'workflow', 'action'] as const;
async function changeOf(kind: (typeof KINDS)[number]): Promise<ProposalAction> {
  if (kind === 'create') {
    return { kind, typeId: COMPANY, recordId: newId(), values: { [COMPANY_NAME]: 'Acme' } };
  }
  if (kind === 'update') {
    const values = { [NAME]: 'Renamed' };
    return { kind, typeId: DEAL, recordId: await addDeal(), expectedVersion: 1, values };
  }
  if (kind === 'action') return comment();
  const { workflowId, recordId } = w.a.ids;
  return { kind, workflowId, recordId };
}

describe('the mode staff set for everyone', () => {
  describe.each(MODES)('%s', (mode) => {
    const stops = mode === 'off' || mode === 'read_only';

    it.each(KINDS)('a press on a proposal of a turn, %s', async (kind) => {
      const row = await proposed(await changeOf(kind));
      staff.mode = mode;
      expect(await press(row)).toBe(stops ? 'assistant_off' : 'done');
      if (stops) {
        expect(await rowOf(row)).toMatchObject(OPEN);
        expect(await auditOf(row)).toEqual([]);
        expect(await me.db.read((tx) => evidenceOf(tx, row))).toBeNull();
      } else {
        expect(await stateOf(row)).toBe('confirmed');
      }
    });

    it('a proposal of a turn can be dismissed', async () => {
      const row = await proposed(comment());
      staff.mode = mode;
      await dismissProposal(me, row.id);
      expect(await stateOf(row)).toBe('dismissed');
    });

    it('a proposal of the old chat is confirmed as before, without a hash', async () => {
      const row = await ofTheChat(await changeOf('create'));
      staff.mode = mode;
      expect(await confirmProposal(me, row.id)).toMatchObject({
        recordId: row.recordId,
        version: 1,
      });
      expect(await rowOf(row)).toMatchObject({ state: 'confirmed', decidedBy: null });
    });
  });

  it.each(REPEATS)(
    '%s, stopped between the look and the run: open again, can be dismissed, and runs once later',
    async (repeat) => {
      const [first, second] = [
        await proposed(await actionOf(repeat)),
        await proposed(await actionOf(repeat)),
      ];
      for (const row of [first, second]) {
        const { reached, deps } = watched(row);
        staff.next = ['on', 'off'];
        expect(await press(row, deps)).toBe('assistant_off');
        expect(reached.runs).toBe(0);
        expect(await rowOf(row)).toMatchObject(OPEN);
        expect(await shown(row)).toMatchObject({ state: 'proposed' });
      }
      const { reached, deps } = watched(first);
      expect(await press(first, deps)).toBe('done');
      expect(await press(first, deps)).toBe('done');
      expect([reached.runs, await stateOf(first)]).toEqual([1, 'confirmed']);
      expect((await auditOf(first)).map(({ action }) => action)).toEqual([
        'ai.action_start',
        'ai.action_reopen',
        'ai.action_start',
        'ai.action_confirm',
      ]);
      await dismissProposal(me, second.id);
      expect(await stateOf(second)).toBe('dismissed');
    },
  );

  it.each(['off', 'read_only'])('a `running` row stays `running` while %s', async (mode) => {
    for (const kind of KINDS) {
      const row = await begunAgo(await proposed(await changeOf(kind)), 60);
      staff.mode = mode;
      expect([await press(row), await goOn(row)], kind).toEqual(['assistant_off', 'assistant_off']);
      // Stopped only between the look and the run.
      staff.mode = 'on';
      if (kind === 'action') {
        staff.next = ['on', mode];
        expect(await press(row)).toBe('assistant_off');
      }
      expect(await stateOf(row), kind).toBe('running');
      expect(await press(row), kind).toBe('done');
    }
  });

  it('a repeat stopped between the look and the run finds what the first run saved', async () => {
    const row = await begunAgo(await proposed(comment()), 60);
    const { reached, deps } = watched(row);
    // The first call saves while this one asks.
    const mode = vi.fn(async () => {
      if (mode.mock.calls.length < 2) return 'on' as const;
      const input = inputToRun('comments.create', row.input, row.commandId);
      expect(await runAction(me, 'comments.create', input, 'confirmed')).toMatchObject({
        ok: true,
      });
      return 'off' as const;
    });
    expect(await press(row, { ...deps, mode })).toBe('done');
    expect([reached.runs, await stateOf(row)]).toEqual([0, 'confirmed']);
  });
});

describe('the workspace loses the assistant', () => {
  /** A request that began with the features of the cache; they are read anew without the assistant. */
  const later = () => {
    const features = me.runtime.features.filter((key) => key !== 'assistant.core');
    expect(features).toHaveLength(me.runtime.features.length - 1);
    const runtimeNow = vi.fn(async (o?: { fresh?: boolean }) =>
      o?.fresh ? { ...me.runtime, features } : me.runtime,
    );
    return { runtimeNow, ctx: { ...me, runtimeNow } as TenantContext };
  };

  it.each(KINDS)(
    'a press on a proposal of a turn, %s: refused, and it stays open',
    async (kind) => {
      const row = await proposed(await changeOf(kind));
      const { ctx } = later();
      expect(await press(row, {}, ctx)).toBe('feature_off');
      expect(await rowOf(row)).toMatchObject(OPEN);
      expect(await auditOf(row)).toEqual([]);
      expect(await me.db.read((tx) => evidenceOf(tx, row))).toBeNull();
      // It can be put away, or confirmed once the workspace has the assistant again.
      expect(await press(row)).toBe('done');
      const other = await proposed(await changeOf(kind));
      await dismissProposal(ctx, other.id);
      expect(await stateOf(other)).toBe('dismissed');
    },
  );

  it.each(KINDS)('a `running` row stays `running`, %s', async (kind) => {
    const row = await begunAgo(await proposed(await changeOf(kind)), 60);
    const { ctx } = later();
    expect([await press(row, {}, ctx), await goOn(row, {}, ctx)]).toEqual([
      'feature_off',
      'feature_off',
    ]);
    expect(await stateOf(row)).toBe('running');
    expect(await me.db.read((tx) => evidenceOf(tx, row))).toBeNull();
  });

  it('what was saved before is told, and a proposal of the old chat asks nothing', async () => {
    const saved = await proposed(await changeOf('create'));
    expect(await press(saved)).toBe('done');
    const { ctx, runtimeNow } = later();
    expect(await press(saved, {}, ctx)).toBe('done');
    const row = await ofTheChat(await changeOf('create'));
    expect(await confirmProposal(ctx, row.id)).toMatchObject({ version: 1 });
    expect(runtimeNow).not.toHaveBeenCalled();
  });

  it('nobody can say whether it has it: an error, and nothing is saved', async () => {
    const row = await proposed(await changeOf('create'));
    const runtimeNow = () => Promise.reject(new Error('the database is away'));
    const ctx = { ...me, runtimeNow } as TenantContext;
    await expect(press(row, {}, ctx)).rejects.toThrow('the database is away');
    expect(await rowOf(row)).toMatchObject(OPEN);
  });
});

describe('`reopenProposal`', () => {
  it('opens no row that was carried out, decided, or never begun', async () => {
    const done = await begunAgo(await proposed(comment()), 60);
    const input = inputToRun('comments.create', done.input, done.commandId);
    await runAction(me, 'comments.create', input, 'confirmed');
    expect(await reopenProposal(me, done)).toEqual(DONE);
    expect(await stateOf(done)).toBe('confirmed');
    const open = await proposed(comment());
    expect(await reopenProposal(me, open)).toBeNull();
    await dismissProposal(me, open.id);
    expect(await reopenProposal(me, open)).toBeNull();
    expect(await stateOf(open)).toBe('dismissed');
  });

  it('with a lease only while the caller holds the turn', async () => {
    const row = await begunAgo(await proposed(comment()), 60);
    const lease = { turnId: row.turnId as string, userId: user.userId, leaseId: newId() };
    await expect(reopenProposal(me, row, lease)).rejects.toThrow();
    expect(await stateOf(row)).toBe('running');
  });

  it('a late first call of a command still wins', async () => {
    const row = await proposed(comment());
    const { deps } = watched(row, async (run) => {
      expect(await reopenProposal(me, await rowOf(row))).toBeNull();
      expect(await rowOf(row)).toMatchObject(OPEN);
      return run();
    });
    expect(await press(row, deps)).toBe('done');
    expect(await stateOf(row)).toBe('confirmed');
  });
});

// ---------- the card at the press ----------

describe('the card at the press (H18)', () => {
  const by = (cardHash?: string) => ({ decidedBy: 'user', cardHash }) as const;

  it('H18: a record that was renamed since: `card_changed`, nothing saved; the new hash saves', async () => {
    const deal = await addDeal('Old name');
    const row = await proposed(comment('Call them back', deal));
    const seen = await hashSeen(me, row.id);
    const values = { [NAME]: 'Another name' };
    await colleague.store.update(DEAL, deal, { expectedVersion: 1, values });
    const { reached, deps } = watched(row);
    expect(await outcomeOf(confirmProposal(me, row.id, by(seen), deps))).toBe('card_changed');
    expect(reached.runs).toBe(0);
    expect(await rowOf(row)).toMatchObject(OPEN);
    // The answer is read again.
    const now = await hashSeen(me, row.id);
    expect(now).not.toBe(seen);
    expect(await outcomeOf(confirmProposal(me, row.id, by(now), deps))).toBe('done');
    expect(reached.runs).toBe(1);
  });

  it('H18: an option that was given another label', async () => {
    const values = { [NAME]: 'With a stage', [STAGE]: 'lead' };
    const row = await proposed({ kind: 'create', typeId: DEAL, recordId: newId(), values });
    const seen = await hashSeen(me, row.id);
    const relabelled = {
      ...me,
      config: {
        ...me.config,
        recordTypes: me.config.recordTypes.map((type) => ({
          ...type,
          fields: type.fields.map((field) =>
            field.id === STAGE && 'options' in field
              ? {
                  ...field,
                  options: field.options?.map((o) =>
                    o.id === 'lead' ? { ...o, label: { en: 'Lost for good' } } : o,
                  ),
                }
              : field,
          ),
        })),
      },
    } as TenantContext;
    expect(await outcomeOf(confirmProposal(relabelled, row.id, by(seen)))).toBe('card_changed');
    expect(await rowOf(row)).toMatchObject(OPEN);
    const now = await hashSeen(relabelled, row.id);
    expect(await outcomeOf(confirmProposal(relabelled, row.id, by(now)))).toBe('done');
  });

  it('H18: a missing hash is refused for a `write` and for an `always` action of a turn', async () => {
    const write = await proposed(await changeOf('create'));
    const always = await proposed(comment());
    expect(ruleOf('comments.create')).toMatchObject({ class: 'always' });
    for (const row of [write, always]) {
      expect(await outcomeOf(confirmProposal(me, row.id))).toBe('card_changed');
      expect(await rowOf(row)).toMatchObject(OPEN);
    }
  });

  it('H18: what the switch began was seen by nobody: a press on it needs the card too', async () => {
    const deal = await addDeal('Before the switch');
    for (const repeat of ['command', 'safe'] as const) {
      const action = repeat === 'command' ? comment('Hi', deal) : await actionOf(repeat);
      const row = await proposed(action);
      await begunAgo(row, 60);
      await setRow(row, `decided_by = 'switch'`);
      const { reached, deps } = watched(row);
      expect(await outcomeOf(confirmProposal(me, row.id, by(), deps))).toBe('card_changed');
      expect(await outcomeOf(confirmProposal(me, row.id, by('old'), deps))).toBe('card_changed');
      expect([reached.runs, await stateOf(row)]).toEqual([0, 'running']);
      expect(await press(row, deps)).toBe('done');
      expect([reached.runs, await stateOf(row)]).toEqual([1, 'confirmed']);
    }
    // Its card cannot be shown any more: nobody can finish it, and nobody can say what became of it.
    const row = await proposed(comment('Hi', deal));
    await begunAgo(row, 60);
    await setRow(row, `decided_by = 'switch'`);
    await colleague.store.remove(DEAL, deal, { expectedVersion: 1 });
    expect(await outcomeOf(confirmProposal(me, row.id, by()))).toBe('expired');
    expect(await stateOf(row)).toBe('unknown');
  });

  it('H18: another card, and another press has ended it meanwhile: what became of it is told', async () => {
    const said = { running: 'running', failed: 'not_open', unknown: 'not_open' };
    for (const [state, told] of Object.entries(said)) {
      const row = await proposed(comment());
      // Between the look at the row and the look at its card.
      const mode = async () => {
        const result = state === 'failed' ? `'{"code":"conflict"}'::jsonb` : 'null';
        await setRow(
          row,
          `state = '${state}', decided_by = 'user', decided_at = now(), result = ${result}`,
        );
        return 'on' as const;
      };
      expect(await outcomeOf(confirmProposal(me, row.id, by('old'), { mode })), state).toBe(told);
      expect(await stateOf(row)).toBe(state);
    }
  });

  it('H18: through the API: the code alone, then the hash read again saves, and no id is answered', async () => {
    const SECRET = 'SECRET-WORDS';
    const row = await proposed(comment(SECRET));
    // With the roles of now, as `me` has them.
    const roles = createRoleCache({ ttlMs: 0 });
    const api = testApp({ roles }).as(w.a.owner, w.a.ids.host);
    const { id: proposalId, conversationId: id } = await rowOf(row);
    expect(await api.call('ai.actionConfirm', { proposalId })).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'proposalId', code: 'card_changed' }] } },
    });
    const answer = await api.call('ai.conversationGet', { id });
    const { messages } = answer.data as { messages: { parts: Obj[] }[] };
    const part = messages.flatMap((m) => m.parts).find((p) => p.proposalId === proposalId);
    const confirmed = await api.call('ai.actionConfirm', { proposalId, cardHash: part?.cardHash });
    expect(confirmed).toEqual({ status: 200, data: { state: 'confirmed' } });
    expect((await rowOf(row)).result).toEqual({ done: true });
  });

  it('a card that cannot be shown any more: `expired`, and the row stays', async () => {
    const deal = await addDeal('Goes away');
    const row = await proposed(comment('Call them back', deal));
    const seen = await hashSeen(me, row.id);
    await colleague.store.remove(DEAL, deal, { expectedVersion: 1 });
    expect(await shown(row)).toMatchObject({ state: 'expired' });
    expect(await outcomeOf(confirmProposal(me, row.id, by(seen)))).toBe('expired');
    expect(await rowOf(row)).toMatchObject(OPEN);
  });
});

// ---------- the others ----------

describe('what a colleague saves between the proposal and the press', () => {
  const versions = async (): Promise<number[]> =>
    (await listVersions(me.db)).map(({ version }) => version);
  let fields = 0;
  /** The colleague publishes a version with one more field of a deal. */
  async function publishes(): Promise<number> {
    const { db, actor } = colleague;
    const draft = await getDraft(db);
    if (!draft) throw new Error('the workspace has no setup');
    fields += 1;
    const body = {
      typeId: DEAL,
      type: 'text',
      name: { en: `More ${fields}` },
      order: 900 + fields,
    };
    const { rev } = await applyDraftOps(db, actor, {
      expectedRev: draft.rev,
      ops: [{ op: 'add', object: { id: newId(), kind: 'field', key: `x_more_${fields}`, body } }],
    });
    return (await publish(db, actor, { baseVersion: draft.baseVersion, expectedRev: rev })).version;
  }
  /** The model asks for a roll-back, as `use_action` takes it. */
  async function asks(input: Obj): Promise<{ answer: Obj; rows: ProposalRow[] }> {
    const run = await newRun();
    const answer = (await caller(me, run)('use_action', {
      action: 'builder.rollback',
      input,
    })) as Obj;
    const { turnId } = run.held.lease;
    await endRun(run);
    return { answer, rows: await turnProposals(me.db, me.user.id, turnId) };
  }

  it('a roll-back that does not say which version it replaces is refused, with where to get it', async () => {
    const live = await publishes();
    const { answer, rows } = await asks({ toVersion: live - 1 });
    expect(answer).toEqual({
      error: 'invalid_input',
      message: expect.stringContaining('builder.versions'),
      issues: [{ path: 'expectedVersion', code: 'required' }],
    });
    expect(rows).toEqual([]);
    // The schema that `find_actions` gives asks for it too.
    const schema = offeredAction('builder.rollback')?.input ?? null;
    expect(schema).toMatchObject({ required: ['toVersion'] });
    expect(givenSchema('builder.rollback', schema)).toMatchObject({
      required: ['toVersion', 'expectedVersion'],
    });
  });

  it('a version published meanwhile stays live: `conflict`, and the user is told', async () => {
    const seen = await publishes();
    const { rows } = await asks({ toVersion: seen - 1, expectedVersion: seen });
    const [row] = rows as [ProposalRow];
    expect((await shown(row)).card).toMatchObject({
      rows: [
        { labelKey: 'assistant:card.toVersion', value: seen - 1 },
        { labelKey: 'assistant:card.replacesVersion', value: seen },
      ],
    });
    const theirs = await publishes();
    const before = await versions();
    expect(before[0]).toBe(theirs);
    expect(await press(row)).toBe('conflict');
    expect(await versions()).toEqual(before);
    expect(await shown(row)).toMatchObject({ state: 'failed', code: 'conflict' });
  });

  it('without one the roll-back is made', async () => {
    const seen = await publishes();
    const { answer, rows } = await asks({ toVersion: seen - 1, expectedVersion: seen });
    expect(answer).toMatchObject({ proposed: true });
    const [row] = rows as [ProposalRow];
    expect(await press(row)).toBe('done');
    expect(await stateOf(row)).toBe('confirmed');
    const [newest] = await listVersions(me.db);
    expect(newest).toMatchObject({ version: seen + 1, source: 'rollback' });
  });

  it('a lock of a period needs no version: another day it stands at is another card', async () => {
    const at = { legalEntityId: w.a.ids.entityId as string, area: 'purchases' };
    const row = await proposed(act('finance.periods.lock', { ...at, through: '2026-03-31' }));
    const cardHash = await hashSeen(me, row.id);
    const { db, actor } = colleague;
    await lockPeriod({ db, actor }, { ...at, through: '2026-01-31' });
    const { reached, deps } = watched(row);
    const pressed = confirmProposal(me, row.id, { decidedBy: 'user', cardHash }, deps);
    expect(await outcomeOf(pressed)).toBe('card_changed');
    expect(reached.runs).toBe(0);
    expect(await rowOf(row)).toMatchObject(OPEN);
  });
});

describe('who and what', () => {
  it('a dismiss against a confirm at once: one wins', async () => {
    for (let round = 0; round < 5; round += 1) {
      const row = await proposed(comment());
      const { reached, deps } = watched(row);
      const cardHash = await hashSeen(me, row.id);
      const [confirm, dismiss] = await Promise.all([
        outcomeOf(confirmProposal(me, row.id, { decidedBy: 'user', cardHash }, deps)),
        outcomeOf(dismissProposal(me, row.id)),
      ]);
      expect([
        ['done', 'not_open', 1, 'confirmed'],
        ['not_open', 'done', 0, 'dismissed'],
      ]).toContainEqual([confirm, dismiss, reached.runs, await stateOf(row)]);
    }
  });

  it("a colleague's id: `not_found`, and nothing is written", async () => {
    const row = await proposed(comment());
    const by = { decidedBy: 'user', cardHash: await hashSeen(me, row.id) } as const;
    expect(await outcomeOf(confirmProposal(colleague, row.id, by))).toBe('not_found');
    expect(await outcomeOf(dismissProposal(colleague, row.id))).toBe('not_found');
    expect(await rowOf(row)).toMatchObject(OPEN);
  });

  it('a press with `ai.actions` off is refused before the row is read, and marks nothing', async () => {
    const row = await begunAgo(await proposed(comment()), 60);
    const ctx = { ...me, features: me.features.filter((f) => f !== 'ai.actions') };
    expect(await press(row, {}, ctx)).toBe('feature_off');
    expect(await outcomeOf(confirmProposal(ctx, newId()))).toBe('feature_off');
    expect(await stateOf(row)).toBe('running');
  });

  // Attack 19 of docs/design/part-46.md. The actions on a user's own fields are of part 47; they come
  // through here as any other action does.
  it('attack 19: the audit names who, the turn, the action and the type; no field and no value', async () => {
    const [fieldId, secret] = [newId(), 'SECRET-FIELD-NAME'];
    const input = {
      typeId: DEAL,
      recordId: dealId,
      body: 'Hi',
      fieldId,
      name: { en: secret },
      value: secret,
    };
    const row = await proposed(act('comments.create', input));
    await setRow(row, `state = 'running', decided_by = 'user', decided_at = now()`);
    const { deps } = watched(row);
    expect(await goOn(row, deps)).toBe('done');
    const real = await proposed(comment(secret));
    expect(await press(real)).toBe('done');
    const { conversationId } = await rowOf(real);
    const trail = await auditOf(real);
    expect(trail.map(({ action }) => action)).toEqual(['ai.action_start', 'ai.action_confirm']);
    expect(trail[1]?.detail).toEqual({
      conversationId,
      turnId: real.turnId,
      proposalId: real.id,
      commandId: real.commandId,
      kind: 'action',
      procedure: 'comments.create',
      typeId: DEAL,
      decidedBy: 'user',
    });
    for (const { detail } of [...(await auditOf(row)), ...trail]) {
      expect(detail).toMatchObject({ procedure: 'comments.create' });
    }
    const said = JSON.stringify([await auditOf(row), trail]);
    expect(said).not.toContain(secret);
    expect(said).not.toContain(fieldId);
    const events = await asOwner(
      user.tenantId,
      `select payload from tenant.outbox where tenant_id = $1 and payload->>'proposalId' in ($2, $3)`,
      [row.id, real.id],
    );
    expect(events.length).toBeGreaterThan(0);
    expect(JSON.stringify(events)).not.toContain(secret);
  });
});
