// Selftest of autobuild/coord.mjs, the shared board of the build chains
// (autobuild/COORDINATION.md). The rules are tested on a made-up view of git; the last cases run
// the real script against a throwaway repository with two clones, as two chains would.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ACCOUNTS,
  AWAY_H,
  accountOf,
  board,
  cli,
  emptyState,
  gone,
  LANE_HOLD_H,
  measure,
  next,
  ops,
  parse,
  progress,
  progressText,
  prune,
  Refused,
  readme,
  resets,
  rows,
  SOON_H,
  seed,
  store,
} from '../../autobuild/coord.mjs';

const COORD = join(import.meta.dirname, '..', '..', 'autobuild', 'coord.mjs');
const T0 = Date.parse('2026-12-22T00:00:00.000Z');
const at = (h: number) => new Date(T0 + h * 3_600_000).toISOString();

type Track = {
  id: string;
  part: number;
  name: string;
  needs: string[];
  branch: string;
  owner?: string;
  owner_answer?: string;
  steps_estimate?: number;
};
const track = (id: string, part: number, needs: string[] = [], owner?: string): Track => ({
  id,
  part,
  name: `track ${id}`,
  needs,
  branch: `claude/final-build-${id.toLowerCase()}`,
  ...(owner ? { owner } : {}),
});
// A1 and A2 are chain a's, B1 and B2 chain b's (B2 needs A2), C1 is accounting (chain c's);
// M1 is in main already.
const catalog = [
  track('M1', 1),
  track('A1', 2),
  track('A2', 2),
  track('B1', 5, [], 'chain-b'),
  track('B2', 5, ['A2', 'M1'], 'chain-b'),
  track('C1', 14, ['B1']),
];
type View = {
  now: string;
  catalog: Track[];
  parts?: { names: Record<string, string>; usage: Record<string, number | string> } | null;
  merged: Set<string>;
  branches: Record<string, string>;
  progress?: Record<string, { done: number; total: number }>;
  landed: Set<string>;
  screens?: unknown;
};
const view = (h = 0, extra: Partial<View> = {}): View => ({
  now: at(h),
  catalog,
  merged: new Set(['M1']),
  branches: {},
  landed: new Set(),
  ...extra,
});
/** The first state, without accounts: no weekly reset plays a part unless a test sets one. */
const fresh = () => {
  const state = seed(view());
  state.accounts = {};
  return state;
};
/** Every chain has joined at hour 0. */
const joined = () => {
  const state = fresh();
  for (const chain of ['a', 'b', 'c']) ops.beat(state, { chain }, view());
  return state;
};
const status = (state: ReturnType<typeof fresh>, v: View, id: string) =>
  rows(state, v).find((r: { id: string }) => r.id === id);

describe('homes and the first state', () => {
  it('gives chain b the tracks the catalog names for it, chain c accounting, chain a the rest', () => {
    const state = fresh();
    expect(rows(state, view()).map((r: { id: string; home: string }) => [r.id, r.home])).toEqual([
      ['M1', 'a'],
      ['A1', 'a'],
      ['A2', 'a'],
      ['B1', 'b'],
      ['B2', 'b'],
      ['C1', 'c'],
    ]);
  });

  it('reads merged, free and waiting from git alone', () => {
    const state = fresh();
    expect(status(state, view(), 'M1').status).toBe('merged');
    expect(status(state, view(), 'A1').status).toBe('free');
    expect(status(state, view(), 'B2')).toMatchObject({ status: 'waiting', open: ['A2'] });
  });
});

