// The rows of the home in memory: its clock, its transactions, which a story can kill, and the members that write or
// read a row past every rule.
import { newId } from '@erp/db/id';
import type { Key, Mode, Origin, Verdict } from '@erp/experiment-rules';
import type * as Home from './home.ts';

type Version = Home.Version;

export interface TestRow extends Omit<Home.TestRead, 'versions' | 'stages' | 'returnWanted'> {
  id: string;
  kind: string;
  subject: string;
  origin: Origin;
  /** Which draft it is: `replace` makes another one. */
  rev: number;
  versions: Partial<Record<Key, Version & { dropped: string | null }>>;
  stages: Home.Shares[];
  returnWanted: string | null;
  warned: string | null;
  watchedUntil: number;
  isIntakeOver: boolean;
  /** When the present state began, and how long it was switched off since. */
  since: number;
  offMs: number;
  verdict: Verdict | null;
  units: Record<string, Key>;
  touches: { version: Key; code: string; count: number }[];
  events: Home.TestEvent[];
}
export interface ApplyRow {
  id: string;
  testId: string | null;
  kind: string;
  subject: string;
  by: Origin;
  before: Version;
  after: Version;
  undone: boolean;
  isUndoRefused: boolean;
}
export interface KindRow {
  mode: Mode | null;
  values: Home.Values;
  rev: number;
  isConfirmed: boolean;
  history: { values: Home.Values; reason: string }[];
  inUse: Record<string, Version>;
  calls: Call[];
}
type Call = Awaited<ReturnType<Home.ApplyGroup['calls']>>[number];

export type OpenState = Home.PlaceOptions['state'];
export const HOUR = 3_600_000;

export const refusal = (code: string, more: Partial<Home.Refusal> = {}): Home.Refusal =>
  Object.assign(new Error(code), { code, ...more });

export const withDropped = (versions: Home.Versions): TestRow['versions'] =>
  Object.fromEntries(Object.entries(versions).map(([key, v]) => [key, { ...v, dropped: null }]));

export class MemoryRows {
  protected rows = {
    kinds: {} as Record<string, KindRow>,
    families: {} as Record<string, Mode>,
    tests: {} as Record<string, TestRow>,
    applies: [] as ApplyRow[],
  };
  protected readonly off = new Set<string>();
  protected clock = Date.parse('2027-01-04T09:00:00Z');
  private queue: Promise<unknown> = Promise.resolve();
  private killAt: 'write' | 'commit' | null = null;
  private isDead = false;
  private hasWritten = false;

