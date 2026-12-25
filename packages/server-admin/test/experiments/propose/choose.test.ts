// When a subject may be asked about, when an answer may become a test, and the choice of the day
// (TAB4S05a). The two rules are pure; the choice runs on the real platform home, in 2003.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { defineTestKind, type TestKind, testKind } from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { removeTestKindForTests } from '../../../../server/src/experiments/kinds.ts';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';
import {
  chooseSubjects,
  chooseToday,
  factsOf,
  mayAsk,
  mayEnter,
  type SubjectFacts,
} from '../../../src/experiments/index.ts';
import type { ProposalHome, ProposalState } from '../../../src/experiments/propose/home.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { holdAiSettings } from './ai-settings-lock.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = new Date('2003-06-15T12:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const facts = (over: Partial<SubjectFacts> = {}): SubjectFacts => ({
  off: false,
  open: false,
  returnedAt: null,
  proposals: [],
  ...over,
});
const row = (
  state: ProposalState,
  codes: string[] = [],
  askedAt: Date | null = null,
  id = 'p1',
): SubjectFacts['proposals'][number] => ({ id, state, codes, askedAt });
const withRow = (...args: Parameters<typeof row>) => facts({ proposals: [row(...args)] });

/** `rests` a minute before the border, free at it and a minute after. */
function border(ms: number, of: (at: Date) => SubjectFacts, ask = mayAsk) {
  const at = (age: number) => ask(of(ago(age)), NOW, 'other');
  expect(at(ms - MINUTE)).toBe('rests');
  expect(at(ms)).toBeNull();
  expect(at(ms + MINUTE)).toBeNull();
}
const enter = (f: SubjectFacts, now: Date, id?: string) => mayEnter(f, id ?? 'p1', now);

describe('before a question and before a test', () => {
  it('may with nothing known', () => {
    expect(mayAsk(facts(), NOW)).toBeNull();
    expect(mayEnter(facts(), 'p1', NOW)).toBeNull();
  });

  it('says off first, then the open test, for both', () => {
    const all = { open: true, returnedAt: ago(DAY), proposals: [row('waits', [], null, 'p2')] };
    for (const [f, code] of [
      [facts({ ...all, off: true }), 'off'],
      [facts(all), 'open_test'],
      [facts({ ...all, open: false }), 'unanswered'],
      [facts({ ...all, open: false, proposals: [] }), 'rests'],
    ] as const) {
      expect(mayAsk(f, NOW)).toBe(code);
      expect(mayEnter(f, 'p1', NOW)).toBe(code);
    }
  });

  it('is unanswered beside a due, asking, written or waiting row, and beside no other', () => {
    for (const state of ['due', 'asking', 'written', 'waits'] as const) {
      expect(mayAsk(withRow(state), NOW)).toBe('unanswered');
      expect(mayEnter(withRow(state), 'p2', NOW)).toBe('unanswered');
    }
    for (const state of ['refused', 'too_few', 'started', 'declined'] as const) {
      expect(mayAsk(withRow(state), NOW)).toBeNull();
      expect(mayEnter(withRow(state), 'p2', NOW)).toBeNull();
    }
  });

  it('lets the due row the runner is about to claim not refuse itself', () => {
    expect(mayAsk(withRow('due'), NOW)).toBe('unanswered');
    expect(mayAsk(withRow('due'), NOW, 'p1')).toBeNull();
    expect(mayAsk(withRow('due'), NOW, 'p2')).toBe('unanswered');
  });

  it('rests 30 days after a test went back, for a question and for a test', () => {
    const returned = (at: Date) => facts({ returnedAt: at });
    border(30 * DAY, returned);
    border(30 * DAY, returned, enter);
  });

  it('rests 7 days after a question, whatever became of it', () => {
    for (const state of ['refused', 'started', 'declined'] as const) {
      border(7 * DAY, (at) => withRow(state, [], at));
    }
    border(7 * DAY, (at) => withRow('refused', ['lost'], at));
  });

  it('rests 30 days after a proposal that was too few, also when it was closed since', () => {
    border(30 * DAY, (at) => withRow('too_few', ['too_few'], at));
    border(30 * DAY, (at) => withRow('too_few', ['no_forecast'], at));
    border(30 * DAY, (at) => withRow('declined', ['too_few'], at));
  });

  it('rests 24 hours after a question that was unavailable, and not 7 days', () => {
    border(DAY, (at) => withRow('refused', ['unavailable'], at));
    expect(mayAsk(withRow('refused', ['unavailable'], ago(6 * DAY)), NOW)).toBeNull();
  });

  it('counts a row closed as amount_used or not_asked for nothing', () => {
    for (const code of ['amount_used', 'not_asked']) {
      expect(mayAsk(withRow('refused', [code], ago(MINUTE)), NOW)).toBeNull();
      expect(mayEnter(withRow('refused', [code], ago(MINUTE)), 'p2', NOW)).toBeNull();
    }
  });

  it('lets a too_few, a written and a waiting proposal be entered itself, not asked again', () => {
    for (const state of ['too_few', 'written', 'waits'] as const) {
      const own = withRow(state, [], ago(HOUR));
      expect(mayAsk(own, NOW)).toBe(state === 'too_few' ? 'rests' : 'unanswered');
      expect(mayEnter(own, 'p1', NOW)).toBeNull();
    }
  });
});

