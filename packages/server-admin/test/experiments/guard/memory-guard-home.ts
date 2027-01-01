// A home of tests in memory: the reference that shows that the stories of the guard can be told, not a pattern for a
// real home. The rows are plain maps, a transaction is one synchronous function in a queue whose rows are put back
// when it throws, and every rule is asked of @erp/experiment-rules. The faulty copies in guard-stories.test.ts change
// the `protected` methods.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import type { Key, LimitAnswer, LimitSpec, Mode, Origin } from '@erp/experiment-rules';
import * as rules from '@erp/experiment-rules';
import type * as Home from './home.ts';
import {
  type ApplyRow,
  HOUR,
  type KindRow,
  MemoryRows,
  type OpenState,
  refusal,
  type TestRow,
  withDropped,
} from './memory-rows.ts';

type Version = Home.Version;
type Failing = 'read' | 'report' | 'figures';

/** What a process read at `readAt`. */
export interface Seen {
  readAt: number;
  test: TestRow | null;
  isOff: boolean;
  row: KindRow;
}
type Refused = Extract<LimitAnswer, { ok: false }>;
type Put = Parameters<Home.ApplyGroup['apply']>[0];

const KEYS: readonly Key[] = ['a', 'b', 'c', 'd'];

/** The version whose part of the newest stage the unit falls into. Each stage draws anew. */
function drawnBy(unit: string, stages: readonly Home.Shares[]): Key {
  const stage = stages.at(-1);
  const hash = createHash('sha256').update(`${stages.length}:${unit}`).digest();
  let left = hash.readUInt32BE(0) % 10_000;
  for (const key of KEYS) {
    left -= stage?.[key] ?? 0;
    if (left < 0) return key;
  }
  return 'a';
}

const droppedOf = ({ versions }: TestRow): Key[] =>
  KEYS.filter((key) => (versions[key]?.dropped ?? null) !== null);

export class MemoryGuardHome extends MemoryRows implements Home.GuardHome {
  private readonly specs = new Map<string, Home.KindSpec>();
  private readonly seen = new Map<string, Seen>();
  private readonly failing = new Set<Failing>();
  private hasFeature = true;

  constructor(
    readonly name: Home.HomeName = 'memory',
    readonly hasFresh = true,
  ) {
    super();
  }

  private async whileFailing(what: Failing, fn: () => Promise<void>): Promise<void> {
    this.failing.add(what);
    await fn().finally(() => this.failing.delete(what));
  }
  private spec = (kind: string) => this.found(this.specs.get(kind), 'no_guard');
  // ---------- the rules, all of them asked ----------

  private limitsOf(kind: string): readonly LimitSpec[] {
    const { limits, watchedBy } = this.spec(kind);
    return watchedBy === 'kind' ? limits : [...limits, ...rules.ENGINE_LIMITS];
  }
  private missing(kind: string, specs: readonly LimitSpec[]): string[] {
    return rules.missingCodes(specs, this.row(kind).values, this.spec(kind).currencies?.() ?? []);
  }
  private isComplete(kind: string): boolean {
    const { values, isConfirmed } = this.row(kind);
    const currencies = this.spec(kind).currencies?.() ?? [];
    return rules.limitsComplete(this.limitsOf(kind), values, currencies, isConfirmed);
  }
  private mode(kind: string): Mode {
    const leader = this.spec(kind).follows ?? kind;
    const { family } = this.specs.get(leader) ?? this.spec(kind);
    return rules.modeInForce({
      own: this.rows.kinds[leader]?.mode ?? null,
      family: this.rows.families[`family:${family}`] ?? null,
      isAutomation: family === 'automation',
      complete: this.isComplete(kind),
    });
  }
  private check(
    kind: string,
    { facts }: Version,
    values: Home.Values,
    missing: 'skip' | { waived: readonly string[] },
    act = 'use',
  ): LimitAnswer {
    // When the kind's code throws, nothing is known of the act.
    const known = facts === 'throws' ? {} : facts;
    const list = { rev: 0, values, complete: true };
    return rules.checkFacts(this.spec(kind).limits, list, act, known, missing);
  }
  /** The engine's two limits, for a test of the AI of a kind the engine watches. */
  protected checkEngine(test: TestRow, act: string, facts: Record<string, number>): void {
    if (test.origin !== 'ai' || this.spec(test.kind).watchedBy === 'kind') return;
    const { rev, values } = this.row(test.kind);
    const list = rules.withEngineValues({ rev, values, complete: true });
    const answer = rules.checkFacts(rules.ENGINE_LIMITS, list, act, facts, { waived: [] });
    if (!answer.ok) throw refusal(answer.code);
  }
  private checkStage(test: TestRow, { b = 0, c = 0, d = 0 }: Home.Shares): void {
    this.checkEngine(test, 'test.stage', { challengersShare: b + c + d });
  }

