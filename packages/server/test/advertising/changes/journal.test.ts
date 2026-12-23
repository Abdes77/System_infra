// @vitest-environment node
// The journal's transitions (Q41.1150, step TADSS15a) against the real table: which moves exist and
// what each may write, one worker at a time, and that nothing whose request may have left is sent
// again or cancelled.
import {
  commitChange,
  type DbTarget,
  getTenantDb,
  type Json,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertSql, inTenant } from '../../../../db/test/contract/support.ts';
import { tenantRows } from '../../../../db/test/tenant-rows.ts';
import {
  CANCEL_REASONS,
  CHANGE_STATES,
  type ChangeRow,
  type ChangeSet,
  type ChangeState,
  cancelOpen,
  DECIDERS,
  type Decider,
  endsUnapplied,
  isCapUnderWay,
  JournalError,
  type MoveInput,
  mayMove,
  moveChange,
  moveOne,
  noteOpenStep,
  noteUnapplied,
  setBack,
  stillMine,
  TRANSITIONS,
  WAIT_REASONS,
  type WaitReason,
  wakeWaiting,
} from '../../../src/advertising/changes/journal.ts';
import { attackCase } from '../attacks/cases.ts';

const NOW = '2027-02-10T12:00:00.000Z';
const LATER = '2027-02-10T13:00:00.000Z';
const BEFORE = '2027-02-10T11:00:00.000Z';
const P1 = newId();
const actor = { userId: P1, staffId: null, requestId: 'test.advertising.journal' };

let t1: string;
let t2: string;
let target: DbTarget;
let db: TenantDb;
let db2: TenantDb;
beforeAll(async () => {
  const first = await createTestTenant();
  t1 = first.tenantId;
  target = first.target;
  t2 = (await createTestTenant()).tenantId;
  db = getTenantDb(t1);
  db2 = getTenantDb(t2);
  // Several connections, open and used: on a cold pool a second transaction beside an open one waits
  // for the first, and a test of two at once would pass only after another test.
  await Promise.all([1, 2, 3].map(() => db.read((tx) => tx.query('select pg_sleep(0.05)'))));
});
afterAll(async () => {
  for (const id of [t1, t2]) if (id !== undefined) await purgeTenant(id);
});

/** One write of a test, as a caller of `moveChange` makes it. */
const write = <T>(apply: (tx: TenantWriteTx) => Promise<T>, on: TenantDb = db): Promise<T> =>
  commitChange(on, {
    actor,
    action: 'journaltest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'journaltest.noise', payload: {} }],
  });

const SAFETY = { basis: { kind: 'safety', cause: 'stopped', at: NOW } };
const CAP = { action: { kind: 'set_account_cap', moreMinor: 100 } };
const step = (key: string): Json => ({ key, value: null, at: BEFORE });

/** What a row in `state` has, beside the factory's columns. */
function inState(state: ChangeState): Record<string, Json> {
  const sent = { attempt: 1, sent_at: BEFORE, first_sent_at: BEFORE };
  const more: Partial<Record<ChangeState, Record<string, Json>>> = {
    waiting: { wait_reason: 'parent', next_at: BEFORE },
    sending: sent,
    unknown: sent,
    applied: sent,
    failed: { error: { code: 'our_mistake' } },
    cancelled: { cancel_reason: 'stopped' },
  };
  return { state, ...more[state] };
}
async function put(
  tx: TenantWriteTx,
  state: ChangeState,
  over: Record<string, Json> = {},
): Promise<string> {
  const { row } = tenantRows.ads_changes?.(tx.tenantId) ?? {};
  const full = { ...row, ...inState(state), ...over } as Record<string, Json>;
  const { text, params } = insertSql('ads_changes', full);
  await tx.query(text, params);
  return full.id as string;
}
const look = async (tx: { query: TenantWriteTx['query'] }, id: string): Promise<ChangeRow> => {
  const [row] = await tx.query<ChangeRow>('select * from tenant.ads_changes where id = $1::uuid', [
    id,
  ]);
  if (row === undefined) throw new Error(`no change ${id}`);
  return row;
};
const read = (id: string) => db.read((tx) => look(tx, id));

const APPROVED = { approved_by: P1, approved_at: NOW };
/** The least a move into `to` must give. */
const LEAST: Record<ChangeState, ChangeSet> = {
  proposed: {},
  waiting: { wait_reason: 'account', next_at: LATER },
  ready: {},
  sending: {},
  unknown: {},
  applied: {},
  failed: { error: { code: 'refused_by_platform' } },
  refused: {},
  cancelled: { cancel_reason: 'rejected' },
};
type Over = Partial<Omit<MoveInput, 'set'>> & { set?: ChangeSet };
const IN_FLIGHT: ChangeState[] = ['sending', 'unknown'];
const ENDS: ChangeState[] = ['failed', 'refused', 'cancelled'];
/** A move that is right when the row allows it, with `over` on it. */
const given = (id: string, from: ChangeState, to: ChangeState, over: Over = {}): MoveInput => ({
  id,
  from,
  to,
  by: 'staff',
  now: NOW,
  ...(IN_FLIGHT.includes(from) ? { attempt: 1 } : {}),
  ...over,
  set: { ...LEAST[to], ...(from === 'proposed' && to === 'ready' ? APPROVED : {}), ...over.set },
});

/** The error of a refused move; a move that is not refused fails the test. */
async function refusal(move: Promise<unknown>): Promise<JournalError> {
  const answer = await move.then(
    (row) => new Error(`not refused: ${JSON.stringify(row)}`),
    (error: unknown) => error,
  );
  if (!(answer instanceof JournalError)) throw answer;
  return answer;
}
const why = async (move: Promise<unknown>) => (await refusal(move)).message.split(': ')[1];

// The table of Q41.1150 and the four moves the brief adds, written out a second time.
const ALLOWED: Record<ChangeState | 'new', string> = {
  new: 'proposed ready waiting',
  proposed: 'ready cancelled',
  waiting: 'ready cancelled',
  ready: 'sending waiting refused proposed cancelled',
  sending: 'applied failed unknown ready waiting',
  unknown: 'applied ready failed waiting',
  applied: '',
  failed: 'ready',
  refused: 'ready',
  cancelled: 'ready',
};
const allowed = (from: ChangeState | null, to: ChangeState) =>
  ALLOWED[from ?? 'new'].split(' ').includes(to);

