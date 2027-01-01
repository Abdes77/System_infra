// The homes in a database as the stories of the guard see them (track TAB3): what both share, and the
// home of the platform. They have the base members and the groups `list` and `start`, over the
// functions of src/experiments, and `recheck`, the step of their tick; the home of a tenant is
// tenant-guard-home.ts. What a story puts into
// a state directly is written by SQL as the owner of the tables, past every rule. The group `arm` is
// here as far as both homes have it; its faults need a test file that wires faulty-db.ts. The group
// `apply` is here for a home that says how it moves (`ApplyMoves`); what is in use are rows of
// apply-kinds.ts. The group `watch` is here for a home that says how it ticks (`WatchMoves`).
import { authDb, platformApi, type SqlRunner, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Key, Origin, Verdict } from '@erp/experiment-rules';
import {
  type Draw,
  drawArm,
  type Json,
  type Stage,
  type TestInput,
  type TestVersion,
  type VersionKey,
} from '@erp/experiments';
import {
  type ApplyFns,
  armFor,
  type By,
  type Confirm,
  defineTestKind,
  ExperimentError,
  forgetOpenTests,
  type TestRow,
  testKind,
} from '@erp/server/experiments';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import {
  changePlatformTest,
  platformUnits,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { platformApplies } from '../../src/experiments/applies.ts';
import {
  applyVersion,
  createPlatformTest,
  declineWinner,
  limitHistory,
  listKinds,
  policyIn,
  readPlatformTest,
  registerPlatformApply,
  replacePlatformDraft,
  saveLimits,
  setMode,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
  undoApply,
} from '../../src/experiments/index.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { returnsStep } from '../../src/experiments/steps/returns.ts';
import { watchStep } from '../../src/experiments/steps/watch.ts';
import { setVerdictsForTests } from '../../src/experiments/verdict.ts';
import { type Call, dyingAfter, forgetThings, putThing, swapFns, thingsOf } from './apply-kinds.ts';
import type * as Home from './guard/home.ts';
import { deleteTests } from './platform-home.ts';
import { goal, testInput } from './stories/input.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KEYS: readonly Key[] = ['a', 'b', 'c', 'd'];

/** What the code of a kind knows of its things. */
interface Things {
  /** By ref. */
  facts: Map<string, Home.Version['facts']>;
  /** What it was asked when versions were put into use and taken back. */
  calls: Call[];
}

/** How a home puts versions into use, for the group `apply`; the clock is the home's. */
export interface ApplyMoves {
  register(kind: string, fns: ApplyFns<SqlRunner>): void;
  unregister(kind: string): void;
  apply(
    input: {
      kind: string;
      subject: string;
      testId: string | null;
      version: VersionKey | TestVersion;
      reason: string;
      rev?: number;
    },
    by: By,
    now: Date,
  ): Promise<{ applyId: string }>;
  undo(applyId: string, reason: string, by: By, now: Date): Promise<'done' | 'changed_since'>;
  stop(id: string, by: By, now: Date): Promise<void>;
  decline(id: string, by: By, now: Date, rev: number): Promise<void>;
  /** What the server says of its tests from now on; answers the undo. */
  useVerdicts(verdictOf: (id: string) => Verdict | null): () => void;
  records(
    kind: string,
    subject: string,
  ): Promise<readonly { id: string; ref: string; by: Origin; undone: boolean }[]>;
  /** The records whose undo was refused and not made since. */
  refused(kinds: readonly string[]): Promise<readonly { kind: string; subject: string }[]>;
  /** The things whose winner staff are warned about; a home without the group `watch` has none. */
  warned?(kinds: readonly string[]): Promise<readonly { kind: string; subject: string }[]>;
  /** The process dies in `fn` after its first write, or once the first transaction that wrote is in. */
  killed(at: 'write' | 'commit', fn: () => Promise<unknown>): Promise<void>;
}

/** How a home watches its tests, for the group `watch`; the clock is the home's. */
export type WatchMoves = Pick<Home.WatchGroup, 'tick' | 'loseFeature'>;

const asOwner = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const contentOf = (ref: string): Json => ({ words: ref });

interface Shown {
  codes: string[];
  rev: number;
  amounts: Partial<Record<Key, { lowMinor: number; highMinor: number; currency: string }>>;
}

/** A refusal with a `detail` as the stories know it: `breaks`, or what staff have to confirm. */
function asRefusal(error: unknown): never {
  if (!(error instanceof ExperimentError) || !error.detail) throw error;
  if (error.code === 'in_use_breaks') {
    const found = error.detail as { subject: string; ref: string }[];
    throw Object.assign(error, { breaks: found.map(({ subject, ref }) => ({ subject, ref })) });
  }
  if (!['limits_missing', 'changed_since'].includes(error.code)) throw error;
  const { codes, rev, amounts } = error.detail as unknown as Shown;
  // The kinds of the stories have one price, which is the lowest and the highest amount.
  const shown = Object.entries(amounts).map(([key, { lowMinor, currency }]) => [
    key,
    { price: lowMinor, currency },
  ]);
  throw Object.assign(error, { codes, rev, amounts: Object.fromEntries(shown) });
}

/** The store calls the end of a test by what somebody did to it. */
export const storyEvent = (event: string): string =>
  ['stopped', 'returned', 'finished', 'declined'].includes(event) ? 'ended' : event;

/** A record of what was put into use, for a placed test whose winner is watched. */
export interface PlacedRecord {
  testId: string;
  kind: string;
  subject: string;
  version: Key;
  before: Json;
  after: Json;
  by: Origin;
  staffId: string | null;
  at: string;
}

/** A home whose tests are rows; the kinds and the staff's list are the same for both. */
export abstract class StoredGuardHome implements Home.GuardHome {
  abstract readonly name: Exclude<Home.HomeName, 'memory'>;
  /** The database of the tests, where the things in use are too. */
  protected readonly target: TestTenant['target'] = 'platform';
  /** `armFor` takes `fresh`; a tenant's own things are asked without it. */
  readonly hasFresh: boolean = true;
  protected readonly db = authDb('admin');
  protected readonly staffId = newId();
  private readonly by: By = { origin: 'staff', staffId: this.staffId };
  protected readonly kinds = new Map<string, Things>();
  protected readonly tests: string[] = [];
  private passed = 0;

  /** The moves of the store of this home. */
  protected abstract create(input: TestInput, by: By): Promise<string>;
  protected abstract rewrite(id: string, rev: number, input: TestInput): Promise<unknown>;
  protected abstract begin(id: string, by: By, confirm: Confirm, now: Date): Promise<void>;
  protected abstract grow(id: string, shares: Stage['shares'], by: By, now: Date): Promise<unknown>;
  protected abstract stored(id: string): Promise<TestRow | null>;
  abstract events(id: string): Promise<readonly Home.TestEvent[]>;
  /** Rows written past every rule. */
  protected abstract plant(over: Partial<TestRow>): Promise<string>;
  protected abstract change(id: string, over: Partial<TestRow>): Promise<unknown>;
  protected abstract record(record: PlacedRecord): Promise<unknown>;
  /** Takes the tests of this home away again. */
  protected abstract forget(): Promise<void>;

  now = () => Date.now() + this.passed;
  protected at = (after = 0) => new Date(this.now() + after).toISOString();
  async pass(ms: number): Promise<void> {
    this.passed += ms;
  }

  /** Null: the home has no group `apply`. */
  protected applyMoves(): ApplyMoves | null {
    return null;
  }

  /** Null: the home has no group `watch`. */
  protected watchMoves(): WatchMoves | null {
    return null;
  }

  private things(kind: string): Things {
    const things = this.kinds.get(kind);
    if (!things) throw new Error(`the kind ${kind} is not of this home`);
    return things;
  }
  private know({ facts }: Things, { ref, facts: known }: Home.Version): void {
    facts.set(ref, known);
  }

  async kind(spec: Home.KindSpec): Promise<string> {
    const key = `guard.${newId().replaceAll('-', '')}`;
    const things: Things = { facts: new Map(), calls: [] };
    const { follows, currencies } = spec;
    defineTestKind({
      key,
      family: spec.family,
      scope: this.name,
      delivery: 'drawn',
      watchedBy: spec.watchedBy ?? 'engine',
      ...(follows === undefined ? {} : { follows }),
      confirmsMissing: spec.confirmsMissing ?? false,
      acts: ['use'],
      limits: spec.limits,
      goals: () => [goal('booked_14d')],
      minDays: 14,
      maxDays: 60,
      current: async (_read, subject) => {
        const ref = (await thingsOf(key, this.target)).get(subject);
        return ref === undefined ? null : { ref, content: contentOf(ref) };
      },
      facts: async (_read, { ref }) => {
        const facts = things.facts.get(ref);
        if (facts === undefined || facts === 'throws') throw new Error(`no facts of ${ref}`);
        return facts;
      },
      amounts: async (_read, { ref }) => {
        const { price, currency } = things.facts.get(ref) as { price: number; currency: string };
        return { lowMinor: price, highMinor: price, currency };
      },
      subjects: async () => [...(await thingsOf(key, this.target)).keys()],
      ...(currencies ? { currencies: async () => [...currencies()] } : {}),
    });
    this.kinds.set(key, things);
    this.applyMoves()?.register(key, swapFns(key, things.calls));
    // Before anything is in use, because the story says what is in use whatever the list says of it.
    if (spec.complete) {
      const [row] = (await listKinds(this.db)).filter(({ kind }) => kind === key);
      await this.save(key, row?.suggested ?? {}, { rev: 0, reason: 'the suggested values' });
    }
    for (const [subject, version] of Object.entries(spec.inUse)) {
      this.know(things, version);
      await putThing(key, subject, version.ref, this.target);
    }
    return key;
  }

  async place(
    kind: string,
    subject: string,
    versions: Home.Versions,
    options: Home.PlaceOptions,
  ): Promise<string> {
    const { state, winner = null, origin = 'staff', silent = false, waived = [] } = options;
    const things = this.things(kind);
    const keys = KEYS.filter((key) => versions[key]);
    const part = Math.floor(10_000 / keys.length);
    const even = keys.map((key, i) => [key, i ? part : 10_000 - (keys.length - 1) * part]);
    const usual = keys.map((key) => [key, key === 'a' ? 1_000 : key === winner ? 9_000 : 0]);
    const given = keys.map((key) => [key, options.shares?.[key] ?? 0]);
    const isWatched = state === 'watching' && winner !== null;
    const shares = Object.fromEntries(options.shares ? given : isWatched ? usual : even);
    for (const key of keys) this.know(things, versions[key] as Home.Version);
    const { limitsRev } = await this.rowOf(kind);
    const now = this.at();
    const id = await this.plant({
      kind,
      subject,
      state,
      winner,
      waived,
      limitsRev,
      watchedBy: this.watchedBy(kind),
      versions: keys.map((key) => {
        const { ref } = versions[key] as Home.Version;
        return { key, ref, content: contentOf(ref), droppedAt: null, dropCode: null };
      }),
      stages: [{ no: 1, from: now, shares }],
      // A test is written down by staff, a kind or the AI; the watch only looks after it.
      origin: origin === 'watch' ? 'kind' : origin,
      staffId: origin === 'staff' ? this.staffId : null,
      startedAt: now,
      intakeUntil: this.at(60 * DAY),
      watchFrom: isWatched ? now : null,
      watchedUntil: this.at(silent ? -1 : HOUR),
    });
    this.tests.push(id);
    if (isWatched) {
      const { a: before, [winner]: after = before } = versions;
      await putThing(kind, subject, after.ref, this.target);
      const use = (ref: string) => ({ ref, content: contentOf(ref) });
      await this.record({
        testId: id,
        kind,
        subject,
        version: winner,
        before: use(before.ref),
        after: use(after.ref),
        by: origin,
        staffId: origin === 'staff' ? this.staffId : null,
        at: this.at(),
      });
    }
    return id;
  }
  endPlaced = async (id: string) =>
    void (await this.change(id, { state: 'ended', outcome: 'stopped', endedAt: this.at() }));
  confirm = async (id: string) => void (await this.change(id, { watchedUntil: this.at(HOUR) }));
  silence = async (id: string) => void (await this.change(id, { watchedUntil: this.at(-1) }));
  /** The step of the tick of this home, over the tests of its own kinds. */
  abstract recheck(): Promise<void>;

  async read(id: string): Promise<Home.TestRead> {
    const row = await this.testOf(id);
    return {
      state: row.state,
      winner: row.winner,
      outcome: row.outcome,
      code: row.outcomeCode,
      versions: Object.fromEntries(
        row.versions.map(({ key, ref, dropCode }) => [key, { ref, dropped: dropCode }]),
      ),
      stages: row.stages.map(({ shares }) => shares),
      limitsRev: row.limitsRev ?? 0,
      returnWanted: row.returnWanted !== null,
      waived: row.waived,
    };
  }
  private async testOf(id: string): Promise<TestRow> {
    const row = await this.stored(id);
    if (!row) throw new Error(`no test ${id}`);
    return row;
  }

  private async rowOf(kind: string) {
    const row = (await listKinds(this.db)).find((one) => one.kind === kind);
    if (!row) throw new Error(`no kind ${kind}`);
    return row;
  }
  private watchedBy = (kind: string) => {
    const found = testKind(kind);
    if (!found) throw new Error(`no kind ${kind}`);
    return found.watchedBy;
  };
  /** The stories save a whole list: what it does not name any more is removed. */
  private async save(
    kind: string,
    values: Home.Values,
    { rev, reason }: { rev: number; reason: string },
  ): Promise<void> {
    const removed = Object.keys((await this.rowOf(kind)).values).filter(
      (code) => !Object.hasOwn(values, code),
    );
    const changes = { ...Object.fromEntries(removed.map((code) => [code, null])), ...values };
    const input = { kind, values: changes, expectedRev: rev, reason };
    await this.db.transaction((tx) => saveLimits(tx, input, this.by)).catch(asRefusal);
  }
  list: Home.ListGroup = {
    save: (kind, values, by) => this.save(kind, values, by),
    read: async (kind) => {
      const { own, values, complete, missing } = await this.rowOf(kind);
      return { rev: own.rev, values, complete, missing };
    },
    mode: async (kind) => (await this.db.transaction((tx) => policyIn(tx, kind, 'share'))).mode,
    setMode: async (target, mode, rev) => {
      await this.db.transaction(async (tx) => {
        const [row] = await tx.query<{ rev: number }>(
          'select rev from platform.experiment_kinds where kind = $1',
          [target],
        );
        await setMode(tx, { target, mode, expectedRev: rev ?? row?.rev ?? 0 }, this.by);
      });
    },
    history: async (kind) =>
      (await limitHistory(this.db, kind, { limit: 100 })).map(({ limits, reason }) => ({
        values: limits,
        reason,
      })),
    inUse: async (kind, subject) => {
      const ref = (await thingsOf(kind, this.target)).get(subject);
      if (ref === undefined) throw new Error(`nothing is in use for ${subject}`);
      return ref;
    },
    putInUse: async (kind, subject, version) => {
      this.know(this.things(kind), version);
      await putThing(kind, subject, version.ref, this.target);
    },
    unregister: async (kind) => void removeTestKindForTests(kind),
  };

  private byOf = (origin: Origin): By => (origin === 'staff' ? this.by : { origin });
  /** The versions as a test holds them. The kind knows their facts from now on. */
  private versionsOf(kind: string, versions: Home.Versions): TestInput['versions'] {
    return KEYS.flatMap((key) => {
      const version = versions[key];
      if (!version) return [];
      this.know(this.things(kind), version);
      return { ref: version.ref, content: contentOf(version.ref) };
    });
  }
  start: Home.StartGroup = {
    draft: async (kind, subject, versions, shares, origin) => {
      const input = { subject, versions: this.versionsOf(kind, versions), shares };
      const id = await this.create(testInput(kind, input), this.byOf(origin));
      this.tests.push(id);
      return id;
    },
    replace: async (id, versions) => {
      const { kind, subject, rev, stages } = await this.testOf(id);
      const { shares = {} } = stages[0] ?? {};
      const input = { subject, versions: this.versionsOf(kind, versions), shares };
      await this.rewrite(id, rev, testInput(kind, input));
    },
    start: async (id, by, confirm) => {
      const { rev } = await this.testOf(id);
      const sent = confirm ? { codes: confirm.codes, rev: confirm.rev } : { codes: [], rev };
      await this.begin(id, this.byOf(by), sent, new Date(this.now())).catch(asRefusal);
    },
    shares: async (id, shares, by) => {
      await this.grow(id, shares, this.byOf(by), new Date(this.now()));
    },
  };

  private isAllOff = false;
  /**
   * The clock of this home is the one of all that a process keeps. The switch `all` is a word of this
   * home and never a row: it would switch off the files that run beside this one. Set again, the
   * process has read nothing.
   */
  protected readonly setSeam = () =>
    policySeamForTests({
      clock: this.now,
      off: async (kind, tenantId) =>
        this.isAllOff || (await platformApi().experiment_off(kind, tenantId)),
    });
  private readonly undoSeam = this.setSeam();

  protected abstract ask(ask: Home.Ask): Promise<Home.Answer>;
  protected abstract unitsOf(id: string): Promise<readonly Record<string, unknown>[]>;
  protected abstract switchTenant(off: boolean): Promise<void>;
  /** Notes a unit past every rule. */
  protected abstract plantUnit(id: string, unit: string, draw: Draw): Promise<unknown>;
  protected async putSwitch(scope: string, off: boolean, tenantId: string | null = null) {
    await asOwner(
      `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
       values ($1, $2::uuid, $3, 'a story says so', $4::uuid)
       on conflict (scope) do update set off = excluded.off`,
      [scope, tenantId, off, this.staffId],
    );
  }
  arm: Home.ArmGroup = {
    ask: (ask) => this.ask(ask),
    // The list of tests an ask has read is its own until it ends, as that of a process is.
    askTogether: (asks) => Promise.all(asks.map((ask) => this.ask(ask))),
    unitFor: async (id, version) => {
      const test = await this.testOf(id);
      if (!test.stages.at(-1)?.shares[version]) throw new Error(`nobody is drawn into ${version}`);
      let unit = `visitor:${newId()}`;
      while (drawArm(test, unit).version !== version) unit = `visitor:${newId()}`;
      // Such a test draws nobody any more: who has a version in it came while it ran.
      if (test.state === 'waits') await this.plantUnit(id, unit, drawArm(test, unit));
      return unit;
    },
    noted: async (id, unit) =>
      (await this.unitsOf(id)).filter((row) => row.unit === unit).map((row) => row.version as Key),
    switchOff: async (scope, off) => {
      if (scope === 'all') this.isAllOff = off;
      else if (scope === 'tenant') await this.switchTenant(off);
      else await this.putSwitch(`kind:${scope.kind}`, off);
    },
    // In the past also for the clock of the database, which a story cannot move.
    endIntake: async (id) =>
      void (await this.change(id, { intakeUntil: new Date(Date.now() - 1).toISOString() })),
    unreadable: async (fn) => {
      dbFaults.unreadable = 'fails';
      await fn().finally(() => {
        dbFaults.unreadable = false;
      });
    },
    touches: async (id) => {
      const rows = await asOwner(
        `select version, code, sum(count)::int as count from platform.experiment_touches
          where test_id = $1::uuid group by version, code order by version, code`,
        [id],
      );
      return rows as unknown as { version: Key; code: string; count: number }[];
    },
    reportFails: async (fn) => {
      dbFaults.touch = async () => {
        throw new Error('a touch cannot be reported');
      };
      await fn().finally(() => {
        dbFaults.touch = null;
      });
    },
  };

  private readonly verdicts = new Map<string, Verdict>();
  private undoVerdicts = () => {};
  private haveFiguresFailed = false;
  /** Each name of a story is one staff member. */
  private readonly staff = new Map<string, string>();
  private staffNamed(name: Home.Staff): By {
    const staffId = this.staff.get(name) ?? newId();
    this.staff.set(name, staffId);
    return { origin: 'staff', staffId };
  }
  private group: Home.ApplyGroup | undefined;
  get apply(): Home.ApplyGroup | undefined {
    const moves = this.applyMoves();
    if (moves && !this.group) {
      this.undoVerdicts = moves.useVerdicts((id) => {
        if (this.haveFiguresFailed) throw new Error('the figures cannot be read');
        return this.verdicts.get(id) ?? null;
      });
      this.group = this.applyGroup(moves);
    }
    return this.group;
  }
  private applyGroup(moves: ApplyMoves): Home.ApplyGroup {
    const now = () => new Date(this.now());
    const reason = 'a story says so';
    return {
      apply: async ({ id, kind, subject, version, by }) => {
        let asked: VersionKey | TestVersion;
        if (typeof version === 'string') asked = version;
        else {
          const { ref } = version;
          this.know(this.things(kind), version);
          asked = { key: 'a', ref, content: contentOf(ref), droppedAt: null, dropCode: null };
        }
        const input = { kind, subject, testId: id ?? null, version: asked, reason };
        return (await moves.apply(input, this.byOf(by), now())).applyId;
      },
      undo: async (applyId, by) => {
        const why = by === 'staff' ? reason : 'by_story';
        // The refusal is an answer: what it writes on the record is committed.
        const answer = await moves.undo(applyId, why, this.byOf(by), now());
        if (answer !== 'done') throw new ExperimentError(answer);
      },
      stop: (id, staff) => moves.stop(id, this.staffNamed(staff), now()),
      verdict: async (id, verdict) => void this.verdicts.set(id, verdict),
      decide: async (id, use, staff) => {
        // What the staff member sees when he decides; the move compares its `rev`.
        const { kind, subject, state, rev } = await this.testOf(id);
        if (state !== 'waits') throw new ExperimentError('wrong_state');
        const by = this.staffNamed(staff);
        if (use === 'keep') await moves.decline(id, by, now(), rev);
        else {
          const input = { kind, subject, testId: id, version: use, reason, rev };
          await moves.apply(input, by, now());
        }
      },
      calls: async (kind) => [...this.things(kind).calls],
      records: (kind, subject) => moves.records(kind, subject),
      killedAfterFirstWrite: (fn) => moves.killed('write', fn),
      killedAfterFirstCommit: (fn) => moves.killed('commit', fn),
      told: async () => {
        const kinds = [...this.kinds.keys()];
        const [refused, warned = []] = [await moves.refused(kinds), await moves.warned?.(kinds)];
        return [
          ...refused.map(({ kind, subject }) => ({ what: 'undo_refused' as const, kind, subject })),
          ...warned.map(({ kind, subject }) => ({ what: 'worse' as const, kind, subject })),
        ];
      },
    };
  }

  get watch(): Home.WatchGroup | undefined {
    const moves = this.watchMoves();
    if (!moves) return undefined;
    return {
      ...moves,
      figuresFail: async (fn) => {
        this.haveFiguresFailed = true;
        await fn().finally(() => {
          this.haveFiguresFailed = false;
        });
      },
    };
  }

  /** Takes the kinds, with their rows and tests, away again. The rows of the families stay. */
  async close(): Promise<void> {
    const kinds = [...this.kinds.keys()];
    for (const kind of kinds) {
      removeTestKindForTests(kind);
      this.applyMoves()?.unregister(kind);
    }
    this.undoSeam();
    this.undoVerdicts();
    await forgetThings(kinds, this.target);
    await asOwner('delete from platform.experiment_switches where scope = any($1::text[])', [
      kinds.map((kind) => `kind:${kind}`),
    ]);
    await this.forget();
    for (const table of [
      'experiment_applies',
      'experiment_limit_history',
      'experiment_kinds',
      'experiment_touches',
    ]) {
      await asOwner(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
    }
  }
}

export class PlatformGuardHome extends StoredGuardHome {
  readonly name = 'platform';

  /** One transaction of this process, which dies at its first one that writes. */
  private async dies<T>(
    at: 'write' | 'commit',
    run: (work: (tx: SqlRunner) => Promise<T>) => Promise<T>,
    fn: (tx: SqlRunner) => Promise<T>,
  ): Promise<T> {
    let writes = () => 0;
    const answer = await run(async (tx) => {
      const dying = dyingAfter(tx, at === 'write' ? 1 : Number.POSITIVE_INFINITY);
      writes = dying.writes;
      try {
        const result = await fn(dying.tx);
        if (at === 'write' && writes() > 0) throw new Error('the process died before the end');
        return result;
      } finally {
        if (at === 'write') dbFaults.dead = writes() > 0;
      }
    });
    if (writes() === 0) return answer;
    dbFaults.dead = true;
    throw new Error('the process died after its first commit');
  }
  private readonly moved = <T>(fn: (tx: SqlRunner) => Promise<T>) => this.db.transaction(fn);
  private readonly moves: ApplyMoves = {
    register: (kind, fns) => registerPlatformApply(kind, fns),
    unregister: (kind) => void platformApplies.removeForTests(kind),
    apply: (input, by, now) => this.moved((tx) => applyVersion(tx, input, by, now)),
    undo: (applyId, reason, by, now) => this.moved((tx) => undoApply(tx, applyId, reason, by, now)),
    stop: (id, by, now) =>
      this.moved((tx) =>
        stopPlatformTest(tx, id, { outcome: 'stopped', code: 'by_staff' }, by, now),
      ),
    decline: (id, by, now, rev) => this.moved((tx) => declineWinner(tx, id, by, now, rev)),
    useVerdicts: (verdictOf) => setVerdictsForTests(async (_conn, id) => verdictOf(id)),
    records: (kind, subject) =>
      this.db.query<{ id: string; ref: string; by: Origin; undone: boolean }>(
        `select id::text as id, after ->> 'ref' as ref, by, undone_at is not null as undone
           from platform.experiment_applies where kind = $1 and subject = $2`,
        [kind, subject],
      ),
    refused: (kinds) =>
      this.db.query<{ kind: string; subject: string }>(
        `select kind, subject from platform.experiment_applies
          where undone_at is null and undo_refused_at is not null and kind = any($1::text[])`,
        [kinds],
      ),
    warned: (kinds) =>
      this.db.query<{ kind: string; subject: string }>(
        `select distinct e.kind, e.subject
           from platform.experiment_events v join platform.experiments e on e.id = v.test_id
          where v.event = 'worse' and e.kind = any($1::text[])`,
        [kinds],
      ),
    // The faults of faulty-db.ts, so that the steps of the tick die like the moves of a story.
    killed: async (at, fn) => {
      dbFaults.move = (run, work) => this.dies(at, run, work);
      await fn().catch(() => undefined);
      const isDead = dbFaults.dead;
      Object.assign(dbFaults, { move: null, dead: false });
      if (!isDead) throw new Error('nothing was written, so nothing was killed');
    },
  };
  /** The steps that look at open tests, in the order of the tick; one that throws stops no other. */
  protected override watchMoves(): WatchMoves {
    return {
      tick: async () => {
        const errors: unknown[] = [];
        for (const step of [returnsStep, recheckStep, watchStep]) {
          await step.run(this.context()).catch((error) => errors.push(error));
        }
        if (errors.length > 0) throw errors[0];
      },
      loseFeature: async () => {
        throw new Error('the platform is no tenant');
      },
    };
  }
  private context = () => ({
    now: new Date(this.now()),
    left: () => 60_000,
    cursorPrefix: 'guard',
    kinds: [...this.kinds.keys()],
  });
  protected override applyMoves(): ApplyMoves {
    return this.moves;
  }

  protected create = async (input: TestInput, by: By) =>
    (await this.moved((tx) => createPlatformTest(tx, input, by))).testId;
  protected rewrite = (id: string, rev: number, input: TestInput) =>
    this.moved((tx) =>
      replacePlatformDraft(tx, id, rev, input, { origin: 'staff', staffId: this.staffId }),
    );
  protected begin = (id: string, by: By, confirm: Confirm, now: Date) =>
    this.moved((tx) => startPlatformTest(tx, id, by, confirm, now));
  protected grow = (id: string, shares: Stage['shares'], by: By, now: Date) =>
    this.moved((tx) => setPlatformShares(tx, id, shares, by, now));
  protected stored = (id: string) => readPlatformTest(this.db, id);
  async recheck(): Promise<void> {
    await recheckStep.run(this.context());
  }
  async events(id: string): Promise<readonly Home.TestEvent[]> {
    const rows = await this.db.query<{ event: string; version: Key | null }>(
      `select event, detail ->> 'version' as version from platform.experiment_events
        where test_id = $1::uuid order by at, id`,
      [id],
    );
    return rows.map(({ event, version }) => ({ what: storyEvent(event), version }));
  }

  /** The process that is asked next has not read the tests before this one was there. */
  protected plant = async (over: Partial<TestRow>) => {
    const { id } = await storedPlatformTest(over);
    forgetOpenTests();
    return id;
  };
  protected change = changePlatformTest;
  protected record = (one: PlacedRecord) =>
    asOwner(
      `insert into platform.experiment_applies
         (id, test_id, kind, subject, version, before, after, by, staff_id, reason, at)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::text::jsonb, $7::text::jsonb, $8, $9::uuid, 'placed',
               $10::timestamptz)`,
      [
        ...[newId(), one.testId, one.kind, one.subject, one.version],
        ...[JSON.stringify(one.before), JSON.stringify(one.after), one.by, one.staffId, one.at],
      ],
    );
  protected forget = () => deleteTests(this.tests);

  protected async ask({ feature, ...ask }: Home.Ask): Promise<Home.Answer> {
    // A company nobody knows has no feature.
    const company = feature === false ? { tenantId: newId() } : {};
    const { version, counts, why } = await armFor({ ...ask, ...company });
    return { give: version, counts, why };
  }
  protected switchTenant = async () => {
    throw new Error('the platform is no tenant');
  };
  protected unitsOf = platformUnits;
  protected plantUnit = (id: string, unit: string, { version, stage, share }: Draw) =>
    asOwner(
      `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at)
       values ($1::uuid, $2, $3, $4, $5, now())`,
      [id, unit, version, stage, share],
    );
}