describe('claim', () => {
  it('gives a free track of its own home to a chain, once', () => {
    const state = joined();
    expect(ops.claim(state, { chain: 'a', track: 'A1', session: 's1' }, view())).toBe(
      "A1 is chain a's",
    );
    expect(state.claims.A1).toEqual({ chain: 'a', at: at(0), session: 's1' });
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, view(1))).toThrow(
      /claimed by chain a, heard from 1\.0 h ago/,
    );
    // The same chain again keeps the first time and the session.
    ops.claim(state, { chain: 'a', track: 'A1' }, view(2));
    expect(state.claims.A1).toEqual({ chain: 'a', at: at(0), session: 's1' });
  });

  it('refuses a track that is unknown, in main, or waits for another', () => {
    const state = joined();
    expect(() => ops.claim(state, { chain: 'a', track: 'X9' }, view())).toThrow(Refused);
    expect(() => ops.claim(state, { chain: 'a', track: 'M1' }, view())).toThrow(/already in main/);
    expect(() => ops.claim(state, { chain: 'b', track: 'B2' }, view())).toThrow(
      /needs A2 in main or in the lane first/,
    );
    expect(ops.claim(state, { chain: 'b', track: 'B2', early: true }, view())).toBe(
      "B2 is chain b's",
    );
  });

  it('keeps a chain out of another home while it has free tracks of its own', () => {
    const state = joined();
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, view())).toThrow(
      /belongs to chain a; start your own free tracks first: B1/,
    );
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    // Nothing of its own is left to start (B2 waits): it may help chain a.
    expect(ops.claim(state, { chain: 'b', track: 'A1' }, view())).toBe("A1 is chain b's");
  });

  it('needs an owner order for a track of a chain that never joined the board', () => {
    const state = fresh();
    ops.beat(state, { chain: 'b' }, view());
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, view())).toThrow(
      /chain a, which has not joined the board: an owner order is needed/,
    );
    expect(() => ops.claim(state, { chain: 'b', track: 'A1', order: 1 }, view())).toThrow(
      /there is no order 1/,
    );
    ops.order(state, { chain: 'b', text: 'chain b finishes A1' }, view());
    ops.claim(state, { chain: 'b', track: 'A1', order: 1 }, view());
    expect(state.claims.A1).toMatchObject({ chain: 'b', order: 1 });
  });

  it('lets a track be taken over only from a chain that is away, and only on a copy of its branch', () => {
    const state = joined();
    const old = 'claude/final-build-a1';
    ops.claim(state, { chain: 'a', track: 'A1' }, view());
    // Chain b keeps working; chain a is not heard from again.
    ops.beat(state, { chain: 'b' }, view(AWAY_H - 1));
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, view(AWAY_H - 1))).toThrow(
      /claimed by chain a, heard from 5\.0 h ago/,
    );
    const late = AWAY_H + 1;
    const busy = view(late, { branches: { [old]: at(late - 2) } });
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, busy)).toThrow(
      /its branch had a commit 2\.0 h ago/,
    );
    const quiet = view(late, { branches: { [old]: at(0) } });
    expect(status(state, quiet, 'A1').status).toBe('stranded');
    expect(() => ops.claim(state, { chain: 'b', track: 'A1' }, quiet)).toThrow(
      /has work of chain a on claude\/final-build-a1: continue it on a copy, --branch claude\/final-build-a1-b/,
    );
    expect(() => ops.claim(state, { chain: 'b', track: 'A1', branch: old }, quiet)).toThrow(
      /on a copy/,
    );
    expect(ops.claim(state, { chain: 'b', track: 'A1', branch: `${old}-b` }, quiet)).toBe(
      'A1 taken over from chain a by chain b',
    );
    expect(state.claims.A1).toEqual({ chain: 'b', from: 'a', at: at(late), branch: `${old}-b` });
    // Chain a wakes up: the track is no longer its own.
    expect(() => ops.claim(state, { chain: 'a', track: 'A1' }, view(late + 1))).toThrow(
      /claimed by chain b/,
    );
  });

  it('takes what a chain marked away left at once; only the chain or an order marks it', () => {
    const state = fresh();
    ops.beat(state, { chain: 'b' }, view());
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    const until = at(40);
    expect(() => ops.away(state, { chain: 'b', targets: ['a'], until }, view())).toThrow(
      /only the chain itself or an owner order/,
    );
    expect(() => ops.away(state, { chain: 'b', targets: ['b'], until: at(-1) }, view())).toThrow(
      /--until/,
    );
    ops.order(
      state,
      { chain: 'b', text: 'account a is at its weekly limit until Tuesday' },
      view(),
    );
    ops.away(state, { chain: 'b', targets: ['a'], until, order: 1 }, view());
    expect(board(state, view())).toContain(`a  away until ${until.slice(0, 16)}Z (order 1)`);
    // Chain a never joined the board, and its branch of A2 has work from an hour ago.
    const v = view(1, { branches: { 'claude/final-build-a2': at(0) } });
    expect(ops.claim(state, { chain: 'b', track: 'A1' }, v)).toBe("A1 is chain b's");
    expect(() => ops.claim(state, { chain: 'b', track: 'A2' }, v)).toThrow(/on a copy/);
    ops.claim(state, { chain: 'b', track: 'A2', branch: 'claude/final-build-a2-b' }, v);
    // Its own next command ends the mark.
    ops.beat(state, { chain: 'a' }, view(2));
    expect(state.chains.a.away).toBeUndefined();
    expect(board(state, view(2))).toContain('a  heard from 0.0 h ago');
  });

  it('counts a need that waits in the lane as met, and names the branch to start from', () => {
    const state = joined();
    ops.claim(state, { chain: 'a', track: 'A2' }, view());
    expect(status(state, view(), 'B2')).toMatchObject({ status: 'waiting', open: ['A2'] });
    ops.join(state, { chain: 'a', pr: 7, track: 'A2', deploy: 'nothing' }, view());
    expect(status(state, view(), 'B2')).toMatchObject({
      status: 'free',
      open: [],
      from: ['claude/final-build-a2'],
    });
    expect(ops.claim(state, { chain: 'b', track: 'B2' }, view())).toBe(
      "B2 is chain b's; a need waits in the lane: start from claude/final-build-a2",
    );
  });

  it('release frees only what the chain holds', () => {
    const state = joined();
    ops.claim(state, { chain: 'a', track: 'A1' }, view());
    expect(() => ops.release(state, { chain: 'b', track: 'A1' }, view())).toThrow(/chain a's/);
    ops.release(state, { chain: 'a', track: 'A1' }, view());
    expect(state.claims.A1).toBeUndefined();
  });
});

describe('holds', () => {
  it('are set and lifted only by an order, and stop a claim', () => {
    const state = joined();
    expect(() => ops.hold(state, { chain: 'c', targets: ['part:14'] }, view())).toThrow(
      /only by an owner order/,
    );
    ops.order(state, { chain: 'a', text: 'pause the accounting for now' }, view());
    ops.hold(state, { chain: 'a', targets: ['part:14', 'A2'], order: 1 }, view());
    expect(status(state, view(), 'C1').status).toBe('held');
    expect(() => ops.claim(state, { chain: 'c', track: 'C1', early: true }, view())).toThrow(
      /held by order 1/,
    );
    expect(() => ops.claim(state, { chain: 'a', track: 'A2' }, view())).toThrow(/held by order 1/);
    ops.order(state, { chain: 'c', text: 'resume the accounting' }, view(1));
    ops.hold(state, { chain: 'c', targets: ['part:14'], order: 2, lift: true }, view(1));
    expect(ops.claim(state, { chain: 'c', track: 'C1', early: true }, view(1))).toBe(
      "C1 is chain c's",
    );
  });

  it('keep work a chain left behind out of next, as claim refuses it', () => {
    const state = joined();
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    ops.claim(state, { chain: 'a', track: 'A1' }, view());
    ops.order(state, { chain: 'a', text: 'wait with B1' }, view());
    ops.hold(state, { chain: 'a', targets: ['B1'], order: 1 }, view());
    ops.away(state, { chain: 'b', targets: ['b'], until: at(40) }, view());
    const v = view(1, { branches: { 'claude/final-build-b1': at(0) } });
    ops.beat(state, { chain: 'c' }, v);
    const take = { chain: 'c', track: 'B1', branch: 'claude/final-build-b1-c' };
    expect(() => ops.claim(state, take, v)).toThrow(/held by order 1/);
    expect(next(state, v, 'c').map((x: { id: string }) => x.id)).not.toContain('B1');
    expect(board(state, v)).toMatch(/B1 +stranded .*held by order 1/);
    ops.order(state, { chain: 'a', text: 'go on with B1' }, v);
    ops.hold(state, { chain: 'a', targets: ['B1'], order: 2, lift: true }, v);
    expect(next(state, v, 'c').map((x: { id: string }) => x.id)).toContain('B1');
    expect(ops.claim(state, take, v)).toBe('B1 taken over from chain b by chain c');
  });

  it('next never offers what claim refuses, for every chain and state of the tracks', () => {
    const state = joined();
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    ops.claim(state, { chain: 'a', track: 'A1' }, view());
    ops.order(state, { chain: 'a', text: 'hold accounting' }, view());
    ops.hold(state, { chain: 'a', targets: ['part:5'], order: 1 }, view());
    const asked = { ...track('Q1', 2), owner_answer: 'which bank' };
    const cat = [...catalog, asked];
    for (const h of [0, 5, 30, 100]) {
      const v = view(h, { catalog: cat, branches: { 'claude/final-build-a1': at(0) } });
      for (const chain of ['a', 'b', 'c']) {
        for (const x of next(state, v, chain)) {
          const args = { chain, track: x.id, ...(x.base ? { branch: x.branch } : {}) };
          expect(() => ops.claim(structuredClone(state), args, v)).not.toThrow();
        }
      }
    }
  });
});

