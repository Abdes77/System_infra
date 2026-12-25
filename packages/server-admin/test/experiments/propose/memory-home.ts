// A home of proposals that lives in memory: it proves that the stories can be told. It knows what they
// ask and no more, and is no example for the runner. `fault` breaks one promise, which a story must find.
import { isDeepStrictEqual } from 'node:util';
import { newId } from '@erp/db/id';
import type { Json, Scope, TestState, TestVersion } from '@erp/experiments';
import type { FactValue, LimitSpec } from '@erp/server/experiments';
import { z } from 'zod';
import type {
  Amounts,
  Confirmation,
  KillPoint,
  ProposalState,
  ProposalStoryHome,
  QuestionView,
  ScriptedAnswer,
  TestView,
} from './stories/home.ts';
import { missingOf, type StandIn } from './stories/kinds.ts';

/** Each is a promise that this copy does not keep. */
export const FAULTS = [
  'key_of_its_own',
  'share_not_from_the_list',
  'waives_nothing',
  'price_starts_alone',
  'asks_no_limit',
  'tells_no_problem',
  'asks_a_third_time',
  'forgets_what_was_tried',
  'starts_too_small',
  'starts_without_figures',
  'rests_a_day_less',
  'no_most_of_a_day',
  'asks_while_off',
  'spends_on',
  'unknown_cost_is_nothing',
  'asks_a_lost_one_again',
  'makes_a_version_again',
  'makes_a_second_test',
  'starts_an_old_draft',
  'tests_any_plan',
  'waits_for_ever',
  'declined_still_starts',
  'declines_a_running_one',
  'no_week_for_a_tenant',
  'tidies_only_to_ask',
] as const;
export type Fault = (typeof FAULTS)[number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DOLLAR = 1_000_000;
const KNOWN_COST = 12_000;
const LEASE = HOUR / 6;
const NO_VERSION: ScriptedAnswer = { raw: 'No answer was written.' };

interface Proposal {
  id: string;
  kind: string;
  subject: string;
  state: ProposalState;
  codes: string[];
  at: number;
  /** Not entered before it. */
  enterAfter: number;
  /** What was in use when it was asked. */
  inUse: Version;
  content: Json;
  reason: string | null;
  ref: string | null;
  testId: string | null;
  amounts: Amounts | null;
}
type Version = Pick<TestVersion, 'ref' | 'content'>;
interface Test extends Omit<TestView, 'state' | 'rev' | 'waived'> {
  kind: string;
  state: TestState;
  rev: number;
  waived: readonly string[];
  returnedAt: number | null;
}
type Kind = StandIn & { key: string; subjects: readonly string[] };

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
class Killed extends Error {}

const LISTED: readonly LimitSpec['op'][] = ['none_of', 'all_of'];

/** Whether the version keeps the limit; null when its fact is missing or of another type. */
function keeps({ op }: LimitSpec, fact: FactValue | undefined, value: FactValue): boolean | null {
  if (LISTED.includes(op)) {
    if (!Array.isArray(fact)) return null;
    const [facts, values] = [fact, value as readonly string[]];
    return op === 'all_of'
      ? values.every((v) => facts.includes(v))
      : !values.some((v) => facts.includes(v));
  }
  if (typeof fact !== typeof value) return null;
  if (op === 'is') return fact === value;
  return op === 'at_least' ? Number(fact) >= Number(value) : Number(fact) <= Number(value);
}

/** The code for which a limit refuses the version, or null: broken ones first, then facts that are missing. */
function limitRefusal(kind: Kind, content: Json): string | null {
  const facts = kind.facts(content);
  const unread: string[] = [];
  const broken: { code: string; kind: LimitSpec['kind'] }[] = [];
  for (const spec of kind.limits) {
    const { code, value } = spec;
    const isPerCurrency = 'staff' in value && value.per === 'currency';
    const key = isPerCurrency ? `${code}:${String(facts.currency)}` : code;
    const limit = 'fixed' in value ? value.fixed : kind.list.values[key];
    // Without a value only the type of the fact can be asked for.
    const anyOfType = { number: 0, switch: false, list: [] };
    const stand = 'staff' in value ? anyOfType[value.type] : 0;
    const holds = keeps(spec, facts[spec.fact], limit ?? stand);
    if (holds === null) unread.push(code);
    else if (!holds && limit !== undefined) broken.push({ code: key, kind: spec.kind });
  }
  const first = broken.find((b) => b.kind === 'never') ?? broken[0];
  return first?.code ?? unread[0] ?? null;
}

const monthOf = (now: Date): string => now.toISOString().slice(0, 7);
const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

export function memoryHome(scope: Scope, fault?: Fault): ProposalStoryHome {
  const has = (one: Fault) => fault === one;
  const kinds = new Map<string, Kind>();
  const used = new Map<string, Version>();
  const scripts = new Map<string, ScriptedAnswer[]>();
  const proposals: Proposal[] = [];
  const tests: Test[] = [];
  const questions: (QuestionView & { kind: string })[] = [];
  const prepared: { kind: string; id: string }[] = [];
  const costs = new Map<string, number>();
  const off = new Set<string>();
  let isOff = false;
  let most = 50 * DOLLAR;
  let dying: KillPoint | null = null;
  let lastTurn = Number.NEGATIVE_INFINITY;

  const at = (kind: string, subject: string) => `${kind} ${subject}`;
  const kindOf = (key: string): Kind => {
    const kind = kinds.get(key);
    if (!kind) throw new Refusal('unknown_kind');
    return kind;
  };
  const current = ({ key, inUse }: Kind, subject: string): Version =>
    used.get(at(key, subject)) ?? inUse;
  const spend = (month: string, micro: number) => costs.set(month, (costs.get(month) ?? 0) + micro);

  function reach(point: KillPoint): void {
    if (dying !== point) return;
    dying = null;
    throw new Killed();
  }

  const testsOf = (kind: string, subject: string) =>
    tests.filter((t) => t.kind === kind && t.subject === subject);
  const isOpen = (t: Test) => t.state === 'running';
  const testingIsOff = (kind: string) => isOff || off.has(kind);

  function addTest(
    kind: Kind,
    subject: string,
    b: Version,
    own: Pick<Test, 'key' | 'origin' | 'state' | 'returnedAt'>,
  ): Test {
    const staffMost = kind.list.values.test_share_most;
    const share =
      has('share_not_from_the_list') || typeof staffMost !== 'number'
        ? 2_000
        : Math.min(5_000, staffMost);
    const test: Test = {
      id: newId(),
      kind: kind.key,
      subject,
      rev: 1,
      shares: { a: 10_000 - share, b: share },
      versions: [
        { key: 'a', ...current(kind, subject) },
        { key: 'b', ...b },
      ],
      waived: [],
      ...own,
    };
    tests.push(test);
    return test;
  }

  // What a pass does, in its order.

  function tidy(now: number): void {
    for (const p of proposals) {
      if (p.state === 'asking' && now - p.at >= LEASE) {
        if (has('asks_a_lost_one_again')) p.at = 0;
        Object.assign(p, { state: 'refused', codes: ['lost'] });
      }
      if (p.state !== 'waits' && p.state !== 'written') continue;
      if (now - p.at < 30 * DAY || has('waits_for_ever')) continue;
      p.state = 'declined';
      const test = tests.find((t) => t.id === p.testId);
      if (test && isOpen(test) && has('declines_a_running_one')) test.state = 'ended';
    }
  }

  function mayAsk(kind: string, subject: string, now: number): boolean {
    if (testingIsOff(kind) && !has('asks_while_off')) return false;
    const rest = (days: number) => (has('rests_a_day_less') ? days - 1 : days) * DAY;
    const rests = testsOf(kind, subject).some(
      (t) => isOpen(t) || (t.returnedAt !== null && now - t.returnedAt < rest(30)),
    );
    const own = proposals.filter((p) => p.kind === kind && p.subject === subject);
    return !(
      rests ||
      own.some((p) => ['asking', 'written', 'waits'].includes(p.state) || now - p.at < rest(7))
    );
  }

  /** The subject that was not asked about for the longest time, of those that may be. */
  function chosen(now: number): { kind: Kind; subject: string } | null {
    const isTenant = scope === 'tenant';
    const recent = proposals.filter((p) =>
      isTenant ? now - p.at < 7 * DAY : dayOf(p.at) === dayOf(now),
    );
    const isFull = recent.length >= (isTenant ? 1 : 5);
    if (isFull && !has(isTenant ? 'no_week_for_a_tenant' : 'no_most_of_a_day')) return null;
    const last = (kind: Kind, subject: string) =>
      Math.max(
        ...proposals.filter((p) => p.kind === kind.key && p.subject === subject).map((p) => p.at),
        Number.NEGATIVE_INFINITY,
      );
    const due = [...kinds.values()]
      .flatMap((kind) => kind.subjects.map((subject) => ({ kind, subject })))
      .filter(({ kind, subject }) => mayAsk(kind.key, subject, now))
      .map((one) => ({ ...one, last: last(one.kind, one.subject) }));
    return due.sort((x, y) => (x.last < y.last ? -1 : x.last > y.last ? 1 : 0))[0] ?? null;
  }

  const hasRoom = (now: Date): boolean =>
    (costs.get(monthOf(now)) ?? 0) + DOLLAR <= most || has('spends_on');

  /** The question about one subject, at most two requests; what fits is `written`. */
  function ask(kind: Kind, subject: string, now: Date): Proposal {
    const inUse = current(kind, subject);
    const p: Proposal = {
      id: newId(),
      kind: kind.key,
      subject,
      state: 'asking',
      codes: [],
      at: now.getTime(),
      enterAfter: 0,
      inUse,
      content: null,
      reason: null,
      ref: null,
      testId: null,
      amounts: null,
    };
    const tried = [
      inUse.content,
      ...testsOf(kind.key, subject).map((t) => t.versions[1]?.content ?? null),
      ...proposals
        .filter((x) => x.kind === kind.key && x.subject === subject)
        .map((x) => x.content),
    ];
    proposals.push(p);
    spend(monthOf(now), DOLLAR);
    reach('before_ask');

    const question = { kind: kind.key, subject, requests: 0, told: '' };
    questions.push(question);
    const script = scripts.get(at(kind.key, subject)) ?? [];
    const answer = z.object({ content: kind.shape, reason: z.string().max(1_000) });
    let cost = 0;
    let found: { content: Json; reason: string } | null = null;
    while (!found && question.requests < (has('asks_a_third_time') ? 3 : 2)) {
      const { raw, cost: known = 'known' } = script.shift() ?? NO_VERSION;
      question.requests += 1;
      const unknown = has('unknown_cost_is_nothing') ? 0 : DOLLAR;
      cost = Math.min(DOLLAR, cost + (known === 'known' ? KNOWN_COST : unknown));
      const read = answer.safeParse(jsonOf(raw));
      if (read.success) found = read.data as { content: Json; reason: string };
      else if (question.requests === 1 && !has('tells_no_problem')) {
        question.told = read.error.issues.map((i) => `${i.path.join('.')}: ${i.code}`).join('; ');
      }
    }
    reach('after_answer');
    spend(monthOf(now), cost - DOLLAR);
    if (!found) return Object.assign(p, { state: 'refused', codes: ['shape'] });
    Object.assign(p, found);
    const { content } = found;
    if (!has('forgets_what_was_tried') && tried.some((t) => isDeepStrictEqual(t, content))) {
      return Object.assign(p, { state: 'refused', codes: ['tried_before'] });
    }
    p.state = 'written';
    reach('after_save');
    return p;
  }

  type Stop = readonly [state: ProposalState, code: string];

  /** Why nothing is made of the version now, or null. */
  function stopBefore(kind: Kind, content: Json, missing: readonly string[]): Stop | null {
    if (testingIsOff(kind.key)) return ['written', 'switched_off'];
    const isComplete = kind.list.confirmed && missing.length === 0;
    const isOurs = isComplete || (kind.madeByStaff?.(content) ?? true);
    if (!isOurs && !has('tests_any_plan')) return ['refused', 'plan_not_by_staff'];
    const refused = has('asks_no_limit') ? null : limitRefusal(kind, content);
    if (refused !== null) return ['refused', refused];
    const { figures } = kind;
    if (figures === 'too_small' && !has('starts_too_small')) return ['too_few', 'too_few'];
    if (figures === 'failing' && !has('starts_without_figures')) return ['too_few', 'no_forecast'];
    return null;
  }

  /** Why its draft may not start, or null. */
  function stopOfStart(kind: Kind): Stop | null {
    const open = tests.filter((t) => t.kind === kind.key && t.origin === 'ai' && isOpen(t));
    const allowed = Number(kind.list.values.tests_at_once_most ?? 3);
    return open.length >= allowed ? ['written', 'tests_at_once_most'] : null;
  }

  /** From an answer to a test. What cannot start now stays `written` and is tried a day later. */
  function enter(p: Proposal, now: number): void {
    if (p.state !== 'written' || now < p.enterAfter) return;
    const kind = kindOf(p.kind);
    const missing = missingOf(kind);
    const stop = ([state, code]: Stop) => {
      Object.assign(p, { state, codes: [code], enterAfter: now + DAY });
    };
    const before = stopBefore(kind, p.content, missing);
    if (before) {
      stop(before);
      return;
    }
    if (p.ref === null || has('makes_a_version_again')) {
      prepared.push({ kind: p.kind, id: p.id });
      reach('after_prepare');
      p.ref = `made-${p.id}`;
    }
    const inUse = current(kind, p.subject);
    const isOld = inUse.ref !== p.inUse.ref || !isDeepStrictEqual(inUse.content, p.inUse.content);
    if (isOld && !has('starts_an_old_draft')) {
      stop(['refused', 'changed_since']);
      return;
    }
    let test = tests.find((t) => t.id === p.testId);
    if (!test || has('makes_a_second_test')) {
      const key = has('key_of_its_own') ? newId() : p.id;
      const own = { key, origin: 'ai', state: 'draft', returnedAt: null } as const;
      test = addTest(kind, p.subject, { ref: p.ref, content: p.content }, own);
      p.testId = test.id;
      reach('after_create');
    }
    const atStart = stopOfStart(kind);
    if (atStart) {
      stop(atStart);
      return;
    }
    if (missing.length > 0 && kind.confirmsMissing && !has('price_starts_alone')) {
      Object.assign(p, { state: 'waits', codes: missing, amounts: amountsOf(kind, test) });
      return;
    }
    start(test, missing);
    reach('after_start');
  }

  const amountsOf = (kind: Kind, { versions }: Test): Amounts =>
    Object.fromEntries(versions.map(({ key, content }) => [key, kind.amounts?.(content)]));

  /** The test runs and its proposal is `started`, in one act. */
  function start(test: Test, waived: readonly string[]): void {
    Object.assign(test, {
      state: 'running',
      rev: test.rev + 1,
      waived: has('waives_nothing') ? [] : waived,
    });
    const own = proposals.find((p) => p.testId === test.id);
    if (own) Object.assign(own, { state: 'started', codes: [], amounts: null });
  }

  function turn(now: Date): void {
    const ms = now.getTime();
    // A tenant's turn comes once a day.
    if (scope === 'tenant' && ms - lastTurn < DAY) return;
    lastTurn = ms;
    const mayAskAny = !isOff && off.size === 0 && hasRoom(now);
    if (mayAskAny || !has('tidies_only_to_ask')) {
      tidy(ms);
      for (const p of proposals) enter(p, ms);
    }
    const next = chosen(ms);
    if (next && hasRoom(now)) enter(ask(next.kind, next.subject, now), ms);
  }

  /** A start by staff, whichever way. */
  function startByStaff(testId: string, confirm: Confirmation): void {
    const test = tests.find((t) => t.id === testId);
    if (test?.state !== 'draft') throw new Refusal('wrong_state');
    const own = proposals.find((p) => p.testId === testId);
    if (own?.state === 'declined' && !has('declined_still_starts')) {
      throw new Refusal('proposal_declined');
    }
    const kind = kindOf(test.kind);
    const missing = missingOf(kind);
    const shown = { codes: missing, rev: test.rev, amounts: amountsOf(kind, test) };
    const sent = { ...confirm, codes: missing.filter((c) => confirm.codes.includes(c)) };
    const isExact = confirm.codes.length === missing.length && isDeepStrictEqual(sent, shown);
    if (!isExact) throw new Refusal('changed_since');
    start(test, missing);
    if (own && has('declines_a_running_one')) own.state = 'waits';
  }

  return {
    scope,

    async define(kind) {
      const key = `story.k${kinds.size + 1}`;
      kinds.set(key, { ...kind, key, subjects: [] });
      return key;
    },
    async setSubjects(kind, subjects) {
      kindOf(kind).subjects = subjects;
    },
    async use(kind, subject, version) {
      used.set(at(kind, subject), version);
    },
    async plantTest(kind, subject, { content, origin, state, at: when }) {
      addTest(
        kindOf(kind),
        subject,
        { ref: `planted-${newId()}`, content },
        {
          key: null,
          origin,
          state: state === 'running' ? 'running' : 'ended',
          returnedAt: state === 'returned' ? when.getTime() : null,
        },
      );
    },
    async script(kind, subject, answers) {
      const where = at(kind, subject);
      scripts.set(where, [...(scripts.get(where) ?? []), ...answers]);
    },
    async setTesting(on, kind) {
      if (kind === undefined) isOff = !on;
      else if (on) off.delete(kind);
      else off.add(kind);
    },
    async setMonth(month, now) {
      most = month.most;
      spend(monthOf(now), month.spentByOthers);
    },

    async pass(now) {
      try {
        turn(now);
        return 'done';
      } catch (error) {
        if (error instanceof Killed) return 'killed';
        throw error;
      }
    },
    kill(point) {
      dying = point;
    },

    async decide(proposalId, { confirm }) {
      const p = proposals.find((x) => x.id === proposalId);
      if (p?.state !== 'waits' || p.testId === null) throw new Refusal('wrong_state');
      startByStaff(p.testId, confirm);
    },
    async startTest(testId, confirm) {
      startByStaff(testId, confirm);
    },

    proposals: async (kind) =>
      proposals
        .filter((p) => p.kind === kind)
        .map(({ id, subject, state, codes, reason, testId, amounts }) => ({
          id,
          subject,
          state,
          codes,
          reason,
          testId,
          amounts,
        })),
    tests: async (kind) =>
      tests
        .filter((t) => t.kind === kind)
        .map(({ kind: _, returnedAt: __, ...test }) => structuredClone(test)),
    questions: async (kind) =>
      questions.filter((q) => q.kind === kind).map(({ kind: _, ...question }) => question),
    prepared: async (kind) => prepared.filter((p) => p.kind === kind).map((p) => p.id),
    monthCost: async (now) => costs.get(monthOf(now)) ?? 0,
    alerts: async (now) => (hasRoom(now) ? [] : ['experiment_ai_month']),
    async close() {},
  };
}

/** What the text says as JSON; undefined when it is none. */
function jsonOf(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