describe('the transitions', () => {
  it('each of the ten times nine pairs is allowed or not as the table says; the table is frozen', () => {
    const froms = [null, ...CHANGE_STATES];
    expect(froms.length * CHANGE_STATES.length).toBe(90);
    for (const from of froms) {
      for (const to of CHANGE_STATES) {
        expect(mayMove(from, to), `${from} to ${to}`).toBe(allowed(from, to));
      }
    }
    expect(Object.keys(TRANSITIONS).sort()).toEqual(Object.keys(ALLOWED).sort());
    expect(Object.isFrozen(TRANSITIONS)).toBe(true);
    for (const to of Object.values(TRANSITIONS)) expect(Object.isFrozen(to)).toBe(true);
  });

  it('moveChange moves a row on every allowed pair and throws with both states on every other', async () => {
    await write(async (tx) => {
      for (const from of CHANGE_STATES) {
        for (const to of CHANGE_STATES) {
          const id = await put(tx, from);
          if (allowed(from, to)) {
            const row = await moveChange(tx, given(id, from, to));
            expect(row?.state, `${from} to ${to}`).toBe(to);
          } else {
            const error = await refusal(moveChange(tx, given(id, from, to)));
            expect([error.from, error.to, error.name]).toEqual([from, to, 'JournalError']);
            expect((await look(tx, id)).state).toBe(from);
          }
        }
      }
    });
  });

  it('several states may be expected at once: one that may not move refuses, another state is null', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'waiting');
      const from: ChangeState[] = ['proposed', 'ready'];
      expect(await moveChange(tx, { ...given(id, 'ready', 'cancelled'), from })).toBeNull();
      const open: ChangeState[] = [...from, 'waiting'];
      const wrong = moveChange(tx, {
        ...given(id, 'ready', 'cancelled'),
        from: [...open, 'sending'],
      });
      expect((await refusal(wrong)).from).toBe('sending');
      const none = moveChange(tx, { ...given(id, 'ready', 'cancelled'), from: [] });
      expect((await refusal(none)).from).toBeNull();
      const row = await moveChange(tx, { ...given(id, 'ready', 'cancelled'), from: open });
      expect(row?.state).toBe('cancelled');
    });
  });

  it('an unknown change and one of another tenant read as not there', async () => {
    const other = await write((tx) => put(tx, 'ready'), db2);
    await write(async (tx) => {
      for (const id of [newId(), other]) {
        expect(await moveChange(tx, given(id, 'ready', 'sending'))).toBeNull();
        expect(await stillMine(tx, id, 1)).toBe(false);
      }
      expect(await cancelOpen(tx, { exceptSafety: true, by: 'staff' })).not.toContain(other);
    });
    expect((await db2.read((tx) => look(tx, other))).state).toBe('ready');
  });
});

// A value for every column a caller could name.
const VALUES: Record<string, unknown> = {
  wait_reason: 'account',
  cancel_reason: 'rejected',
  next_at: LATER,
  read_back_at: NOW,
  steps: [step('budget')],
  partial: true,
  open_step: null,
  joined_to: newId(),
  guard: { verdict: 'ok' },
  before: { budget: 1 },
  external_id: '999',
  error: { code: 'quota' },
  error_message: 'words',
  noted: { differs: true },
  need: 'sign_in',
  need_who: 'tenant',
  need_since: NOW,
  holds_account: true,
  approved_by: P1,
  approved_at: NOW,
  decided_by_staff: P1,
};
const NEED = { need: 'sign_in', need_who: 'tenant', need_since: NOW } as const;
/** Which of them a move into each state takes, written out a second time. */
const TAKES: Record<ChangeState, string> = {
  proposed: 'guard',
  waiting:
    'wait_reason next_at steps noted error error_message guard partial open_step read_back_at need need_who need_since holds_account',
  ready:
    'next_at steps noted error error_message partial open_step read_back_at approved_by approved_at decided_by_staff',
  sending: 'guard before joined_to',
  unknown: 'next_at steps noted error error_message partial',
  applied: 'steps noted external_id read_back_at',
  failed:
    'error error_message steps noted partial open_step read_back_at need need_who need_since holds_account',
  refused: 'guard error partial',
  cancelled: 'cancel_reason partial decided_by_staff',
};
/** A state each target can be reached from. */
const FROM: Record<ChangeState, ChangeState> = {
  proposed: 'ready',
  waiting: 'sending',
  ready: 'waiting',
  sending: 'ready',
  unknown: 'sending',
  applied: 'sending',
  failed: 'sending',
  refused: 'ready',
  cancelled: 'ready',
};