describe('the lane into main', () => {
  const ready = () => {
    const state = joined();
    ops.claim(state, { chain: 'a', track: 'A1' }, view());
    ops.claim(state, { chain: 'a', track: 'A2' }, view());
    ops.claim(state, { chain: 'b', track: 'B1' }, view());
    return state;
  };

  it('takes a pull request only from the chain that holds the track, with its deploy line', () => {
    const state = ready();
    expect(() =>
      ops.join(state, { chain: 'b', pr: 7, track: 'A1', deploy: 'nothing' }, view()),
    ).toThrow(/not claimed by chain b/);
    expect(() => ops.join(state, { chain: 'a', pr: 7, track: 'A1' }, view())).toThrow(/--deploy/);
    expect(ops.join(state, { chain: 'a', pr: 7, track: 'A1', deploy: 'nothing' }, view())).toMatch(
      /at the head of the lane: merge main/,
    );
    expect(
      ops.join(state, { chain: 'b', pr: 8, track: 'B1', deploy: 'migration 0501' }, view()),
    ).toMatch(/number 2 in the lane: do not merge main yet/);
    expect(() =>
      ops.join(state, { chain: 'b', pr: 8, track: 'B1', deploy: 'nothing' }, view()),
    ).toThrow(/already in the lane/);
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([7, 8]);
    expect(status(state, view(), 'A1').status).toBe('lane');
  });

  it('puts a repair of main behind the head, before the others', () => {
    const state = ready();
    ops.join(state, { chain: 'a', pr: 7, track: 'A1', deploy: 'nothing' }, view());
    ops.join(state, { chain: 'b', pr: 8, track: 'B1', deploy: 'nothing' }, view());
    ops.join(
      state,
      {
        chain: 'c',
        pr: 9,
        what: 'repair of a red main',
        branch: 'claude/repair',
        deploy: 'nothing',
        repair: true,
      },
      view(),
    );
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([7, 9, 8]);
  });

  it('moves on when git shows the head in main, and forgets the claim', () => {
    const state = ready();
    ops.join(state, { chain: 'a', pr: 7, track: 'A1', deploy: 'nothing' }, view());
    ops.join(state, { chain: 'b', pr: 8, track: 'B1', deploy: 'nothing' }, view());
    const later = view(1, { merged: new Set(['M1', 'A1']) });
    prune(state, later);
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([8]);
    expect(state.laneHeadSince).toBe(at(1));
    expect(state.claims.A1).toBeUndefined();
    // A pull request that is not a track has landed when its branch is in main.
    ops.join(
      state,
      { chain: 'c', pr: 9, what: 'design of part 41', branch: 'claude/part-41', deploy: 'nothing' },
      later,
    );
    prune(state, view(2, { merged: later.merged, landed: new Set(['claude/part-41']) }));
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([8]);
  });

  it('lets any chain move a head that has not landed in time to the back', () => {
    const state = ready();
    ops.join(state, { chain: 'a', pr: 7, track: 'A1', deploy: 'nothing' }, view());
    ops.join(state, { chain: 'b', pr: 8, track: 'B1', deploy: 'nothing' }, view());
    expect(() => ops.skip(state, { chain: 'b', pr: 8 }, view(5))).toThrow(/not at the head/);
    expect(() => ops.skip(state, { chain: 'b', pr: 7 }, view(1))).toThrow(/at the head for 1\.0 h/);
    ops.skip(state, { chain: 'b', pr: 7 }, view(LANE_HOLD_H));
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([8, 7]);
    expect(() => ops.leave(state, { chain: 'a', pr: 8 }, view(4))).toThrow(/chain b's/);
    ops.leave(state, { chain: 'b', pr: 8 }, view(4));
    expect(state.lane.map((e: { pr: number }) => e.pr)).toEqual([7]);
    expect(state.laneHeadSince).toBe(at(4));
  });
});

describe('orders, features and part numbers', () => {
  it('numbers the orders and shows which chain has read them', () => {
    const state = joined();
    expect(ops.order(state, { chain: 'b', text: ' pause everything ' }, view())).toBe(
      'order 1 recorded for every chain',
    );
    ops.order(state, { chain: 'b', text: 'only you', scope: 'c' }, view());
    expect(state.orders.map((o: { n: number; text: string }) => [o.n, o.text])).toEqual([
      [1, 'pause everything'],
      [2, 'only you'],
    ]);
    expect(state.chains.b.read).toBe(2);
    expect(state.chains.a.read).toBeUndefined();
    ops.ack(state, { chain: 'a' }, view(1));
    expect(state.chains.a.read).toBe(2);
    expect(board(state, view(1))).toContain('a  heard from 0.0 h ago; orders read 2 of 2');
    expect(board(state, view(1))).toContain('c  heard from 1.0 h ago; orders read 0 of 2');
  });

  it('gives each new feature the next part number, never the same twice', () => {
    const state = seed(view(), { 39: { name: 'known', by: 'a', at: at(0) } });
    ops.order(state, { chain: 'c', text: 'a loyalty module', feature: true }, view());
    expect(board(state, view())).toContain('order 1: no part yet: a loyalty module');
    expect(ops.part(state, { chain: 'c', name: 'Loyalty', order: 1 }, view())).toMatch(
      /^part 40 is "Loyalty" \(migrations 4000 to 4099/,
    );
    expect(ops.part(state, { chain: 'b', name: 'Fleet' }, view())).toMatch(/^part 41 /);
    expect(state.homes.parts).toMatchObject({ 40: 'c', 41: 'b' });
    const text = board(state, view());
    expect(text).not.toContain('no part yet');
    expect(text).toContain('part 40 (Loyalty), chain c: no track in the catalog yet');
  });

  it('moves a home only with its chain or an order', () => {
    const state = joined();
    expect(() => ops.home(state, { chain: 'b', targets: ['A1'], to: 'b' }, view())).toThrow(
      /belongs to chain a/,
    );
    expect(() => ops.home(state, { chain: 'a', targets: ['part:14'], to: 'b' }, view())).toThrow(
      /part:14 belongs to chain c/,
    );
    ops.home(state, { chain: 'a', targets: ['A1'], to: 'b' }, view());
    ops.home(state, { chain: 'c', targets: ['part:14'], to: 'b' }, view());
    expect(status(state, view(), 'A1').home).toBe('b');
    expect(status(state, view(), 'C1').home).toBe('b');
    ops.order(state, { chain: 'a', text: 'accounting goes back to chain c' }, view());
    ops.home(state, { chain: 'a', targets: ['part:14'], to: 'c', order: 1 }, view());
    expect(status(state, view(), 'C1').home).toBe('c');
  });

  it('passes a track a chain was building with its branch; one moved by an order goes on a copy', () => {
    const state = joined();
    const v = view(0, {
      branches: { 'claude/final-build-a1': at(0), 'claude/final-build-a2': at(0) },
    });
    ops.claim(state, { chain: 'a', track: 'A1' }, v);
    ops.claim(state, { chain: 'a', track: 'A2' }, v);
    // Chain a stops its session of A1 and hands it on: chain b continues on the same branch.
    ops.home(state, { chain: 'a', targets: ['A1'], to: 'b' }, v);
    expect(state.claims.A1).toBeUndefined();
    expect(state.handed.A1).toEqual({ from: 'a', branch: 'claude/final-build-a1', at: at(0) });
    expect(board(state, v)).toContain('A1     free     passed on by chain a');
    ops.claim(state, { chain: 'b', track: 'A1' }, v);
    expect(state.claims.A1).toEqual({ chain: 'b', at: at(0), branch: 'claude/final-build-a1' });
    expect(state.handed.A1).toBeUndefined();
    // An order moves A2 while chain a may still be building it: its claim stays until chain b
    // takes the track, on a copy.
    ops.order(state, { chain: 'b', text: 'A2 goes to chain b' }, v);
    ops.home(state, { chain: 'b', targets: ['A2'], to: 'b', order: 1 }, v);
    expect(state.claims.A2.chain).toBe('a');
    expect(() => ops.claim(state, { chain: 'b', track: 'A2', order: 1 }, v)).toThrow(/on a copy/);
    ops.claim(state, { chain: 'b', track: 'A2', order: 1, branch: 'claude/final-build-a2-b' }, v);
    expect(state.claims.A2).toMatchObject({ chain: 'b', from: 'a' });
  });
});

describe('accounts and their weekly limit', () => {
  // Hour 0 is Tuesday 22 December 2026, 00:00 UTC. The first account (chain a) resets on
  // Tuesday at 16:00, the second (chains b and e) on Thursday at 21:00, the third (c and d) on
  // Tuesday at 21:00.
  it('knows the account of a chain and its last and next reset', () => {
    const state = seed(view());
    expect(state.accounts).toEqual(ACCOUNTS);
    expect(accountOf(state, 'e')).toBe('second');
    expect(accountOf(state, 'd')).toBe('third');
    expect(accountOf(state, 'x')).toBeNull();
    expect(resets(state, 'a', at(0))).toEqual({ last: at(-152), next: at(16) });
    expect(resets(state, 'a', at(16))).toEqual({ last: at(16), next: at(184) });
    expect(resets(state, 'e', at(0))).toEqual({ last: at(-99), next: at(69) });
  });

  it('leaves the work of a silent chain alone when its reset is near or just behind', () => {
    const state = seed(view());
    for (const chain of ['a', 'b']) ops.beat(state, { chain }, view(-40));
    ops.claim(state, { chain: 'a', track: 'A1' }, view(-40));
    const old = { 'claude/final-build-a1': at(-40) };
    const b = (h: number) => {
      ops.beat(state, { chain: 'b' }, view(h));
      return view(h, { branches: old });
    };
    // Silent for 20 hours with the reset 36 hours off: gone, its work is taken on a copy.
    expect(gone(state, 'a', at(-20))).toBe(true);
    expect(next(state, b(-20), 'b').map((x: { id: string }) => x.id)).toContain('A1');
    // Within SOON_H hours of its reset: it will be back, nothing of it is taken.
    expect(SOON_H).toBe(12);
    expect(gone(state, 'a', at(5))).toBe(false);
    expect(next(state, b(5), 'b').map((x: { id: string }) => x.id)).toEqual(['B1']);
    expect(() =>
      ops.claim(state, { chain: 'b', track: 'A1', branch: 'claude/final-build-a1-b' }, b(5)),
    ).toThrow(/silent, but its account's weekly limit resets in 11\.0 h: its work waits for it/);
    expect(() => ops.claim(state, { chain: 'b', track: 'A2' }, b(5))).toThrow(
      /belongs to chain a, which is silent, but its account's weekly limit resets in 11\.0 h/,
    );
    expect(board(state, b(5))).toContain(
      "a  heard from 45.0 h ago (silent over 6 h, but its account's weekly limit resets in 11.0 h: its work waits for it)",
    );
    // After the reset it has AWAY_H hours to come back.
    expect(gone(state, 'a', at(16 + AWAY_H - 1))).toBe(false);
    expect(() =>
      ops.claim(state, { chain: 'b', track: 'A1', branch: 'claude/final-build-a1-b' }, b(21)),
    ).toThrow(/reset 5\.0 h ago and it has 6 h to come back/);
    // It did not come back: what it left is taken.
    expect(gone(state, 'a', at(16 + AWAY_H))).toBe(true);
    expect(
      ops.claim(state, { chain: 'b', track: 'A1', branch: 'claude/final-build-a1-b' }, b(22)),
    ).toBe('A1 taken over from chain a by chain b');
  });

  it('lets only an order of the owner change an account', () => {
    const state = seed(view());
    ops.beat(state, { chain: 'b' }, view());
    expect(() =>
      ops.account(state, { chain: 'b', name: 'first', reset: 'wed 09:00' }, view()),
    ).toThrow(/only by an owner order/);
    ops.order(state, { chain: 'b', text: 'chain d moves to the first account' }, view());
    expect(() =>
      ops.account(state, { chain: 'b', name: 'first', reset: 'wed 9am', order: 1 }, view()),
    ).toThrow(/--reset is a day and a full hour/);
    expect(
      ops.account(
        state,
        { chain: 'b', name: 'first', chains: 'a,d', reset: 'wed 09:00', order: 1 },
        view(),
      ),
    ).toBe('account first: chain a and d, weekly limit resets wed 09:00 UTC');
    expect(state.accounts.third.chains).toEqual(['c']);
    expect(accountOf(state, 'd')).toBe('first');
    expect(board(state, view())).toContain(
      'first  chain a and d, weekly limit resets wed 09:00 UTC, next in 33.0 h',
    );
  });
});

describe("the owner's own conversations", () => {
  it('record orders and act on them without ever counting as a chain', () => {
    const state = fresh();
    expect(ops.order(state, { chain: 'owner', text: 'everything joins the board' }, view())).toBe(
      'order 1 recorded for every chain',
    );
    expect(state.chains).toEqual({});
    expect(state.orders[0]).toMatchObject({ n: 1, by: 'owner' });
    ops.away(state, { chain: 'owner', targets: ['a'], until: at(16), order: 1 }, view());
    ops.home(state, { chain: 'owner', targets: ['part:2'], to: 'b', order: 1 }, view());
    expect(status(state, view(), 'A1').home).toBe('b');
    expect(state.chains).toEqual({ a: { away: { until: at(16), by: 'owner', order: 1 } } });
    for (const run of [
      () => ops.beat(state, { chain: 'owner' }, view()),
      () => ops.claim(state, { chain: 'owner', track: 'A1' }, view()),
      () => ops.ack(state, { chain: 'owner' }, view()),
      () => ops.part(state, { chain: 'owner', name: 'Loyalty' }, view()),
    ])
      expect(run).toThrow(/a command of a chain/);
    expect(() => ops.home(state, { chain: 'owner', targets: ['A1'], to: 'b' }, view())).toThrow(
      /only it or an owner order/,
    );
    expect(() =>
      ops.home(state, { chain: 'owner', targets: ['A1'], to: 'owner', order: 1 }, view()),
    ).toThrow(/name the chain that gets them/);
  });
});

describe('a track that waits for an answer of the owner', () => {
  it('is not offered and not claimed until the order that answers it', () => {
    const state = joined();
    const asked = [...catalog, { ...track('A3', 2), owner_answer: 'question C14' }];
    const v = view(0, { catalog: asked });
    expect(status(state, v, 'A3')).toMatchObject({ status: 'answer', answer: 'question C14' });
    // A2 first: chain b's B2 waits for it.
    expect(next(state, v, 'a').map((x: { id: string }) => x.id)).toEqual(['A2', 'A1']);
    expect(() => ops.claim(state, { chain: 'a', track: 'A3' }, v)).toThrow(
      /waits for the owner's answer: question C14/,
    );
    expect(board(state, v)).toContain("A3     answer   waits for the owner's answer: question C14");
    ops.order(state, { chain: 'a', text: 'C14: Amazon first' }, v);
    expect(ops.claim(state, { chain: 'a', track: 'A3', order: 1 }, v)).toBe("A3 is chain a's");
  });
});

describe('progress for the owner', () => {
  const parts = {
    names: { '2': 'Solid ground', '5': 'Sign-in' },
    usage: { steps_per_week: 20, low: 10, high: 40, measured: 'Measured in a test.' },
  };
  const sized = [
    { ...track('M1', 1), steps_estimate: 9 },
    { ...track('A1', 2), steps_estimate: 8 },
    { ...track('A2', 2), steps_estimate: 6 },
    { ...track('B1', 5, [], 'chain-b'), steps_estimate: 12 },
    { ...track('B2', 5, ['A2', 'M1'], 'chain-b') },
    { ...track('C1', 14, ['B1']), steps_estimate: 4, owner_answer: 'the terms' },
  ];

  it('counts what is left per part and per account, in steps and in weeks of usage', () => {
    const state = seed(view());
    for (const chain of ['a', 'b']) ops.beat(state, { chain }, view());
    ops.claim(state, { chain: 'a', track: 'A2' }, view());
    const v = view(1, {
      catalog: sized,
      parts,
      branches: { 'claude/final-build-a2': at(0) },
      progress: { 'claude/final-build-a2': { done: 5, total: 7 } },
    });
    const p = progress(state, v);
    // A1 8 (its estimate), A2 2 (7 planned, 5 done), B1 12, B2 10 (no estimate), C1 4; M1 is in main.
    expect(p.total).toMatchObject({
      tracks: 6,
      merged: 1,
      stepsLeft: 36,
      weeks: 1.8,
      weeksLow: 0.9,
      weeksHigh: 3.6,
    });
    expect(
      p.parts.map((x: { part: number; name: string; stepsLeft: number }) => [
        x.part,
        x.name,
        x.stepsLeft,
      ]),
    ).toEqual([
      [1, 'part 1', 0],
      [2, 'Solid ground', 10],
      [5, 'Sign-in', 22],
      [14, 'part 14', 4],
    ]);
    expect(p.parts[1]).toMatchObject({ tracks: 2, merged: 0, building: 1, weeks: 0.5 });
    expect(
      p.accounts.map((a: { account: string; stepsLeft: number; working: boolean }) => [
        a.account,
        a.stepsLeft,
        a.working,
      ]),
    ).toEqual([
      ['first', 10, true],
      ['second', 22, true],
      ['third', 4, false],
    ]);
    expect(p.waiting).toEqual([{ id: 'C1', part: 14, steps: 4, why: 'the terms' }]);
    const text = progressText(state, v);
    expect(text).toContain(
      "Unit: one week of one account's usage builds about 20 steps (10 to 40). Measured in a test.",
    );
    expect(text).toContain(
      "In main: 1 of 6 tracks. Left: 36 steps, about 1.8 weeks of one account's usage (0.90 to 3.6).",
    );
    expect(text).toContain('With 3 accounts at full speed: about 0.60 calendar weeks');
    expect(text).toContain(
      '   2  Solid ground                                      2        0         1          10   0.50',
    );
    expect(text).toContain('C1      part 14, 4 steps: the terms');
    expect(text).toContain('Not counted: screens put off until the mock-ups');
  });

  it('has one line with the figure of the hand-coded screens', () => {
    const state = seed(view());
    const screens = {
      lines: [{ track: 'TBLK7' }, { track: 'TBLK12' }, { stays: true }],
    };
    const v = view(0, { catalog: sized, parts, screens });
    expect(progress(state, v).screens).toEqual({ convert: 2, stay: 1 });
    const lines = progressText(state, v).split('\n');
    const main = lines.findIndex((l: string) => l.startsWith('In main: '));
    expect(lines[main + 1]).toBe('Hand-coded screens: 2 to convert, 1 stay');
    for (const none of [null, undefined, {}]) {
      const without = view(0, { catalog: sized, screens: none });
      expect(progress(state, without).screens).toBeNull();
      expect(progressText(state, without)).not.toContain('Hand-coded');
    }
  });

  it('says so when no usage figure is known', () => {
    const state = seed(view());
    const text = progressText(state, view(0, { catalog: sized }));
    expect(text).toContain('No usage figure in autobuild/tracks/parts.json');
    expect(text).toContain('weeks of one account');
    expect(progress(state, view(0, { catalog: sized })).total.weeks).toBeNull();
  });

  it('counts the finished steps per account and week of its limit', () => {
    const state = seed(view());
    const text = measure(
      state,
      [
        { at: at(-30), account: 'first' },
        { at: at(-2), account: 'first' },
        { at: at(17), account: 'first' },
        { at: at(1), account: 'second' },
        { at: at(1), account: 'unknown' },
      ],
      at(20),
    );
    expect(text).toContain(`week from ${at(-152).slice(0, 16)}Z  account first      2 steps`);
    expect(text).toContain(`week from ${at(16).slice(0, 16)}Z  account first      1 steps`);
    expect(text).toContain(`week from ${at(-99).slice(0, 16)}Z  account second     1 steps`);
    expect(text).not.toContain('unknown');
  });
});

describe('the board', () => {
  it('names what one chain waits for from another, and the chain that is away', () => {
    const state = joined();
    ops.claim(state, { chain: 'a', track: 'A2' }, view());
    const late = AWAY_H + 2;
    ops.beat(state, { chain: 'b' }, view(late));
    const v = view(late, {
      branches: { 'claude/final-build-a2': at(1) },
      progress: { 'claude/final-build-a2': { done: 3, total: 4 } },
    });
    const text = board(state, v);
    expect(text).toContain(`a  heard from 8.0 h ago (silent over ${AWAY_H} h, so away`);
    expect(text).toContain('A2  chain a  waited for by B2 (b)');
    expect(text).toContain('B1  chain b  waited for by C1 (c)');
    expect(text).toContain('A2     stranded 3/4 steps; last commit 7.0 h ago; its chain is away');
    expect(text).toContain('In main: 1 of 6 tracks');
    expect(readme(state)).toContain('- A2: chain a, since 2026-12-22T00:00Z');
  });

  it('lists what a chain may start, best first, and shows its idle places', () => {
    const state = joined();
    ops.claim(state, { chain: 'a', track: 'A2' }, view());
    const late = AWAY_H + 2;
    ops.beat(state, { chain: 'b', slots: 3 }, view(late));
    ops.beat(state, { chain: 'c', slots: 2 }, view(late));
    const v = view(late, {
      branches: { 'claude/final-build-a2': at(1) },
      progress: { 'claude/final-build-a2': { done: 3, total: 4 } },
    });
    // For chain b: first what another chain waits for, the nearly finished one before the new
    // one: A2 (chain a left it one step from done; B2 waits for it), then B1 (chain c's C1
    // waits for it); then what else chain a left.
    expect(next(state, v, 'b').map((x: { id: string }) => x.id)).toEqual(['A2', 'B1', 'A1']);
    expect(next(state, v, 'b')[0]).toMatchObject({
      kind: 'left',
      owner: 'a',
      branch: 'claude/final-build-a2-b',
      base: 'claude/final-build-a2',
    });
    // Chain c has nothing of its own to start (C1 waits for B1): it takes what chain a left, and
    // helps chain b, which is working, only because nothing of its own is free.
    expect(next(state, v, 'c').map((x: { id: string; kind: string }) => [x.id, x.kind])).toEqual([
      ['A2', 'left'],
      ['B1', 'help'],
      ['A1', 'left'],
    ]);
    ops.claim(state, { chain: 'b', track: 'B1' }, v);
    const text = board(state, v);
    expect(text).toContain('b  heard from 0.0 h ago; orders read 0 of 0; 1 of 3 places busy');
    expect(text).toContain('chain b: 2 idle; can start A2 (left by a, on a copy), A1');
    expect(text).toContain('chain c: 2 idle; can start A2 (left by a, on a copy), A1');
    expect(() => ops.beat(state, { chain: 'b', slots: 0 }, v)).toThrow(/--slots/);
    // Everything is taken or waits: no idle place is shown as fillable.
    ops.claim(state, { chain: 'b', track: 'A2', branch: 'claude/final-build-a2-b' }, v);
    ops.claim(state, { chain: 'b', track: 'A1' }, v);
    expect(board(state, v)).toContain(
      'chain c: 2 idle; nothing can start: everything left waits for a need',
    );
  });

  it('reads the command line', () => {
    expect(
      parse(['lane', 'join', '12', '--track', 'A1', '--deploy', 'nothing', '--repair']),
    ).toEqual({
      words: ['lane', 'join', '12'],
      flags: { track: 'A1', deploy: 'nothing', repair: true },
    });
    expect(parse(['claim', 'A1', '--order', '3']).flags.order).toBe(3);
    expect(() => parse(['claim', 'A1', '--order', 'x'])).toThrow(Refused);
    expect(() => parse(['claim', 'A1', '--chain'])).toThrow(/needs a value/);
  });
});

// ---------- the real script, two chains, one repository ----------

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'selftest',
  GIT_AUTHOR_EMAIL: 'selftest@localhost',
  GIT_COMMITTER_NAME: 'selftest',
  GIT_COMMITTER_EMAIL: 'selftest@localhost',
};
const sh = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
// The script works on the repository of the folder it is run in. The selftest runs it only in a
// clone whose origin is the throwaway repository, and checks that first: it must never write to
// the origin of the repository this file lies in.
const throwaway = (cwd: string) => {
  if (!sh(cwd, 'remote', 'get-url', 'origin').startsWith(tmpdir()))
    throw new Error(`selftest outside its throwaway repository: ${cwd}`);
};
/** The script started as a program in `cwd`, as a chain starts it. */
const program = (cwd: string, ...args: string[]) => {
  throwaway(cwd);
  const r = spawnSync('node', [COORD, ...args], { cwd, encoding: 'utf8', env });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
};
/**
 * The same command without a new node process: what the program does with its arguments, with
 * real git on the clone in `cwd`. A case with many commands starts far fewer processes this way
 * and stays far from its time limit when the whole suite runs beside it.
 */
const coord = (cwd: string, ...args: string[]) => {
  throwaway(cwd);
  const lines: string[] = [];
  try {
    cli(args, cwd, (line: string) => lines.push(line));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { code: 1, out: lines.join('\n').trim(), err: `refused: ${error.message}` };
  }
  return { code: 0, out: lines.join('\n').trim(), err: '' };
};

/**
 * A bare origin whose main has the catalog and the archive of M1, and two clones of it. It is
 * built with git once; every case gets a copy of its own, with the clones pointed at the copied
 * origin, so a case starts no git process before its first command.
 */
let template: string | undefined;
function chains() {
  template ??= build();
  const base = mkdtempSync(join(tmpdir(), 'coord-selftest-'));
  dirs.push(base);
  cpSync(template, base, { recursive: true });
  const [one, two] = ['one', 'two'].map((name) => join(base, name)) as [string, string];
  for (const clone of [one, two]) {
    const config = join(clone, '.git', 'config');
    writeFileSync(config, readFileSync(config, 'utf8').replaceAll(template, base));
  }
  return { one, two };
}
function build() {
  const base = mkdtempSync(join(tmpdir(), 'coord-selftest-'));
  dirs.push(base);
  const origin = join(base, 'origin.git');
  sh(base, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  const one = join(base, 'one');
  sh(base, 'clone', '--quiet', origin, one);
  mkdirSync(join(one, 'autobuild', 'archive', 'M1'), { recursive: true });
  writeFileSync(join(one, 'autobuild', 'archive', 'M1', 'plan.json'), '{}\n');
  writeFileSync(join(one, 'autobuild', 'tracks.json'), `${JSON.stringify({ tracks: catalog })}\n`);
  // A part designed later keeps its tracks in a file of its own.
  mkdirSync(join(one, 'autobuild', 'tracks'));
  writeFileSync(
    join(one, 'autobuild', 'tracks', 'part-41.json'),
    `${JSON.stringify({ tracks: [{ ...track('E1', 41), steps_estimate: 5 }, track('A1', 41)] })}\n`,
  );
  writeFileSync(
    join(one, 'autobuild', 'tracks', 'parts.json'),
    `${JSON.stringify({ names: { 41: 'Advertising' }, usage: { steps_per_week: 10 } })}\n`,
  );
  sh(one, 'add', '.');
  sh(one, 'commit', '--quiet', '-m', 'catalog');
  sh(one, 'push', '--quiet', 'origin', 'HEAD:main');
  sh(base, 'clone', '--quiet', origin, join(base, 'two'));
  return base;
}

describe('two chains on one repository', () => {
  it('runs as a program in the clone it is started in', () => {
    const { one } = chains();
    // Before any chain has written, the board is read as it will start, and nothing is created.
    expect(program(one, 'board')).toMatchObject({
      code: 0,
      out: expect.stringContaining('a  has not joined the board'),
    });
    expect(sh(one, 'ls-remote', 'origin', 'refs/heads/claude/coord')).toBe('');
    expect(program(one, 'claim', 'A1')).toMatchObject({
      code: 1,
      err: expect.stringMatching(/^refused: name your chain with --chain/),
    });
    expect(program(one, 'beat', '--chain', 'a')).toMatchObject({
      code: 0,
      out: expect.stringMatching(/^chain a heard from at /),
    });
    expect(sh(one, 'rev-list', '--count', 'origin/claude/coord')).toBe('1');
    expect(sh(one, 'status', '--porcelain')).toBe('');
  });

  it('share one board through the branch, and only one of them gets a track', () => {
    const { one, two } = chains();
    expect(coord(one, 'claim', 'A1')).toMatchObject({
      code: 1,
      err: expect.stringMatching(/^refused: name your chain with --chain/),
    });
    expect(coord(one, 'beat', '--chain', 'a').code).toBe(0);
    expect(coord(two, 'beat', '--chain', 'b').code).toBe(0);
    expect(coord(one, 'claim', 'A1', '--chain', 'a', '--session', 's1').out).toBe(
      "A1 is chain a's",
    );
    expect(coord(two, 'claim', 'A1', '--chain', 'b')).toMatchObject({
      code: 1,
      err: expect.stringMatching(/^refused: A1 is claimed by chain a/),
    });
    expect(coord(two, 'claim', 'B1', '--chain', 'b').code).toBe(0);
    expect(coord(one, 'board').out).toContain('A1     claimed  no branch yet');
    // The working trees were never touched, and the branch shares nothing with main.
    expect(sh(one, 'status', '--porcelain')).toBe('');
    expect(sh(one, 'rev-list', '--count', 'origin/claude/coord')).toBe('4');
    expect(() => sh(one, 'merge-base', 'origin/main', 'origin/claude/coord')).toThrow();
  });

  it('carry an order, a part number and the lane from one clone to the other', () => {
    const { one, two } = chains();
    expect(coord(two, 'claim', 'B1', '--chain', 'b').code).toBe(0);
    expect(coord(two, 'order', 'finish the launch items first', '--chain', 'b').out).toBe(
      'order 1 recorded for every chain',
    );
    expect(coord(one, 'orders', '--chain', 'a', '--ack').out).toContain(
      'finish the launch items first',
    );
    expect(coord(one, 'part', 'Loyalty', '--chain', 'a', '--order', '1').out).toMatch(/^part 42 /);
    expect(
      coord(two, 'lane', 'join', '5', '--chain', 'b', '--track', 'B1', '--deploy', 'nothing').code,
    ).toBe(0);
    const text = coord(one, 'board').out;
    expect(text).toContain('1. pull request 5  B1  chain b');
    expect(text).toContain('a  heard from 0.0 h ago; orders read 1 of 1');
    expect(sh(one, 'rev-list', '--count', 'origin/claude/coord')).toBe('5');
  });

  it('reads a later part from its own file, and reports what is left', () => {
    const { one, two } = chains();
    // The owner's own conversation records an order and is not a chain.
    expect(coord(two, 'order', 'chain e builds advertising', '--chain', 'owner').out).toBe(
      'order 1 recorded for every chain',
    );
    expect(coord(two, 'beat', '--chain', 'e').code).toBe(0);
    // E1 comes from the part's own file; the A1 in that file is a second A1 and is left out.
    expect(coord(two, 'claim', 'E1', '--chain', 'e').out).toBe("E1 is chain e's");
    const report = coord(one, 'progress').out;
    expect(report).toContain('In main: 1 of 7 tracks. Left: 55 steps');
    expect(report).toMatch(/41 {2}Advertising +1 +0 +1 +5 +0\.50/);
    expect(report).toMatch(/second +chain b and e +25 steps left, 2\.5 weeks of its usage/);
    expect(coord(one, 'measure').out).toContain('Steps finished per account and week of its limit');
    const text = coord(one, 'board').out;
    expect(text).toContain('e  heard from 0.0 h ago; orders read 0 of 1');
    expect(text).toContain('second  chain b and e, weekly limit resets thu 21:00 UTC, next in ');
    expect(Object.keys(store(one).read().state.chains)).toEqual(['e']);
  });

  it('reads the figure of the hand-coded screens from main, and does without it', () => {
    const { one, two } = chains();
    const file = join(one, 'tools', 'checks', 'blocks-first-allow.json');
    const push = (text: string) => {
      mkdirSync(join(one, 'tools', 'checks'), { recursive: true });
      writeFileSync(file, text);
      sh(one, 'add', '.');
      sh(one, 'commit', '--quiet', '-m', 'screens');
      sh(one, 'push', '--quiet', 'origin', 'HEAD:main');
    };
    const report = () => {
      const r = coord(two, 'progress');
      expect(r.code).toBe(0);
      return r.out;
    };
    expect(report()).not.toContain('Hand-coded');
    push(JSON.stringify({ lines: [{ track: 'TBLK7' }, { stays: true }, { stays: true }] }));
    expect(report()).toContain('Hand-coded screens: 1 to convert, 2 stay');
    push('{');
    expect(report()).not.toContain('Hand-coded');
  });

  it('reads and writes a board that has grown past 1 MiB', () => {
    const { one, two } = chains();
    expect(coord(one, 'beat', '--chain', 'a').code).toBe(0);
    // 800 long orders in one commit, through the tool's own rule and its own push.
    const board = store(one);
    const { parent, state } = board.read();
    const v = board.view(state);
    for (let n = 1; n <= 800; n++)
      ops.order(state, { chain: 'owner', text: `long order ${n} ${'x'.repeat(1500)}` }, v);
    expect(board.write(parent, state, 'many orders')).toBe(true);
    const size = () => Number(sh(two, 'cat-file', '-s', 'origin/claude/coord:state.json'));
    sh(two, 'fetch', '--quiet', 'origin');
    expect(size()).toBeGreaterThan(1024 * 1024);

    expect(coord(two, 'board').out).toContain('Orders of the owner: 800');
    expect(coord(two, 'beat', '--chain', 'b').code).toBe(0);
    expect(coord(two, 'order', 'the order after the megabyte', '--chain', 'b').out).toBe(
      'order 801 recorded for every chain',
    );
    const orders = coord(one, 'orders').out;
    expect(orders).toContain('long order 1 ');
    expect(orders).toContain('the order after the megabyte');
  });

  it('refuses the second of two writes made on the same state', () => {
    const { one, two } = chains();
    expect(coord(one, 'beat', '--chain', 'a').code).toBe(0);
    const first = store(one);
    const second = store(two);
    const a = first.read();
    const b = second.read();
    expect(a.parent).toBe(b.parent);
    const v = first.view(a.state);
    ops.claim(a.state, { chain: 'a', track: 'A1' }, v);
    ops.claim(b.state, { chain: 'a', track: 'A2' }, v);
    expect(first.write(a.parent, a.state, 'first')).toBe(true);
    expect(second.write(b.parent, b.state, 'second')).toBe(false);
    expect(Object.keys(second.read().state.claims)).toEqual(['A1']);
    expect(emptyState().lane).toEqual([]);
  });
});