  // ---------- list and start ----------

  protected save(kind: string, values: Home.Values, by: { rev: number; reason: string }): void {
    const row = this.row(kind);
    const faults = rules.valueFaults(this.limitsOf(kind), values);
    if (by.reason.length < 3 || faults.length > 0) throw refusal('invalid');
    if (by.rev !== row.rev) throw refusal('changed_since');
    const isRemoved = Object.keys(row.values).some((code) => !Object.hasOwn(values, code));
    if (isRemoved && this.open(kind).length > 0) throw refusal('in_test');
    const old = this.open(kind).filter(({ state }) => state === 'watching');
    const breaks = [
      ...Object.entries(row.inUse),
      ...old.map((test) => [test.subject, test.versions.a as Version] as const),
    ]
      .filter(([, version]) => !this.check(kind, version, values, 'skip').ok)
      .map(([subject, { ref }]) => ({ subject, ref }));
    if (breaks.length > 0) throw refusal('in_use_breaks', { breaks });
    row.history.push({ values, reason: by.reason });
    Object.assign(row, { values, rev: row.rev + 1, isConfirmed: true });
  }
  private setMode(key: string, mode: Mode, rev?: number): void {
    const row = this.rows.kinds[key];
    if (row && rev !== undefined && rev !== row.rev) throw refusal('changed_since');
    if (row) row.mode = mode;
    else this.rows.families[key] = mode;
    for (const [kind, { family }] of this.specs) {
      if (`family:${family}` === key) this.row(kind).mode = null;
    }
  }
  list: Home.ListGroup = {
    save: (kind, values, by) => this.tx(() => this.save(kind, structuredClone(values), by)),
    read: async (kind) => {
      const { rev, values } = structuredClone(this.row(kind));
      const missing = this.missing(kind, this.limitsOf(kind));
      return { rev, values, complete: this.isComplete(kind), missing };
    },
    mode: async (kind) => this.mode(kind),
    setMode: (key, mode, rev) => this.tx(() => this.setMode(key, mode, rev)),
    history: async (kind) => structuredClone(this.row(kind).history),
    inUse: async (kind, subject) => this.inUse(kind, subject).ref,
    putInUse: (kind, subject, version) =>
      this.tx(() => {
        this.row(kind).inUse[subject] = version;
      }),
    unregister: async (kind) => void this.specs.delete(kind),
  };

  /** A kind that confirms amounts: staff send back exactly what was shown. */
  protected checkConfirmed(test: TestRow, by: Origin, sent?: Home.Confirmation): void {
    const codes = this.missing(test.kind, this.spec(test.kind).limits);
    if (!this.spec(test.kind).confirmsMissing || codes.length === 0) return;
    const facts = Object.entries(test.versions).map(([key, version]) => [key, version.facts]);
    const now = { codes, rev: test.rev, amounts: Object.fromEntries(facts) };
    const isSame = JSON.stringify(sent?.codes) === JSON.stringify(codes);
    if (by !== 'staff' || !isSame) throw refusal('limits_missing', now);
    if (sent?.rev !== test.rev) throw refusal('changed_since', now);
  }
  private begin(id: string, by: Origin, sent?: Home.Confirmation): void {
    const test = this.test(id);
    const { kind, subject, versions } = test;
    if (test.state !== 'draft') throw refusal('wrong_state');
    if (this.open(kind, subject).length > 0) throw refusal('in_test');
    if (this.inUse(kind, subject).ref !== versions.a?.ref) throw refusal('changed_since');
    const { rev, values } = this.row(kind);
    const waived = this.missing(kind, this.spec(kind).limits);
    for (const [key, version] of Object.entries(versions)) {
      const answer = this.check(kind, version, values, key === 'a' ? 'skip' : { waived });
      if (!answer.ok) throw refusal(answer.code);
    }
    this.checkStage(test, test.stages[0] ?? {});
    const ofAi = this.open(kind).filter(({ origin }) => origin === 'ai');
    this.checkEngine(test, 'test.start', { openTests: ofAi.length + 1 });
    this.checkConfirmed(test, by, sent);
    Object.assign(test, { waived, limitsRev: rev, watchedUntil: this.clock + HOUR });
    this.enter(test, 'running');
  }
  start?: Home.StartGroup = {
    draft: (kind, subject, versions, shares, origin) =>
      this.tx(() => this.add(kind, subject, versions, { stages: [shares], origin }).id),
    replace: (id, versions) =>
      this.tx(() => {
        if (this.test(id).state !== 'draft') throw refusal('wrong_state');
        this.test(id).versions = withDropped(versions);
        this.test(id).rev++;
      }),
    start: (id, by, confirm) => this.tx(() => this.begin(id, by, confirm)),
    shares: (id, shares) =>
      this.tx(() => {
        if (this.test(id).state !== 'running') throw refusal('wrong_state');
        this.checkStage(this.test(id), shares);
        this.test(id).stages.push(shares);
      }),
  };

