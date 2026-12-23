// The home of the platform as the stories of the guard see it (track TAB3): its base members and the
// group `list`, over the functions of src/experiments. What a story puts into a state directly is
// written by SQL as the owner of the tables, past every rule. Whoever connects a further group adds
// it here: `start`, `arm`, `apply`, `watch`, and `recheck`, which nothing on the platform does yet.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Key, Origin } from '@erp/experiment-rules';
import type { Json } from '@erp/experiments';
import { type By, defineTestKind, type ExperimentError, testKind } from '@erp/server/experiments';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import {
  changePlatformTest,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  limitHistory,
  listKinds,
  policyIn,
  readPlatformTest,
  saveLimits,
  setMode,
} from '../../src/experiments/index.ts';
import type * as Home from './guard/home.ts';
import { deleteTests } from './platform-home.ts';
import { goal } from './stories/input.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KEYS: readonly Key[] = ['a', 'b', 'c', 'd'];

/** What the code of a kind knows of its things. */
interface Things {
  /** By ref. */
  facts: Map<string, Home.Version['facts']>;
  /** What is in use: the ref by subject. */
  inUse: Map<string, string>;
}

const asOwner = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const contentOf = (ref: string): Json => ({ words: ref });

/** `in_use_breaks` as the stories know it. */
function asRefusal(error: ExperimentError): never {
  if (error.code !== 'in_use_breaks') throw error;
  const found = error.detail as { subject: string; ref: string }[];
  throw Object.assign(error, { breaks: found.map(({ subject, ref }) => ({ subject, ref })) });
}

export class PlatformGuardHome implements Home.GuardHome {
  readonly name = 'platform';
  readonly hasFresh = true;
  private readonly db = authDb('admin');
  private readonly staffId = newId();
  private readonly by: By = { origin: 'staff', staffId: this.staffId };
  private readonly kinds = new Map<string, Things>();
  private readonly tests: string[] = [];
  private passed = 0;

  now = () => Date.now() + this.passed;
  private at = (after = 0) => new Date(this.now() + after).toISOString();
  async pass(ms: number): Promise<void> {
    this.passed += ms;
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
    const things: Things = { facts: new Map(), inUse: new Map() };
    const { follows, currencies } = spec;
    defineTestKind({
      key,
      family: spec.family,
      scope: 'platform',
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
        const ref = things.inUse.get(subject);
        return ref === undefined ? null : { ref, content: contentOf(ref) };
      },
      facts: async (_read, { ref }) => {
        const facts = things.facts.get(ref);
        if (facts === undefined || facts === 'throws') throw new Error(`no facts of ${ref}`);
        return facts;
      },
      subjects: async () => [...things.inUse.keys()],
      ...(currencies ? { currencies: async () => [...currencies()] } : {}),
    });
    this.kinds.set(key, things);
    // Before anything is in use, because the story says what is in use whatever the list says of it.
    if (spec.complete) {
      const [row] = (await listKinds(this.db)).filter(({ kind }) => kind === key);
      await this.save(key, row?.suggested ?? {}, { rev: 0, reason: 'the suggested values' });
    }
    for (const [subject, version] of Object.entries(spec.inUse)) {
      this.know(things, version);
      things.inUse.set(subject, version.ref);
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
    const { id } = await storedPlatformTest({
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
      things.inUse.set(subject, after.ref);
      await this.writeRecord(id, kind, subject, winner, before.ref, after.ref, origin);
    }
    return id;
  }
  private writeRecord(
    testId: string,
    kind: string,
    subject: string,
    version: Key,
    before: string,
    after: string,
    by: Origin,
  ) {
    const use = (ref: string) => JSON.stringify({ ref, content: contentOf(ref) });
    return asOwner(
      `insert into platform.experiment_applies
         (id, test_id, kind, subject, version, before, after, by, staff_id, reason, at)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::uuid, 'placed',
               $10::timestamptz)`,
      [
        ...[newId(), testId, kind, subject, version, use(before), use(after), by],
        ...[by === 'staff' ? this.staffId : null, this.at()],
      ],
    );
  }
  endPlaced = (id: string) =>
    changePlatformTest(id, { state: 'ended', outcome: 'stopped', endedAt: this.at() });
  confirm = (id: string) => changePlatformTest(id, { watchedUntil: this.at(HOUR) });
  silence = (id: string) => changePlatformTest(id, { watchedUntil: this.at(-1) });
  async recheck(): Promise<void> {
    throw new Error('the platform does not check open tests again yet: step TAB3S05 connects it');
  }

  async read(id: string): Promise<Home.TestRead> {
    const row = await readPlatformTest(this.db, id);
    if (!row) throw new Error(`no test ${id}`);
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
  async events(id: string): Promise<readonly Home.TestEvent[]> {
    const rows = await this.db.query<{ event: string; version: Key | null }>(
      `select event, detail ->> 'version' as version from platform.experiment_events
        where test_id = $1::uuid order by at, id`,
      [id],
    );
    // The store calls the end of a test by what somebody did to it.
    return rows.map(({ event, version }) => ({
      what: event === 'stopped' ? 'ended' : event,
      version,
    }));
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
      const ref = this.things(kind).inUse.get(subject);
      if (ref === undefined) throw new Error(`nothing is in use for ${subject}`);
      return ref;
    },
    putInUse: async (kind, subject, version) => {
      const things = this.things(kind);
      this.know(things, version);
      things.inUse.set(subject, version.ref);
    },
    unregister: async (kind) => void removeTestKindForTests(kind),
  };

  /** Takes the kinds, with their rows and tests, away again. The rows of the families stay. */
  async close(): Promise<void> {
    const kinds = [...this.kinds.keys()];
    for (const kind of kinds) removeTestKindForTests(kind);
    await deleteTests(this.tests);
    for (const table of ['experiment_applies', 'experiment_limit_history', 'experiment_kinds']) {
      await asOwner(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
    }
  }
}