describe('what a move writes', () => {
  it('takes each column of the target state and refuses every other', async () => {
    await write(async (tx) => {
      for (const to of CHANGE_STATES) {
        for (const [column, value] of Object.entries(VALUES)) {
          const together = column.startsWith('need')
            ? NEED
            : column.startsWith('approved')
              ? APPROVED
              : column === 'holds_account'
                ? NEED
                : {};
          // An end takes `false` only, and a failed change holds no account.
          const ends = ENDS.includes(to);
          const fit =
            (column === 'partial' && ends) || (column === 'holds_account' && to === 'failed')
              ? false
              : value;
          const set = { ...together, [column]: fit } as ChangeSet;
          const id = await put(tx, FROM[to]);
          const move = moveChange(tx, given(id, FROM[to], to, { set }));
          if (TAKES[to].split(' ').includes(column)) {
            const row = (await move) as Record<string, unknown> | null;
            const got = row?.[column];
            const text = got instanceof Date ? got.toISOString() : got;
            expect(text, `${column} in ${to}`).toEqual(fit);
          } else {
            await refusal(move);
            expect((await look(tx, id)).state).toBe(FROM[to]);
          }
        }
      }
    });
  });

  it('never the key, the account, the action, the basis or raising, nor what the journal counts itself', async () => {
    const never: Record<string, unknown> = {
      change_key: 'a'.repeat(64),
      account_id: newId(),
      action: {},
      basis: { kind: 'safety' },
      raising: false,
      reason: {},
      plan_id: newId(),
      tenant_id: t2,
      id: newId(),
      state: 'applied',
      attempt: 0,
      unapplied: 0,
      sent_at: null,
      first_sent_at: null,
      missing_reads: 2,
      undo_of: null,
      created_at: NOW,
      'state = state --': 1,
    };
    await write(async (tx) => {
      for (const to of CHANGE_STATES) {
        const id = await put(tx, FROM[to]);
        const before = await look(tx, id);
        for (const [column, value] of Object.entries(never)) {
          const set = { [column]: value } as ChangeSet;
          expect(await why(moveChange(tx, given(id, FROM[to], to, { set })))).toBe(
            `it may not set ${column}`,
          );
        }
        expect(await look(tx, id)).toEqual(before);
      }
    });
  });

  it.each<[string, ChangeState, ChangeState, Over]>([
    ['waiting without next_at', 'ready', 'waiting', { set: { next_at: null } }],
    ['waiting without a reason', 'ready', 'waiting', { set: { wait_reason: undefined } }],
    [
      'a reason that is not in the list',
      'ready',
      'waiting',
      { set: { wait_reason: 'no' as never } },
    ],
    ['failed without error', 'sending', 'failed', { set: { error: null } }],
    ['failed with error undefined', 'sending', 'failed', { set: { error: undefined } }],
    ['cancelled without a reason', 'ready', 'cancelled', { set: { cancel_reason: undefined } }],
    [
      'a cancel reason not in the list',
      'ready',
      'cancelled',
      { set: { cancel_reason: 'x' as never } },
    ],
    ['one third of a need', 'ready', 'waiting', { set: { need: 'sign_in' } }],
    ['two thirds of a need', 'sending', 'failed', { set: { ...NEED, need_since: null } }],
    ['a hold without a need', 'ready', 'waiting', { set: { holds_account: true } }],
    ['a hold of a failed change', 'sending', 'failed', { set: { ...NEED, holds_account: true } }],
    [
      'a proposal ready by itself',
      'proposed',
      'ready',
      { set: { approved_by: undefined, approved_at: undefined } },
    ],
    ['an approval without its time', 'waiting', 'ready', { set: { approved_by: P1 } }],
    [
      'an open step by hand',
      'sending',
      'waiting',
      { set: { open_step: { key: 'a', at: NOW } as never } },
    ],
    ['steps that are no list', 'sending', 'applied', { set: { steps: {} as never } }],
    ['partial false that is no end', 'waiting', 'ready', { set: { partial: false } }],
    ['a refusal that stays half done', 'ready', 'refused', { set: { partial: true } }],
    ['nobody we know', 'ready', 'sending', { by: 'somebody' as never }],
    ['no attempt out of sending', 'sending', 'applied', { attempt: undefined }],
    ['no attempt out of unknown', 'unknown', 'applied', { attempt: undefined }],
    ['attempt 0', 'sending', 'applied', { attempt: 0 }],
    ['half an attempt', 'sending', 'applied', { attempt: 1.5 }],
  ])('refuses %s', async (_name, from, to, over) => {
    const id = await write((tx) => put(tx, from));
    const error = await refusal(write((tx) => moveChange(tx, given(id, from, to, over))));
    expect([error.from, error.to]).toEqual([from, to]);
    expect((await read(id)).state).toBe(from);
  });

  it('refuses proposed for a change that was sent, until it is set back', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'ready', { ...inState('sending'), state: 'ready' });
      expect(await why(moveChange(tx, given(id, 'ready', 'proposed')))).toBe('it was sent before');
      await moveChange(tx, given(id, 'ready', 'refused'));
      expect((await setBack(tx, { id, by: 'plan', now: NOW }))?.sent_at).toBeNull();
      expect((await moveChange(tx, given(id, 'ready', 'proposed')))?.state).toBe('proposed');
    });
  });

  it('a claim counts the attempt and sets the times; the first one stays', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'ready', {
        missing_reads: 2,
        read_back_at: BEFORE,
        joined_to: newId(),
      });
      const first = await moveChange(tx, given(id, 'ready', 'sending'));
      expect(first).toMatchObject({ attempt: 1, missing_reads: 0, read_back_at: null });
      expect(first).toMatchObject({ joined_to: null, sent_at: new Date(NOW) });
      await moveChange(tx, given(id, 'sending', 'ready'));
      const second = await moveChange(tx, given(id, 'ready', 'sending', { now: LATER }));
      expect(second).toMatchObject({
        attempt: 2,
        sent_at: new Date(LATER),
        first_sent_at: new Date(NOW),
      });
    });
  });

  it('every move clears what belonged to the state before', async () => {
    const need = { ...NEED, holds_account: true, error: { code: 'auth' }, error_message: 'words' };
    const none = {
      wait_reason: null,
      next_at: null,
      need: null,
      need_who: null,
      need_since: null,
      holds_account: false,
      error: null,
      error_message: null,
    };
    await write(async (tx) => {
      for (const to of ['ready', 'cancelled'] as const) {
        const id = await put(tx, 'waiting', need);
        expect(await moveChange(tx, given(id, 'waiting', to))).toMatchObject(none);
      }
      const failed = await put(tx, 'failed', { ...NEED, error_message: 'words' });
      expect(await setBack(tx, { id: failed, by: 'staff', now: NOW })).toMatchObject(none);
      const cancelled = await put(tx, 'cancelled');
      const back = await setBack(tx, { id: cancelled, by: 'staff', now: NOW });
      expect(back?.cancel_reason).toBeNull();
      // Half done, and then all of it.
      const half = await put(tx, 'sending', { partial: true });
      const done = await moveChange(
        tx,
        given(half, 'sending', 'applied', { set: { external_id: '9' } }),
      );
      expect(done).toMatchObject({ partial: false, external_id: '9' });
      // It waits for a person again.
      const ready = await put(tx, 'ready', APPROVED);
      const proposed = await moveChange(tx, given(ready, 'ready', 'proposed'));
      expect(proposed).toMatchObject({ approved_by: null, approved_at: null });
    });
  });
});