  // ---------- one act ----------

  /** What this process knows: read now, or up to 10 seconds ago. Null: nothing can be read now. */
  private look({ kind, subject, fresh = false }: Home.Ask): Seen | null {
    if (fresh && !this.hasFresh) throw new Error(`${this.name} has no fresh reads`);
    const key = JSON.stringify([kind, subject]);
    const old = this.seen.get(key);
    if (!fresh && old && this.clock - old.readAt <= 10_000) return old;
    if (this.failing.has('read')) return fresh ? null : (old ?? null);
    const row = structuredClone(this.row(kind));
    const test = structuredClone(this.open(kind, subject)[0] ?? null);
    const seen = { readAt: this.clock, test, isOff: this.isOff(kind), row };
    this.seen.set(key, seen);
    return seen;
  }
  protected watchedUntil = (test: TestRow) => test.watchedUntil;

  protected choose(seen: Seen, { kind, subject, unit, act, feature }: Home.Ask) {
    const { test, row } = seen;
    const refusals: Partial<Record<Key, Refused['kind']>> = {};
    const answer = rules.chooseVersion({
      open: test && {
        state: test.state as OpenState,
        winner: test.winner,
        returnWanted: test.returnWanted !== null,
        dropped: droppedOf(test),
        watchedUntil: new Date(this.watchedUntil(test)).toISOString(),
        limitsRev: test.limitsRev,
      },
      now: new Date(this.clock).toISOString(),
      readAt: new Date(seen.readAt).toISOString(),
      off: seen.isOff,
      takesPart: unit !== null && feature !== false,
      limitsRev: row.rev,
      draw: () => {
        const known = test?.units[unit ?? ''];
        return known ?? (test?.isIntakeOver ? null : drawnBy(unit ?? '', test?.stages ?? []));
      },
      check: (key) => {
        const version = test?.versions[key] ?? this.found(row.inUse[subject]);
        const missing = key === 'a' ? 'skip' : { waived: test?.waived ?? [] };
        const checked = this.check(kind, version, row.values, missing, act);
        if (!checked.ok) refusals[key] = checked.kind;
        return checked;
      },
    });
    return { ...answer, refusals };
  }
  private async answer(seen: Seen | null, ask: Home.Ask): Promise<Home.Answer> {
    if (!seen) return { give: ask.fresh ? 'none' : 'a', counts: null, why: 'paused' };
    const { give, counts, why, touch, refusals } = this.choose(seen, ask);
    const { test } = seen;
    if (test && ask.unit !== null && counts !== null) await this.note(test.id, ask.unit, counts);
    const kind = touch && refusals[touch.key];
    if (test && kind) await this.report(test.id, touch, kind).catch(() => undefined);
    return { give, counts, why };
  }
  protected note(id: string, unit: string, key: Key): Promise<unknown> {
    return this.tx(() => {
      this.test(id).units[unit] ??= key;
    });
  }
  private report(id: string, { key, code }: { key: Key; code: string }, kind: Refused['kind']) {
    return this.tx(() => {
      if (this.failing.has('report')) throw new Error('a touch cannot be reported');
      const test = this.test(id);
      const { state, winner, touches } = test;
      const row = touches.find((one) => one.version === key && one.code === code);
      if (row) row.count++;
      else touches.push({ version: key, code, count: 1 });
      const { watchedBy = 'engine' } = this.spec(test.kind);
      const now = { state: state as OpenState, winner, watchedBy, dropped: droppedOf(test) };
      const effect = rules.touchEffect(now, key, kind);
      if (effect === 'drop') this.drop(test, key, code);
      if (effect === 'return') test.returnWanted = code;
    });
  }
  arm?: Home.ArmGroup = {
    ask: async (ask) => this.answer(this.look(ask), ask),
    askTogether: async (asks) => {
      const read = asks.map((ask) => [this.look(ask), ask] as const);
      return Promise.all(read.map(([seen, ask]) => this.answer(seen, ask)));
    },
    unitFor: async (id, version) => {
      const { stages } = this.test(id);
      if (!stages.at(-1)?.[version]) throw new Error(`nobody is drawn into ${version}`);
      let unit = newId();
      while (drawnBy(unit, stages) !== version) unit = newId();
      return unit;
    },
    noted: async (id, unit) => [this.test(id).units[unit] ?? []].flat(),
    switchOff: async (scope, off) => {
      const key = typeof scope === 'string' ? scope : scope.kind;
      if (off) this.off.add(key);
      else this.off.delete(key);
    },
    endIntake: async (id) => {
      this.test(id).isIntakeOver = true;
    },
    unreadable: (fn) => this.whileFailing('read', fn),
    touches: async (id) => structuredClone(this.test(id).touches),
    reportFails: (fn) => this.whileFailing('report', fn),
  };