// ---------- the choice ----------

interface Made {
  key: string;
  asked: string[];
}

const kinds: string[] = [];
afterEach(() => {
  for (const key of kinds.splice(0)) removeTestKindForTests(key);
  vi.restoreAllMocks();
});

interface Over {
  subjects?: () => Promise<string[]>;
  current?: (subject: string) => Promise<{ ref: string; content: null } | null>;
  facts?: (subject: string) => Promise<null>;
  family?: TestKind['family'];
  scope?: TestKind['scope'];
}

/** A kind of its own that wants `subjects` asked; `letter` orders the keys. */
function kind(letter: string, subjects: readonly string[], over: Over = {}): Made {
  const key = `tab4_choose.${letter}_${newId().replaceAll('-', '').slice(-12)}`;
  const asked: string[] = [];
  const base = over.scope === 'tenant' ? standIns().tenant : standIns().platform;
  defineTestKind({
    ...base,
    key,
    family: over.family ?? 'offer',
    current: async (_read, subject) => {
      asked.push(subject);
      return over.current ? over.current(subject) : { ref: 'now', content: null };
    },
    propose: {
      about: 'A sentence of the test.',
      subjects: over.subjects ?? (async () => [...subjects]),
      facts: async (_read, subject) => (over.facts ? over.facts(subject) : null),
      shape: z.strictObject({}),
      prepare: async () => ({ ref: 'new' }),
    },
  });
  kinds.push(key);
  return { key, asked };
}