describe('one worker at a time', () => {
  it('twenty workers claim one change at once: one gets it, and one audit row says so', async () => {
    const id = await write((tx) => put(tx, 'ready'));
    const claims = await Promise.all(
      Array.from({ length: 20 }, () =>
        moveOne(db, actor, { ...given(id, 'ready', 'sending', { by: 'system' }), from: 'ready' }),
      ),
    );
    expect(claims.filter((row) => row !== null)).toHaveLength(1);
    expect(await read(id)).toMatchObject({ state: 'sending', attempt: 1 });
    expect((await logged(id)).audit).toHaveLength(1);
  });

  it('A3-10: a worker that wakes after a newer claim records nothing', async () => {
    expect(attackCase('A3-10').step).toBe('TADSS15a');
    const id = await write((tx) => put(tx, 'ready'));
    const move = (from: ChangeState, to: ChangeState, over: Over = {}) =>
      write((tx) => moveChange(tx, given(id, from, to, over)));
    expect((await move('ready', 'sending'))?.attempt).toBe(1);
    await move('sending', 'unknown');
    await move('unknown', 'ready');
    expect((await move('ready', 'sending'))?.attempt).toBe(2);

    const late = { attempt: 1, set: { external_id: '999' } };
    expect(await move('sending', 'applied', late)).toBeNull();
    expect(await db.read((tx) => stillMine(tx, id, 1))).toBe(false);
    expect(await db.read((tx) => stillMine(tx, id, 2))).toBe(true);
    const note = { id, attempt: 1, key: 'create', at: NOW };
    expect(await write((tx) => noteOpenStep(tx, note))).toBeNull();
    expect(await write((tx) => noteUnapplied(tx, { id, attempt: 1, now: NOW }))).toBeNull();
    expect(await read(id)).toMatchObject({
      state: 'sending',
      attempt: 2,
      external_id: null,
      open_step: null,
      unapplied: 0,
    });
    const own = await move('sending', 'applied', { attempt: 2, set: { external_id: '1000' } });
    expect(own).toMatchObject({ state: 'applied', external_id: '1000' });
  });

  it('a late failure of the older claim, half done or in doubt, answers null and does not throw', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending', {
        attempt: 2,
        partial: true,
        open_step: { key: 'a', at: NOW },
      });
      const late = given(id, 'sending', 'failed', { attempt: 1, set: { steps: [] } });
      expect(await moveChange(tx, late)).toBeNull();
    });
  });

  it('is not mine any more once the read-back has the change', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending');
      expect(await stillMine(tx, id, 1)).toBe(true);
      await moveChange(tx, given(id, 'sending', 'unknown'));
      expect(await stillMine(tx, id, 1)).toBe(false);
      expect(await noteOpenStep(tx, { id, attempt: 1, key: 'a', at: NOW })).toBeNull();
    });
  });

  it('cancelOpen waits for a claim that is not committed yet and leaves its change alone', async () => {
    const account = newId();
    const [claimed, other, woken] = await write(async (tx) => [
      await put(tx, 'ready', { account_id: account }),
      await put(tx, 'ready', { account_id: account }),
      await put(tx, 'waiting', { account_id: account }),
    ]);
    let cancelling: Promise<string[]> | undefined;
    await write(async (tx) => {
      await moveChange(tx, given(claimed as string, 'ready', 'sending'));
      // Moved too, but not sent: a stop must not miss it.
      await moveChange(tx, given(woken as string, 'waiting', 'ready'));
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      cancelling = write((second) =>
        cancelOpen(second, { accountId: account, exceptSafety: true, by: 'tenant' }),
      );
      await pollUntil(async () => {
        const [seen] = await tx.query<{ n: number }>(
          `select count(*)::int as n from pg_stat_activity where $1 = any(pg_blocking_pids(pid))`,
          [me?.pid],
        );
        return (seen?.n ?? 0) > 0;
      });
    });
    expect(await cancelling).toEqual([other, woken].sort());
    expect((await read(woken as string)).state).toBe('cancelled');
    expect((await read(claimed as string)).state).toBe('sending');
  });
});