  // ---------- into use, and back ----------

  protected mayApply(input: Parameters<typeof rules.applyRefusal>[0]): void {
    const code = rules.applyRefusal(input);
    if (code !== null) throw refusal(code);
  }
  protected isWithStaff = (test: TestRow) => test.state === 'waits';
  private put({ id, kind, subject, version, by }: Put): string {
    const test = id === undefined ? null : this.test(id);
    const key = typeof version === 'string' ? version : null;
    const row = this.row(kind);
    if (test && test.state !== 'running' && test.state !== 'waits') throw refusal('wrong_state');
    if (test && by !== 'staff' && this.isWithStaff(test)) throw refusal('wrong_state');
    if (!test && this.open(kind, subject).length > 0) throw refusal('in_test');
    if (test && key && droppedOf(test).includes(key)) throw refusal('version_dropped');
    const [mode, complete] = [this.mode(kind), this.isComplete(kind)];
    const verdict = test?.verdict ?? null;
    this.mayApply({ by, mode, complete, version: key, verdict, measure: 'share' });
    const before = this.inUse(kind, subject);
    if (test && before.ref !== test.versions.a?.ref) throw refusal('changed_since');
    const { ref, facts } = this.found(key ? test?.versions[key] : (version as Version));
    const after = { ref, facts };
    const waived = test?.waived ?? this.missing(kind, this.spec(kind).limits);
    const answer = this.check(kind, after, row.values, { waived });
    if (!answer.ok) throw refusal(answer.code);

    this.use('apply', kind, subject, after);
    const record = { id: newId(), testId: id ?? null, kind, subject, by, before, after };
    this.writeRecord(record);
    this.wrote();
    if (test && key) {
      Object.assign(test, { winner: key, verdict: null });
      test.stages.push({ a: 1_000, [key]: 9_000 });
      this.enter(test, 'watching');
      this.wrote();
    }
    return record.id;
  }
  /** Puts back what was in use before, unless something else is in use by now: then staff are told. */
  protected goBack(record: ApplyRow): boolean {
    const { kind, subject, before, after } = record;
    const isSame = this.inUse(kind, subject).ref === after.ref;
    if (isSame) this.use('undo', kind, subject, before);
    Object.assign(record, isSame ? { undone: true } : { isUndoRefused: true });
    return isSame;
  }
  /** Ends an open test; a winner in use goes back if it can. */
  private stop(test: TestRow, code: string): void {
    if (this.open().every(({ id }) => id !== test.id)) throw refusal('wrong_state');
    if (test.state === 'watching') this.goBack(this.recordOf(test));
    this.end(test, 'stopped', code);
  }
  private undo(applyId: string): Home.Refusal | null {
    const record = this.found(this.rows.applies.find(({ id }) => id === applyId));
    const { kind, subject, testId } = record;
    if (record.undone) throw refusal('wrong_state');
    const test = this.open(kind, subject)[0];
    if (test && test.id !== testId) throw refusal('in_test');
    if (!this.goBack(record)) return refusal('changed_since');
    if (test) this.end(test, 'returned');
    return null;
  }
  apply?: Home.ApplyGroup = {
    apply: (input) => this.tx(() => this.put(input)),
    undo: async (applyId) => {
      // Refused after the note for staff was written, so that the note stays.
      const refused = await this.tx(() => this.undo(applyId));
      if (refused) throw refused;
    },
    stop: (id) => this.tx(() => this.stop(this.test(id), 'staff')),
    verdict: async (id, verdict) => {
      this.test(id).verdict = verdict;
    },
    decide: (id, use) =>
      this.tx(() => {
        const test = this.test(id);
        const { state, kind, subject } = test;
        if (state !== 'waits') throw refusal('wrong_state');
        if (use === 'keep') this.end(test, 'declined');
        else this.put({ id, kind, subject, version: use, by: 'staff' });
      }),
    calls: async (kind) => structuredClone(this.row(kind).calls),
    records: async (kind, subject) =>
      this.rows.applies
        .filter((record) => record.kind === kind && record.subject === subject)
        .map(({ id, after, by, undone }) => ({ id, ref: after.ref, by, undone })),
    killedAfterFirstWrite: (fn) => this.killed('write', fn),
    killedAfterFirstCommit: (fn) => this.killed('commit', fn),
    told: async () => [
      ...this.rows.applies
        .filter(({ isUndoRefused }) => isUndoRefused)
        .map(({ kind, subject }) => ({ what: 'undo_refused' as const, kind, subject })),
      ...Object.values(this.rows.tests)
        .filter(({ warned }) => warned !== null)
        .map(({ kind, subject }) => ({ what: 'worse' as const, kind, subject })),
    ],
  };