const testKindOf = (made: Made): TestKind => testKind(made.key) as TestKind;
const named = (letter: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${letter}${i + 1}`);

describe('the choice', () => {
  const home: ProposalHome = platformHome();
  const db = authDb('admin');
  const prefix = `tab4-choose-${newId()}`;
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdAiSettings();
  }, 600_000);
  afterAll(async () => {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.job_cursors where name like $1', [`${prefix}%`]);
    });
    await release?.();
  });

  /** Each case has days of its own, weeks away from the others. */
  let cases = 0;
  const firstDay = () => {
    cases += 1;
    return new Date(Date.UTC(2003, cases, 3, 12));
  };
  const later = (from: Date, ms: number) => new Date(from.getTime() + ms);

  const rowsOf = (...made: Made[]) =>
    db.query<{ kind: string; subject: string; state: string }>(
      `select kind, subject, state from platform.experiment_proposals
        where kind = any($1::text[]) order by at, kind, subject`,
      [made.map((m) => m.key)],
    );

  /** What the runner does with the `due` rows: asks each, here without a cost. */
  async function answer(now: Date, ...made: Made[]): Promise<void> {
    for (const due of (await rowsOf(...made)).filter((r) => r.state === 'due')) {
      const held = await home.begin(due, newId(), now);
      if (typeof held === 'string') throw new Error(`not begun: ${held}`);
      const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      const spent = { model: null, requests: 1, usage };
      expect(
        await home.finish(held, { state: 'refused', codes: ['shape'], spent }, now),
      ).not.toBeNull();
    }
  }
  const names = (chosen: readonly { kind: string; subject: string }[]) =>
    chosen.map((c) => c.subject).sort();

  it('takes five of six kinds and twenty subjects a day, the kinds in turn', async () => {
    const sizes = [4, 4, 3, 3, 3, 3];
    const made = [...'abcdef'].map((letter, i) => kind(letter, named(letter, sizes[i] ?? 0)));
    const day = firstDay();
    expect(await chooseToday(home, day, { cursorPrefix: prefix })).toBe(5);
    expect(names(await rowsOf(...made))).toEqual(['a1', 'b1', 'c1', 'd1', 'e1']);
    await answer(day, ...made);
    expect(await chooseToday(home, later(day, HOUR), { cursorPrefix: prefix })).toBe(0);
    // The five of the day are full, whoever takes the slot.
    expect(await chooseToday(home, later(day, HOUR), { cursorPrefix: `${prefix}-2` })).toBe(0);
    expect(await rowsOf(...made)).toHaveLength(5);

    expect(await chooseToday(home, later(day, DAY), { cursorPrefix: prefix })).toBe(5);
    const second = (await rowsOf(...made)).slice(5);
    expect(names(second)).toEqual(['a2', 'b2', 'c2', 'd2', 'f1']);
    await answer(later(day, DAY), ...made);
  });

  it('passes by what throws, is silent or has nothing in use, and takes the next', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = kind('a', [], {
      subjects: () => {
        throw new Error('zanzibar-mark');
      },
    });
    const silent = kind('b', [], { subjects: () => new Promise<string[]>(() => {}) });
    const half = kind('c', named('c', 3), {
      current: async (subject) => (subject === 'c1' ? null : { ref: 'now', content: null }),
    });
    const whole = kind('d', named('d', 4));
    const now = firstDay();
    const chosen = await chooseSubjects(
      home,
      [broken, silent, half, whole].map((m) => testKindOf(m)),
      now,
      5,
    );
    expect(chosen.map((c) => c.subject)).toEqual(['c2', 'd1', 'c3', 'd2', 'd3']);
    const messages = logged.mock.calls.map((call) => String(call[0]));
    expect(messages).toEqual([
      `experiments tick: choose failed for the kind ${broken.key} (Error)`,
      `experiments tick: choose failed for the kind ${silent.key} (no_answer)`,
    ]);
    expect(messages.join()).not.toContain('zanzibar');
  }, 20_000);

  it('passes by five subjects whose figures cannot be read and takes the sixth', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const made = kind('a', named('s', 6), {
      facts: async (subject) => {
        if (subject !== 's6') throw new Error('no figures');
        return null;
      },
    });
    const now = firstDay();
    for (const most of [5, 1]) {
      const chosen = await chooseSubjects(home, [testKindOf(made)], now, most);
      expect(chosen).toEqual([{ kind: made.key, subject: 's6' }]);
    }
    expect(await chooseSubjects(home, [testKindOf(made)], now, 0)).toEqual([]);
  });

  it('gives each of two kinds its turn when one place is free', async () => {
    const made = [kind('a', named('a', 10)), kind('b', named('b', 10))];
    const day = firstDay();
    const taken: string[] = [];
    for (const now of [day, later(day, 7 * DAY)]) {
      const chosen = await chooseSubjects(home, made.map(testKindOf), now, 1);
      taken.push(...chosen.map((c) => c.kind));
      expect(await home.addDue(chosen, now)).toBe(1);
      await answer(now, ...made);
    }
    expect(taken).toEqual(made.map((m) => m.key));
  });

  it('keeps the turn of a kind whose first subject is never able to be asked about', async () => {
    const half = kind('a', named('a', 4), {
      current: async (subject) => (subject === 'a1' ? null : { ref: 'now', content: null }),
    });
    const made = [half, kind('b', named('b', 10))];
    const day = firstDay();
    const taken: string[] = [];
    for (const now of [0, 7, 14, 21].map((days) => later(day, days * DAY))) {
      const chosen = await chooseSubjects(home, made.map(testKindOf), now, 1);
      taken.push(...chosen.map((c) => c.subject));
      expect(await home.addDue(chosen, now)).toBe(1);
      await answer(now, ...made);
    }
    expect(taken).toEqual(['a2', 'b1', 'a3', 'b2']);
  });

  it('takes the longest not asked first, and no subject that rests', async () => {
    const made = kind('a', named('a', 3));
    const day = firstDay();
    const askAt = async (subject: string, now: Date) => {
      await home.addDue([{ kind: made.key, subject }], now);
      await answer(now, made);
    };
    await askAt('a1', later(day, DAY));
    await askAt('a2', day);
    const at = async (ms: number) =>
      (await chooseSubjects(home, [testKindOf(made)], later(day, ms), 5)).map((c) => c.subject);
    expect(await at(2 * DAY)).toEqual(['a3']);
    expect(await at(8 * DAY)).toEqual(['a3', 'a2', 'a1']);
  });

  it('leaves out an empty name, one too long and a second listing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const longest = 'x'.repeat(200);
    const listed = ['', 'y'.repeat(201), 'one', 'one', 'nul\u0000', longest, 'two'];
    const made = kind('a', listed);
    const chosen = await chooseSubjects(home, [testKindOf(made)], firstDay(), 5);
    expect(chosen.map((c) => c.subject)).toEqual(['one', longest, 'two']);
    expect(made.asked).toEqual(['one', longest, 'two']);
    const message = `experiments tick: choose failed for the kind ${made.key} (bad_subject)`;
    expect(logged.mock.calls.map((call) => call[0])).toEqual([message, message, message]);
  });

  it('chooses once when called twice at the same moment', async () => {
    const made = kind('a', named('a', 8));
    const now = firstDay();
    const written = await Promise.all([
      chooseToday(home, now, { cursorPrefix: prefix }),
      chooseToday(home, now, { cursorPrefix: prefix }),
    ]);
    expect(written.sort()).toEqual([0, 5]);
    expect(await rowsOf(made)).toHaveLength(5);
  });

  it('asks nothing while testing is switched off for the kind', async () => {
    const made = kind('a', ['a1']);
    const scope = `kind:${made.key}`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
         values ($1, null, true, 'off for a test', $2::uuid)`,
        [scope, newId()],
      ),
    );
    try {
      const now = firstDay();
      expect(mayAsk(await factsOf(home, made.key, 'a1'), now)).toBe('off');
      expect(await chooseSubjects(home, [testKindOf(made)], now, 5)).toEqual([]);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.experiment_switches where scope = $1', [scope]),
      );
    }
  });

  it('asks the database nothing without a kind the AI writes of this home', async () => {
    kind('a', ['a1'], { family: 'automation' });
    kind('b', ['b1'], { scope: 'tenant' });
    const none = new Proxy(home, {
      get: (target, name) => {
        if (name === 'scope') return target.scope;
        throw new Error(`asked for ${String(name)}`);
      },
    });
    const own = `${prefix}-none`;
    expect(await chooseToday(none, firstDay(), { cursorPrefix: own })).toBe(0);
    expect(
      await db.query('select name from platform.job_cursors where name like $1', [`${own}%`]),
    ).toEqual([]);
  });
});