describe('what may be under way at the platform', () => {
  const OPEN = { open_step: { key: 'create', at: BEFORE } };

  it('A3-11: a change in flight or half done cannot be made to disappear', async () => {
    expect(attackCase('A3-11').step).toBe('TADSS15a');
    const a1 = newId();
    await write(async (tx) => {
      const on = { account_id: a1 };
      const sending = await put(tx, 'sending', on);
      const unknown = await put(tx, 'unknown', on);
      const partial = await put(tx, 'ready', { ...on, partial: true });
      const plain = await put(tx, 'ready', on);
      const before = [];
      for (const id of [sending, unknown, partial]) before.push(await look(tx, id));

      const cancelled = await cancelOpen(tx, { accountId: a1, exceptSafety: true, by: 'tenant' });
      expect(cancelled).toEqual([plain]);
      expect(await look(tx, plain)).toMatchObject({ state: 'cancelled', cancel_reason: 'stopped' });
      await refusal(moveChange(tx, given(sending, 'sending', 'cancelled')));
      await refusal(moveChange(tx, given(unknown, 'unknown', 'cancelled')));
      await refusal(moveChange(tx, given(partial, 'ready', 'cancelled')));
      const after = [];
      for (const id of [sending, unknown, partial]) after.push(await look(tx, id));
      expect(after).toEqual(before);
    });
  });

  it.each<[ChangeState, ChangeState]>([
    ['ready', 'refused'],
    ['ready', 'cancelled'],
    ['waiting', 'cancelled'],
    ['sending', 'failed'],
    ['unknown', 'failed'],
  ])('half done, %s to %s only with partial: false', async (from, to) => {
    await write(async (tx) => {
      const id = await put(tx, from, { partial: true });
      const refused = await why(moveChange(tx, given(id, from, to)));
      expect(refused).toBe('it is half done and its finished steps are not counted');
      expect(await look(tx, id)).toMatchObject({ state: from, partial: true });
      const row = await moveChange(tx, given(id, from, to, { set: { partial: false } }));
      expect(row).toMatchObject({ state: to, partial: false });
    });
  });

  it('half done stays so through waiting, sending, doubt and again, and is no proposal', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending');
      const move = (from: ChangeState, to: ChangeState, attempt: number, set: ChangeSet = {}) =>
        moveChange(tx, given(id, from, to, { attempt, set }));
      expect((await move('sending', 'ready', 1, { partial: true }))?.partial).toBe(true);
      expect(await why(move('ready', 'proposed', 1))).toMatch('half done');
      expect((await move('ready', 'waiting', 1))?.partial).toBe(true);
      expect((await move('waiting', 'ready', 1))?.partial).toBe(true);
      expect((await move('ready', 'sending', 1))?.partial).toBe(true);
      expect((await move('sending', 'unknown', 2))?.partial).toBe(true);
      expect((await move('unknown', 'waiting', 2))?.partial).toBe(true);
    });
  });

  it.each<[ChangeState, ChangeState]>([
    ['sending', 'ready'],
    ['sending', 'waiting'],
    ['sending', 'failed'],
    ['unknown', 'ready'],
    ['unknown', 'waiting'],
    ['unknown', 'failed'],
  ])('a step in doubt, %s to %s only when the caller says it is settled', async (from, to) => {
    await write(async (tx) => {
      const id = await put(tx, from, OPEN);
      expect(await why(moveChange(tx, given(id, from, to)))).toBe('its last step is in doubt');
      expect(await look(tx, id)).toMatchObject({ state: from, ...OPEN });
      const row = await moveChange(tx, given(id, from, to, { set: { open_step: null } }));
      expect(row).toMatchObject({ state: to, open_step: null });
    });
  });

  it('the open step goes along into unknown, where the read-back needs it, and ends with applied', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending', OPEN);
      const unknown = await moveChange(tx, given(id, 'sending', 'unknown'));
      expect(unknown?.open_step).toEqual(OPEN.open_step);
      expect((await moveChange(tx, given(id, 'unknown', 'applied')))?.open_step).toBeNull();
      const direct = await put(tx, 'sending', OPEN);
      expect((await moveChange(tx, given(direct, 'sending', 'applied')))?.open_step).toBeNull();
    });
  });

  it('notes a step only when none is open', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending');
      const first = await noteOpenStep(tx, { id, attempt: 1, key: 'create', at: NOW });
      expect(first?.open_step).toEqual({ key: 'create', at: NOW });
      expect(await why(noteOpenStep(tx, { id, attempt: 1, key: 'budget', at: LATER }))).toBe(
        'its last step is in doubt',
      );
      expect((await look(tx, id)).open_step).toEqual({ key: 'create', at: NOW });
    });
  });

  it('after sending it waits for the account or the edit rate only', async () => {
    await write(async (tx) => {
      for (const from of IN_FLIGHT) {
        for (const wait_reason of WAIT_REASONS) {
          const id = await put(tx, from);
          const move = moveChange(tx, given(id, from, 'waiting', { set: { wait_reason } }));
          if (['account', 'edit_rate'].includes(wait_reason)) {
            expect((await move)?.wait_reason).toBe(wait_reason);
          } else await refusal(move);
        }
      }
      for (const wait_reason of WAIT_REASONS) {
        const id = await put(tx, 'ready');
        const row = await moveChange(tx, given(id, 'ready', 'waiting', { set: { wait_reason } }));
        expect(row?.wait_reason).toBe(wait_reason);
      }
    });
  });

  it('a finished step is never forgotten; it may be replaced and others may follow', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'sending', { steps: [step('campaign'), step('budget')] });
      const say = (steps: Json[]) =>
        moveChange(tx, given(id, 'sending', 'ready', { set: { steps } }));
      for (const steps of [[], [step('budget')], [step('Budget'), step('campaign')]]) {
        expect(await why(say(steps))).toBe('a finished step is missing from steps');
      }
      const next = [{ key: 'campaign', value: '7', at: NOW }, step('budget'), step('end_day')];
      expect((await say(next))?.steps).toEqual(next);
    });
  });

  it('an account cap the platform may hold is never cancelled; one that was not sent is', async () => {
    const account_id = newId();
    const cap = { ...CAP, account_id };
    await write(async (tx) => {
      const held = await put(tx, 'ready', { ...cap, steps: [step('look'), step('cap')] });
      const waits = await put(tx, 'waiting', { ...cap, steps: [step('cap')] });
      const only = await put(tx, 'ready', { ...cap, steps: [step('look')] });
      const other = await put(tx, 'ready', { account_id, steps: [step('cap')] });
      expect([held, waits, only, other].length).toBe(4);
      const under = async (id: string) => isCapUnderWay(await look(tx, id));
      expect([await under(held), await under(waits)]).toEqual([true, true]);
      expect([await under(only), await under(other)]).toEqual([false, false]);
      for (const [id, from] of [
        [held, 'ready'],
        [waits, 'waiting'],
      ] as const) {
        const cancel = given(id, from, 'cancelled', { set: { partial: false } });
        expect(await why(moveChange(tx, cancel))).toBe('the platform may already hold the new cap');
      }
      const gone = await cancelOpen(tx, { accountId: account_id, exceptSafety: true, by: 'staff' });
      expect(gone).toEqual([only, other].sort());

      // With the key in `open_step` it is in flight, which nothing cancels.
      for (const state of IN_FLIGHT) {
        const open = await put(tx, state, { ...cap, open_step: { key: 'cap', at: NOW } });
        expect(await under(open)).toBe(true);
        await refusal(moveChange(tx, given(open, state, 'cancelled')));
        await cancelOpen(tx, { accountId: account_id, exceptSafety: true, by: 'staff' });
        const settled = given(open, state, 'failed', { set: { open_step: null } });
        await moveChange(tx, settled);
        expect(await under(open)).toBe(false);
      }
      const applied = await put(tx, 'applied', { ...cap, steps: [step('cap')] });
      expect(await under(applied)).toBe(false);
    });
  });
});