  // ---------- the clock ----------

  protected offMs = (test: TestRow) => test.offMs;

  /** One move of a watched test; no story tells the moves of one that runs or waits. */
  private move(test: TestRow & { state: OpenState }): void {
    const { kind, subject, state, winner, returnWanted } = test;
    test.watchedUntil = this.clock + HOUR;
    if (!this.hasFeature) this.stop(test, 'feature_off');
    if (!this.hasFeature || state !== 'watching') return;
    if (returnWanted === null && this.failing.has('figures')) throw new Error('no figures');
    const { by } = this.recordOf(test);
    const move = rules.nextMove({
      ...{ state, returnCode: returnWanted, verdict: test.verdict, dropped: droppedOf(test) },
      ...{ mode: this.mode(kind), limitsComplete: this.isComplete(kind), off: this.isOff(kind) },
      applied: winner ? { by: by === 'watch' ? 'ai' : by, winner } : null,
      // The arithmetic of `most` limits has its own cases in the package; no story tells it.
      refusals: [],
      now: new Date(this.clock).toISOString(),
      since: new Date(test.since).toISOString(),
      offMs: this.offMs(test),
    });
    if (move.do === 'warn') test.warned = move.code;
    if (move.do === 'return' && this.goBack(this.recordOf(test))) {
      this.end(test, 'returned', move.code);
    }
    if (move.do === 'end') {
      if (move.as === 'applied') {
        this.row(kind).calls.push({ what: 'finish', subject, ref: this.inUse(kind, subject).ref });
      }
      this.end(test, move.as);
    }
  }
  watch?: Home.WatchGroup = {
    tick: async () => {
      const errors: unknown[] = [];
      for (const { id } of this.open()) {
        const step = this.tx(() =>
          this.open()
            .filter((test) => test.id === id)
            .map((test) => this.move(test)),
        );
        await step.catch((error) => errors.push(error));
      }
      if (errors.length > 0) throw errors[0];
    },
    figuresFail: (fn) => this.whileFailing('figures', fn),
    loseFeature: async () => {
      this.hasFeature = false;
    },
  };

  // ---------- the members of every home that ask a rule ----------

  async kind(spec: Home.KindSpec): Promise<string> {
    const kind = `memory.kind_${Object.keys(this.rows.kinds).length + 1}`;
    this.specs.set(kind, spec);
    const row = { mode: null, values: {}, rev: 0, isConfirmed: false, history: [], calls: [] };
    this.rows.kinds[kind] = { ...row, inUse: { ...spec.inUse } };
    if (spec.complete) {
      const values = this.missing(kind, this.limitsOf(kind)).map((path) => {
        const limit = this.limitsOf(kind).find(({ code }) => code === path.split(':')[0]);
        return [path, limit && 'staff' in limit.value ? limit.value.suggested : null];
      });
      const by = { rev: 0, reason: 'the suggested values' };
      await this.list.save?.(kind, Object.fromEntries(values), by);
    }
    return kind;
  }
  async recheck(): Promise<void> {
    for (const { id, kind, waived, versions, limitsRev } of this.open()) {
      const { rev, values } = this.row(kind);
      if (rev === limitsRev) continue;
      for (const [name, version] of Object.entries(versions)) {
        const key = name as Key;
        const answer = this.check(kind, version, values, key === 'a' ? 'skip' : { waived });
        if (answer.ok || key === 'a' || version.dropped !== null) continue;
        await this.tx(() => {
          const test = this.test(id);
          if (test.state !== 'watching') this.drop(test, key, answer.code);
          else if (test.winner === key) test.returnWanted = answer.code;
        });
      }
      await this.tx(() => {
        this.test(id).limitsRev = rev;
      });
    }
  }
}