  /** Runs `work` after every earlier transaction. When it throws, nothing of it stays. */
  protected tx<T>(work: () => T): Promise<T> {
    const run = this.queue.then(() => {
      if (this.isDead) throw new Error('killed');
      const before = structuredClone(this.rows);
      this.hasWritten = false;
      try {
        const result = work();
        if (this.killAt !== 'commit' || !this.hasWritten) return result;
      } catch (error) {
        this.rows = before;
        throw error;
      }
      return this.die();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
  /** After each write of a transaction that a story kills. */
  protected wrote(): void {
    this.hasWritten = true;
    if (this.killAt === 'write') this.die();
  }
  private die(): never {
    this.isDead = true;
    throw new Error('killed');
  }
  /** The process dies in `fn` at its first write, or when the first transaction that wrote was committed. */
  protected async killed(at: 'write' | 'commit', fn: () => Promise<unknown>): Promise<void> {
    this.killAt = at;
    await fn().catch(() => undefined);
    const { isDead } = this;
    [this.killAt, this.isDead] = [null, false];
    if (!isDead) throw new Error('nothing was written, so nothing was killed');
  }
  protected found<T>(row: T | undefined, code = 'invalid'): T {
    if (row === undefined) throw refusal(code);
    return row;
  }
  protected row = (kind: string) => this.found(this.rows.kinds[kind], 'no_guard');
  protected test = (id: string) => this.found(this.rows.tests[id]);
  protected inUse = (kind: string, subject: string) => this.found(this.row(kind).inUse[subject]);
  protected open(kind?: string, subject?: string): (TestRow & { state: OpenState })[] {
    return Object.values(this.rows.tests).filter(
      (test): test is TestRow & { state: OpenState } =>
        test.state !== 'draft' &&
        test.state !== 'ended' &&
        (kind ?? test.kind) === test.kind &&
        (subject ?? test.subject) === test.subject,
    );
  }
  protected isOff = (kind: string) => ['all', 'tenant', kind].some((scope) => this.off.has(scope));

  // ---------- writes ----------

  /** The share of a dropped version goes to `a` in a new stage. */
  protected drop(test: TestRow, key: Key, code: string): void {
    const last = test.stages.at(-1) ?? {};
    Object.assign(test.versions[key] ?? {}, { dropped: code });
    test.stages.push({ ...last, a: (last.a ?? 0) + (last[key] ?? 0), [key]: 0 });
    test.events.push({ what: 'dropped', version: key });
  }
  /** The kind's own `apply` or `undo`. */
  protected use(what: 'apply' | 'undo', kind: string, subject: string, version: Version): void {
    this.row(kind).inUse[subject] = version;
    this.row(kind).calls.push({ what, subject, ref: version.ref });
    this.wrote();
  }
  protected end(test: TestRow, outcome: string, code: string | null = null): void {
    Object.assign(test, { outcome, code });
    this.enter(test, 'ended');
    test.events.push({ what: 'ended', version: null });
    this.wrote();
  }
  protected recordOf = (test: TestRow) =>
    this.found(this.rows.applies.find(({ testId }) => testId === test.id));

  // ---------- the members of every home that ask no rule ----------

  now = () => this.clock;
  async pass(ms: number): Promise<void> {
    this.clock += ms;
    for (const test of this.open()) if (this.isOff(test.kind)) test.offMs += ms;
  }
  protected enter(test: TestRow, state: Home.State): void {
    Object.assign(test, { state, since: this.clock, offMs: 0 });
  }
  protected add(kind: string, subject: string, versions: Home.Versions, more: Partial<TestRow>) {
    const test: TestRow = {
      ...{ id: newId(), kind, subject, origin: 'staff', state: 'draft', stages: [], waived: [] },
      ...{ rev: 1 },
      ...{ winner: null, outcome: null, code: null, returnWanted: null, warned: null },
      ...{ since: this.clock, offMs: 0, watchedUntil: this.clock + HOUR, isIntakeOver: false },
      ...{ limitsRev: this.row(kind).rev, verdict: null, units: {}, touches: [], events: [] },
      versions: withDropped(versions),
      ...more,
    };
    this.rows.tests[test.id] = test;
    return test;
  }
  protected writeRecord(record: Omit<ApplyRow, 'undone' | 'isUndoRefused'>): void {
    this.rows.applies.push({ ...record, undone: false, isUndoRefused: false });
  }
  place(kind: string, subject: string, versions: Home.Versions, options: Home.PlaceOptions) {
    const { state, winner = null, origin = 'staff', silent = false, waived = [] } = options;
    const others = Object.keys(versions).length - 1;
    const part = Math.floor(10_000 / (others + 1));
    const even = Object.fromEntries(Object.keys(versions).map((key) => [key, part]));
    even.a = 10_000 - others * part;
    const usual = state === 'watching' && winner ? { a: 1_000, [winner]: 9_000 } : even;
    return this.tx(() => {
      const stages = [options.shares ?? usual];
      const test = this.add(kind, subject, versions, { state, winner, origin, waived, stages });
      if (silent) test.watchedUntil = this.clock - 1;
      if (state === 'watching' && winner) {
        const { a: before, [winner]: after = before } = versions;
        this.row(kind).inUse[subject] = after;
        const record = { id: newId(), testId: test.id, kind, subject, by: origin, before, after };
        this.writeRecord(record);
      }
      return test.id;
    });
  }
  endPlaced = (id: string) =>
    this.tx(() => void Object.assign(this.test(id), { state: 'ended', outcome: 'stopped' }));
  private async confirmedUntil(id: string, at: number): Promise<void> {
    this.test(id).watchedUntil = at;
  }
  confirm = (id: string) => this.confirmedUntil(id, this.clock + HOUR);
  silence = (id: string) => this.confirmedUntil(id, this.clock - 1);
  async read(id: string): Promise<Home.TestRead> {
    const test = structuredClone(this.test(id));
    return { ...test, returnWanted: test.returnWanted !== null };
  }
  events = async (id: string) => structuredClone(this.test(id).events);
}