describe('tries', () => {
  /** Claims the change and answers its attempt. */
  const claim = async (tx: TenantWriteTx, id: string): Promise<number> => {
    const row = await moveChange(tx, given(id, 'ready', 'sending'));
    if (row === null) throw new Error('not claimed');
    return row.attempt;
  };
  /** One request whose answer is lost and which a read-back does not find. */
  const lost = async (tx: TenantWriteTx, id: string) => {
    const attempt = await claim(tx, id);
    await noteOpenStep(tx, { id, attempt, key: 'create', at: NOW });
    await moveChange(tx, given(id, 'sending', 'unknown', { attempt }));
    return noteUnapplied(tx, { id, attempt, now: NOW, set: { read_back_at: NOW } });
  };

  it('a safety change is tried fifty times and never given up', async () => {
    await write(async (tx) => {
      // Not even with a count from somewhere that would end any other change.
      for (const unapplied of [0, 4]) {
        const id = await put(tx, 'ready', { ...SAFETY, unapplied });
        for (let n = 1; n <= 50; n++) {
          expect(await lost(tx, id)).toMatchObject({ state: 'ready', attempt: n, unapplied });
        }
      }
    });
  });

  it('twelve times again, and it still ends applied', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'ready');
      for (let n = 1; n <= 12; n++) {
        const attempt = await claim(tx, id);
        const row = await moveChange(tx, given(id, 'sending', 'ready', { attempt }));
        expect(row).toMatchObject({ attempt: n, unapplied: 0 });
      }
      const last = given(id, 'sending', 'applied', { attempt: await claim(tx, id) });
      expect(await moveChange(tx, last)).toMatchObject({ state: 'applied', attempt: 13 });
    });
  });

  it('the fifth read-back that finds it not done ends it; set back, it has five again', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'ready');
      for (const by of ['staff', 'plan'] as const) {
        for (let n = 1; n <= 4; n++) {
          expect(endsUnapplied(await look(tx, id))).toBe(false);
          expect(await lost(tx, id)).toMatchObject({ state: 'ready', unapplied: n, error: null });
        }
        expect(endsUnapplied(await look(tx, id))).toBe(true);
        const ended = await lost(tx, id);
        expect(ended).toMatchObject({ state: 'failed', unapplied: 5, error: { code: 'gave_up' } });
        expect(await setBack(tx, { id, by, now: NOW })).toMatchObject({
          state: 'ready',
          unapplied: 0,
        });
      }
      expect((await look(tx, id)).attempt).toBe(10);
    });
  });

  it('half done, the fifth ends it only after its steps were counted', async () => {
    await write(async (tx) => {
      const id = await put(tx, 'unknown', { unapplied: 3 });
      const some = { partial: true, steps: [step('group:1')], noted: { seen: 1 } };
      const fourth = await noteUnapplied(tx, { id, attempt: 1, now: NOW, set: some });
      expect(fourth).toMatchObject({ state: 'ready', unapplied: 4, ...some });
      const attempt = await claim(tx, id);
      await moveChange(tx, given(id, 'sending', 'unknown', { attempt }));
      for (const set of [undefined, { partial: true }]) {
        await refusal(noteUnapplied(tx, { id, attempt, now: NOW, set }));
      }
      expect(await look(tx, id)).toMatchObject({ state: 'unknown', unapplied: 4, partial: true });
      const end = await noteUnapplied(tx, { id, attempt, now: NOW, set: { partial: false } });
      expect(end).toMatchObject({ state: 'failed', unapplied: 5, partial: false });
    });
  });

  it('a change that is still being sent is not judged by a read-back, until it is in doubt', async () => {
    await write(async (tx) => {
      const open = { open_step: { key: 'create', at: NOW } };
      for (const unapplied of [0, 4]) {
        const id = await put(tx, 'sending', { ...open, unapplied });
        const note = { id, attempt: 1, now: NOW };
        expect(await why(noteUnapplied(tx, note))).toBe('only a change in doubt is read back');
        // Its worker still has it, with the step it may be sending.
        expect(await stillMine(tx, id, 1)).toBe(true);
        expect(await look(tx, id)).toMatchObject({ state: 'sending', unapplied, ...open });
        await moveChange(tx, given(id, 'sending', 'unknown'));
        expect((await noteUnapplied(tx, note))?.unapplied).toBe(unapplied + 1);
      }
    });
  });

  it('ten read-backs of one doubt count once', async () => {
    const id = await write((tx) => put(tx, 'unknown'));
    const answers = await Promise.all(
      Array.from({ length: 10 }, () =>
        write((tx) => noteUnapplied(tx, { id, attempt: 1, now: NOW })),
      ),
    );
    expect(answers.filter((row) => row !== null)).toHaveLength(1);
    expect(await read(id)).toMatchObject({ state: 'ready', unapplied: 1 });
  });

  it('only a plan, staff and the runner set a change back, and safety a safety change', async () => {
    await write(async (tx) => {
      for (const state of ['failed', 'refused', 'cancelled'] as const) {
        for (const safety of [false, true]) {
          for (const by of DECIDERS) {
            const over = { ...APPROVED, steps: [step('campaign')], unapplied: 5 };
            const id = await put(tx, state, safety ? { ...over, ...SAFETY } : over);
            const back = setBack(tx, { id, by: by as 'staff', now: NOW });
            if (['plan', 'staff', 'runner'].includes(by) || (by === 'safety' && safety)) {
              expect(await back, `${by} ${state}`).toMatchObject({
                state: 'ready',
                approved_by: null,
                unapplied: 0,
                steps: [step('campaign')],
              });
            } else {
              await refusal(back);
              await refusal(moveChange(tx, given(id, state, 'ready', { by })));
              expect((await look(tx, id)).state).toBe(state);
            }
          }
        }
      }
      expect(await setBack(tx, { id: await put(tx, 'ready'), by: 'staff', now: NOW })).toBeNull();
    });
  });
});

describe('many at once', () => {
  it('cancelOpen takes what has not left, of the account or the plan, and no safety change', async () => {
    const a = { account_id: newId(), plan_id: newId() };
    const b = { account_id: a.account_id, plan_id: newId() };
    await write(async (tx) => {
      const made: Record<string, string> = {};
      for (const state of CHANGE_STATES) made[state] = await put(tx, state, a);
      const safe = [];
      for (const s of ['waiting', 'ready'] as const)
        safe.push(await put(tx, s, { ...a, ...SAFETY }));
      const second = await put(tx, 'ready', b);
      const elsewhere = await put(tx, 'ready');
      const plan = { planId: a.plan_id, exceptSafety: true, by: 'plan' } as const;
      const open = ['proposed', 'waiting', 'ready'].map((state) => made[state] as string).sort();
      expect(await cancelOpen(tx, { ...plan, reason: 'plan_moved_on' })).toEqual(open);
      for (const id of open) {
        expect(await look(tx, id)).toMatchObject({
          state: 'cancelled',
          cancel_reason: 'plan_moved_on',
          wait_reason: null,
          next_at: null,
        });
      }
      expect(await cancelOpen(tx, plan)).toEqual([]);
      const account = { accountId: a.account_id, exceptSafety: true, by: 'staff' } as const;
      expect(await cancelOpen(tx, account)).toEqual([second]);
      expect((await look(tx, elsewhere)).state).toBe('ready');
      for (const id of safe) expect((await look(tx, id)).state).not.toBe('cancelled');
      await refusal(cancelOpen(tx, { ...account, reason: 'other' as never }));
    });
  });

  it('wakeWaiting makes the changes with these reasons due now', async () => {
    const account_id = newId();
    await write(async (tx) => {
      const wait = (wait_reason: WaitReason, over = {}) =>
        put(tx, 'waiting', { account_id, wait_reason, next_at: LATER, ...over });
      const stale = [await wait('stale'), await wait('stale')].sort();
      const funds = await wait('funds');
      const other = await wait('stale', { account_id: newId() });
      const wake = (reasons: WaitReason[], accountId?: string) =>
        wakeWaiting(tx, { reasons, now: NOW, ...(accountId ? { accountId } : {}) });
      expect(await wake([])).toEqual([]);
      expect(await wake(['stale'], account_id)).toEqual(stale);
      for (const id of stale) {
        expect(await look(tx, id)).toMatchObject({ state: 'waiting', next_at: new Date(NOW) });
      }
      expect((await look(tx, funds)).next_at).toEqual(new Date(LATER));
      expect((await look(tx, other)).next_at).toEqual(new Date(LATER));
      expect(await wake(['stale', 'funds'])).toEqual(expect.arrayContaining([funds, other]));
    });
  });
});

/** The audit rows and events of one change, whichever table the logs are in. */
async function logged(id: string) {
  // The app role of a tenant reads no audit row; staff's does.
  return inTenant('admin', target, t1, async (tx) => {
    const both = (columns: string, table: string) =>
      `(select ${columns} from tenant.${table} union all select ${columns} from tenant.${table}_v2)`;
    const audit = await tx.query<{ action: string; detail: Record<string, Json>; all: string }>(
      `select action, detail, to_jsonb(a)::text as all
         from ${both('id, at, action, actor_user_id, object_kind, object_id, detail, request_id', 'audit_log')} a
        where object_kind = 'ads_change' and object_id = $1 order by at, id`,
      [id],
    );
    const events = await tx.query<{ topic: string; payload: Json; all: string }>(
      `select topic, payload, to_jsonb(o)::text as all
         from ${both('id, topic, payload', 'outbox')} o
        where payload->>'changeId' = $1 order by id`,
      [id],
    );
    return { audit, events };
  });
}

describe('the audit row and the event', () => {
  it('A9-3: the two states, the account, a reason code and who decided, and no text of the platform', async () => {
    expect(attackCase('A9-3').step).toBe('TADSS15a');
    const account_id = newId();
    const id = await write((tx) =>
      put(tx, 'proposed', {
        account_id,
        reason: { code: 'budget_low', figures: { text: 'LEAK-7f3a' } },
      }),
    );
    const words = { error_message: 'LEAK-7f3b' };
    const moves: [ChangeState, ChangeState, number, Decider, ChangeSet, string][] = [
      ['proposed', 'ready', 1, 'staff', {}, 'budget_low'],
      ['ready', 'sending', 1, 'system', {}, 'budget_low'],
      ['sending', 'unknown', 1, 'system', { ...words, error: { code: 'LEAK-7f3b' } }, 'budget_low'],
      ['unknown', 'ready', 1, 'system', words, 'budget_low'],
      ['ready', 'sending', 1, 'system', {}, 'budget_low'],
      [
        'sending',
        'failed',
        2,
        'system',
        { ...words, error: { code: 'policy', text: 'LEAK-7f3b' } },
        'policy',
      ],
    ];
    for (const [from, to, attempt, by, set] of moves) {
      const over = IN_FLIGHT.includes(from) ? { attempt, by, set } : { by, set };
      const row = await moveOne(db, actor, { ...given(id, from, to, over), from });
      expect(row?.state).toBe(to);
    }
    expect((await read(id)).error_message).toBe('LEAK-7f3b');

    const { audit, events } = await logged(id);
    expect(audit.map(({ action, detail }) => ({ action, detail }))).toEqual(
      moves.map(([from, to, , by, , reason]) => ({
        action: `advertising.change.${to}`,
        detail: { from, to, accountId: account_id, reason, by },
      })),
    );
    expect(events.map(({ topic, payload }) => ({ topic, payload }))).toEqual(
      moves.map(([, to]) => ({
        topic: 'advertising.change.changed',
        payload: { changeId: id, to },
      })),
    );
    for (const { all } of [...audit, ...events]) expect(all).not.toContain('LEAK');
    for (const { all } of audit) expect(all).toContain(P1);
  });

  it('a move that is refused or comes too late writes neither', async () => {
    const id = await write((tx) => put(tx, 'ready'));
    expect(
      await moveOne(db, actor, { ...given(id, 'waiting', 'ready'), from: 'waiting' }),
    ).toBeNull();
    await refusal(moveOne(db, actor, { ...given(id, 'ready', 'applied'), from: 'ready' }));
    expect(await logged(id)).toEqual({ audit: [], events: [] });
  });

  it('names the change in lower case, as it is stored', async () => {
    const id = await write((tx) => put(tx, 'ready'));
    const move = given(id.toUpperCase(), 'ready', 'cancelled');
    await moveOne(db, actor, { ...move, from: 'ready' });
    const { audit, events } = await logged(id);
    expect([audit.length, events.length]).toEqual([1, 1]);
    expect(audit[0]?.detail.reason).toBe('rejected');
  });
});

describe('a random walk', () => {
  /** mulberry32: the same numbers in every run. */
  function random(seed: number) {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Columns for a move of `row` to `to`: most often right, sometimes one too few or too many. */
  function columns(next: () => number, row: ChangeRow, to: ChangeState): ChangeSet {
    const chance = (p: number) => next() < p;
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
    const takes = TAKES[to].split(' ');
    const set: Record<string, unknown> = {};
    for (const column of takes) {
      if (/^(need|approved|partial|steps|holds)/.test(column)) continue;
      if (column === 'open_step' ? chance(0.8) : chance(0.4)) set[column] = VALUES[column];
    }
    if (chance(0.95)) Object.assign(set, LEAST[to]);
    if (to === 'waiting' && chance(0.3)) set.wait_reason = pick(WAIT_REASONS);
    if (to === 'cancelled') set.cancel_reason = pick(CANCEL_REASONS);
    if (['waiting', 'failed'].includes(to) && chance(0.3)) {
      Object.assign(set, NEED, { holds_account: to === 'waiting' && chance(0.5) });
    }
    if (to === 'ready' && chance(0.9)) Object.assign(set, APPROVED);
    if (takes.includes('partial') && chance(0.5)) set.partial = !ENDS.includes(to);
    if (takes.includes('steps') && chance(0.3)) {
      const kept = row.steps.slice(chance(0.1) ? 1 : 0, 6);
      set.steps = [...kept, step(pick(['cap', 'budget', 'end']))];
    }
    if (chance(0.05)) {
      const column = pick(Object.keys(VALUES));
      set[column] = VALUES[column];
    }
    return set as ChangeSet;
  }

  const FIXED = ['change_key', 'account_id', 'action', 'basis', 'raising', 'reason'] as const;
  /** What must hold between a row before and after one move, whoever moved it: what does not. */
  function broken(was: ChangeRow, row: ChangeRow, set: ChangeSet): string[] {
    const sent = IN_FLIGHT.includes(row.state) || row.state === 'applied';
    const holds: Record<string, boolean> = {
      'an allowed pair': allowed(was.state, row.state),
      'the attempt': row.attempt === was.attempt + (row.state === 'sending' ? 1 : 0),
      'the first time':
        was.first_sent_at === null || +was.first_sent_at === +(row.first_sent_at ?? 0),
      'half done': !was.partial || row.partial || row.state === 'applied' || set.partial === false,
      'a cap under way': row.state !== 'cancelled' || !isCapUnderWay(was),
      'a step in doubt':
        was.open_step === null ||
        ['unknown', 'applied'].includes(row.state) ||
        set.open_step === null,
      'the open step':
        JSON.stringify(row.open_step) ===
        JSON.stringify(row.state === 'unknown' ? was.open_step : null),
      'the time it was sent': !sent || row.sent_at !== null,
      'a proposal that was not sent': row.state !== 'proposed' || row.sent_at === null,
      'the next time': row.state !== 'waiting' || row.next_at !== null,
      'the error': row.state !== 'failed' || row.error !== null,
      'what never changes': FIXED.every(
        (column) => JSON.stringify(was[column]) === JSON.stringify(row[column]),
      ),
    };
    return Object.keys(holds).filter((name) => holds[name] === false);
  }

  /**
   * Walks 20 rows of its own through `moves` moves that were written, a hundred in a transaction.
   * Every error but a `JournalError` ends the test: a broken constraint above all.
   */
  async function walk(seed: number, moves: number) {
    const next = random(seed);
    const chance = (p: number) => next() < p;
    const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
    const fresh = async (tx: TenantWriteTx) => {
      const state = pick(['proposed', 'waiting', 'ready'] as const);
      return look(tx, await put(tx, state, pick([{}, SAFETY, CAP])));
    };
    const walked: string[] = [];
    const rows: ChangeRow[] = [];
    let refused = 0;

    const one = async (tx: TenantWriteTx, at: number): Promise<void> => {
      const was = rows[at] as ChangeRow;
      const { id, attempt } = was;
      if (was.state === 'applied') {
        rows[at] = await fresh(tx);
        return;
      }
      if (was.state === 'sending' && was.open_step === null && chance(0.4)) {
        const key = pick(['cap', 'budget']);
        rows[at] = (await noteOpenStep(tx, { id, attempt, key, at: NOW })) as ChangeRow;
        return;
      }
      let set: ChangeSet;
      let move: Promise<ChangeRow | null>;
      if (was.state === 'unknown' && chance(0.4)) {
        set = { open_step: null, partial: !was.partial };
        const partial = was.partial ? { set: { partial: false } } : {};
        move = noteUnapplied(tx, { id, attempt, now: NOW, ...partial });
      } else {
        const to = pick(chance(0.9) ? TRANSITIONS[was.state] : CHANGE_STATES);
        set = columns(next, was, to);
        const by = ENDS.includes(was.state) && chance(0.7) ? 'staff' : pick(DECIDERS);
        const claim = attempt > 0 ? { attempt } : {};
        const now = pick([BEFORE, NOW, LATER]);
        move = moveChange(tx, { id, from: was.state, to, ...claim, set, by, now });
      }
      try {
        const row = await move;
        // It walks alone, so nobody can have been first.
        if (row === null) throw new Error(`${was.state}: null for a row that is still ours`);
        const wrong = broken(was, row, set);
        if (wrong.length > 0) throw new Error(`${was.state} to ${row.state}: ${wrong.join(', ')}`);
        rows[at] = row;
        walked.push(`${was.state} ${row.state}`);
      } catch (error) {
        if (!(error instanceof JournalError)) throw error;
        refused += 1;
      }
    };
    for (let until = 100; until <= moves; until += 100) {
      await write(async (tx) => {
        while (rows.length < 20) rows.push(await fresh(tx));
        while (walked.length < until) await one(tx, Math.floor(next() * rows.length));
      });
    }
    return { walked, refused, rows };
  }

  it('of 2,000 moves never breaks a constraint of the table nor a rule of the journal', async () => {
    // Four walkers with rows of their own, beside each other.
    const walks = await Promise.all([41, 42, 43, 44].map((seed) => walk(seed, 500)));
    const walked = walks.flatMap((one) => one.walked);
    expect(walked).toHaveLength(2000);
    // It went everywhere: every transition of a written row, and many moves were refused.
    const all = CHANGE_STATES.flatMap((from) =>
      CHANGE_STATES.filter((to) => allowed(from, to)).map((to) => `${from} ${to}`),
    );
    expect([...new Set(walked)].sort()).toEqual(all.sort());
    for (const { refused } of walks) expect(refused).toBeGreaterThan(100);
    // The rows in memory are the rows in the table.
    const rows = walks.flatMap((one) => one.rows);
    const stored = await db.read(async (tx) => {
      const out: ChangeRow[] = [];
      for (const { id } of rows) out.push(await look(tx, id));
      return out;
    });
    expect(stored).toEqual(rows);
  });
});
