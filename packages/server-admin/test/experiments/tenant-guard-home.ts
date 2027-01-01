// The home of one tenant as the stories of the guard see it (track TAB3): the tests are rows of the
// tenant, moved by packages/server/src/experiments/tenant-store.ts; the staff's list is the
// platform's. What both homes share is in platform-guard-home.ts.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  withTickReach,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import type { Key, LimitSpec, Origin } from '@erp/experiment-rules';
import type { Draw, Stage, TestInput } from '@erp/experiments';
import type { JobContext } from '@erp/jobs';
import {
  applyTenantVersion,
  type By,
  type Confirm,
  columnsOf,
  createTenantTest,
  declineTenantTest,
  forgetOpenTests,
  noteTenantUnits,
  readTenantTest,
  registerTenantApply,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  type TestRow,
  tenantArmFor,
  undoTenantApply,
} from '@erp/server/experiments';
import { recheckStep } from '../../../server/src/experiments/steps/recheck.ts';
import { returnsStep } from '../../../server/src/experiments/steps/returns.ts';
import { watchStep } from '../../../server/src/experiments/steps/watch.ts';
import { tenantApplies } from '../../../server/src/experiments/tenant-applies.ts';
import { tenantTick } from '../../../server/src/experiments/tenant-tick.ts';
import { setTenantVerdictsForTests } from '../../../server/src/experiments/tenant-verdict.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { jobContext } from '../../../server/test/experiments/job-context.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import { closeTenantTests } from '../../src/experiments/close.ts';
import { dyingAfter } from './apply-kinds.ts';
import type * as Home from './guard/home.ts';
import {
  type ApplyMoves,
  type PlacedRecord,
  StoredGuardHome,
  storyEvent,
  type WatchMoves,
} from './platform-guard-home.ts';

/** The steps that look at open tests, with time for all that the stories before left open. */
const STEPS = [returnsStep, recheckStep, watchStep].map((step) => step({ forMs: 60_000 }));

/** Who acts in a tenant: a staff member, or the system, which says what it is. */
function actsAs(by: By): { actor: Actor; opts: { by?: 'ai' | 'kind' | 'watch' } } {
  const staffId = by.origin === 'staff' ? by.staffId : null;
  return {
    actor: { userId: null, staffId, requestId: 'tenant-guard' },
    opts: by.origin === 'staff' ? {} : { by: by.origin },
  };
}

export class TenantGuardHome extends StoredGuardHome {
  readonly name = 'tenant';
  override readonly hasFresh = false;
  protected override readonly target: TestTenant['target'];
  private readonly own;
  /** Of the staff side, whose role alone may write the things in use of apply-kinds.ts. */
  private readonly ofStaff;

  constructor(private readonly tenant: TestTenant) {
    super();
    this.target = tenant.target;
    this.own = getTenantDb(tenant.tenantId);
    this.ofStaff = getTenantDb(tenant.tenantId, 'admin');
  }

  /**
   * `defineTestKind` takes no limit per currency for a tenant's kind, because nobody knows the
   * currencies of all tenants when the list is read. Such a kind has a limit of its own for each
   * currency it names, `floor_each.EUR`; the stories know it as `floor_each:EUR`.
   */
  override kind({ currencies, ...spec }: Home.KindSpec): Promise<string> {
    const limits = spec.limits.flatMap((limit): LimitSpec[] => {
      if (!('staff' in limit.value) || limit.value.per === undefined) return [limit];
      const { per: _, ...value } = limit.value;
      return (currencies?.() ?? []).map((currency) => ({
        ...limit,
        code: `${limit.code}.${currency}`,
        value,
      }));
    });
    return super.kind({ ...spec, limits });
  }
  override async read(id: string): Promise<Home.TestRead> {
    const test = await super.read(id);
    return { ...test, waived: test.waived.map((code) => code.replace(/\.(?=[A-Z]{3}$)/, ':')) };
  }

  private readonly moves: ApplyMoves = {
    register: (kind, fns) => registerTenantApply(kind, fns),
    unregister: (kind) => void tenantApplies.removeForTests(kind),
    apply: (input, by, now) => {
      const { actor, opts } = actsAs(by);
      return applyTenantVersion(this.ofStaff, actor, { ...input, ...opts }, now);
    },
    undo: (applyId, reason, by, now) => {
      const { actor, opts } = actsAs(by);
      return undoTenantApply(this.ofStaff, actor, applyId, reason, { ...opts, now });
    },
    stop: (id, by, now) => {
      const { actor, opts } = actsAs(by);
      const why = { outcome: 'stopped', code: 'by_staff' } as const;
      return stopTenantTest(this.ofStaff, actor, id, why, { ...opts, now });
    },
    decline: (id, by, now, rev) => {
      const { actor, opts } = actsAs(by);
      return declineTenantTest(this.ofStaff, actor, id, { ...opts, now, rev });
    },
    useVerdicts: (verdictOf) => setTenantVerdictsForTests(async (_db, id) => verdictOf(id)),
    records: (kind, subject) =>
      asTenantOwner<{ id: string; ref: string; by: Origin; undone: boolean }>(
        this.tenant,
        `select id::text as id, after ->> 'ref' as ref, by, undone_at is not null as undone
           from tenant.experiment_applies
          where tenant_id = $1::uuid and kind = $2 and subject = $3`,
        [this.tenant.tenantId, kind, subject],
      ),
    refused: (kinds) =>
      asTenantOwner<{ kind: string; subject: string }>(
        this.tenant,
        `select kind, subject from tenant.experiment_applies
          where tenant_id = $1::uuid and undone_at is null and undo_refused_at is not null
            and kind = any($2::text[])`,
        [this.tenant.tenantId, kinds],
      ),
    warned: (kinds) =>
      asTenantOwner<{ kind: string; subject: string }>(
        this.tenant,
        `select distinct e.kind, e.subject
           from tenant.experiment_events v
           join tenant.experiments e on e.tenant_id = v.tenant_id and e.id = v.test_id
          where v.tenant_id = $1::uuid and v.event = 'worse' and e.kind = any($2::text[])`,
        [this.tenant.tenantId, kinds],
      ),
    killed: async (at, fn) => {
      let isDead = false;
      dbFaults.change = (change) => ({
        ...change,
        apply: async (tx) => {
          if (isDead) throw new Error('the process is dead');
          const dying = dyingAfter(tx, at === 'write' ? 1 : Number.POSITIVE_INFINITY);
          try {
            const result = await change.apply(dying.tx);
            if (at === 'commit' || dying.writes() === 0) return result;
            throw new Error('the process died before the end');
          } finally {
            isDead = dying.writes() > 0;
          }
        },
      });
      // Dead after the commit too: the platform hears nothing of the move.
      dbFaults.indexPut = () => Promise.reject(new Error('the process is dead'));
      await fn()
        .catch(() => undefined)
        .finally(() => {
          dbFaults.change = null;
          dbFaults.indexPut = null;
        });
      if (!isDead) throw new Error('nothing was written, so nothing was killed');
    },
  };
  protected override applyMoves(): ApplyMoves {
    return this.moves;
  }

  private hasFeature = true;
  /** The hourly job, which runs only for a tenant with the feature; else the platform's tick closes. */
  protected override watchMoves(): WatchMoves {
    const { tenantId } = this.tenant;
    const commit = (change: Parameters<typeof commitChange>[1]) =>
      commitChange(this.ofStaff, change);
    return {
      tick: async () => {
        const now = new Date(this.now());
        if (!this.hasFeature)
          return void (await withTickReach(() => closeTenantTests(tenantId, now)));
        const { ctx } = jobContext(tenantId, {
          db: this.ofStaff,
          commit: commit as JobContext['commit'],
        });
        await tenantTick(ctx, { now, steps: STEPS });
      },
      loseFeature: async () => {
        await this.takeFeature();
        this.hasFeature = false;
      },
    };
  }

  protected create = async (input: TestInput, by: By) => {
    const { actor, opts } = actsAs(by);
    return (await createTenantTest(this.own, actor, input, opts)).testId;
  };
  protected rewrite = (id: string, rev: number, input: TestInput) =>
    replaceTenantDraft(
      this.own,
      actsAs({ origin: 'staff', staffId: this.staffId }).actor,
      id,
      rev,
      input,
    );
  protected begin = (id: string, by: By, { rev }: Confirm, now: Date) => {
    const { actor, opts } = actsAs(by);
    return startTenantTest(this.own, actor, id, { ...opts, rev, now });
  };
  protected grow = (id: string, shares: Stage['shares'], by: By, now: Date) => {
    const { actor, opts } = actsAs(by);
    return setTenantShares(this.own, actor, id, shares, { ...opts, now });
  };
  protected stored = (id: string) => readTenantTest(this.own, id);
  async recheck(): Promise<void> {
    await recheckStep().run(jobContext(this.tenant.tenantId).ctx, new Date(this.now()));
  }

  async events(id: string): Promise<readonly Home.TestEvent[]> {
    const rows = await this.own.read((tx) =>
      tx.query<{ event: string; version: Key | null }>(
        `select event, detail ->> 'version' as version from tenant.experiment_events
          where tenant_id = $1::uuid and test_id = $2::uuid order by at, id`,
        [this.tenant.tenantId, id],
      ),
    );
    return rows.map(({ event, version }) => ({ what: storyEvent(event), version }));
  }

  /** The process that is asked next has not read the tests before this one was there. */
  protected plant = async (over: Partial<TestRow>) => {
    const id = await plantTest(this.tenant, over);
    forgetOpenTests(this.tenant.tenantId);
    return id;
  };
  protected change = (id: string, over: Partial<TestRow>) => {
    const { names, marks, params } = columnsOf(over, 2);
    return asTenantOwner(
      this.tenant,
      `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
        where tenant_id = $1::uuid and id = $2::uuid`,
      [this.tenant.tenantId, id, ...params],
    );
  };
  protected record = (one: PlacedRecord) =>
    asTenantOwner(
      this.tenant,
      `insert into tenant.experiment_applies
         (tenant_id, id, test_id, kind, subject, version, before, after, by, staff_id, reason, at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::text::jsonb, $8::text::jsonb, $9, $10::uuid,
               'placed', $11::timestamptz)`,
      [
        ...[this.tenant.tenantId, newId(), one.testId, one.kind, one.subject, one.version],
        ...[JSON.stringify(one.before), JSON.stringify(one.after), one.by, one.staffId, one.at],
      ],
    );
  protected forget = async () => {
    await deleteIndexRows([this.tenant.tenantId]);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.experiment_switches where tenant_id = $1::uuid', [
        this.tenant.tenantId,
      ]),
    );
    await purgeTenant(this.tenant.tenantId);
  };

  /** The stage a caller keeps beside each unit; no story has a second test about one subject. */
  private readonly stages = new Map<string, number>();
  private keyOf = ({ kind, subject }: Pick<TestRow, 'kind' | 'subject'>, unit: string) =>
    JSON.stringify([kind, subject, unit]);
  /** The database of the tenant as an ask has it: away while nothing can be read. */
  private readonly asked = (): TenantDb =>
    dbFaults.unreadable
      ? { ...this.own, read: () => Promise.reject(new Error('the tenant is away')) }
      : this.own;

  /** This tenant loses the feature, and the process has read nothing. */
  private async takeFeature(): Promise<void> {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features - 'experiments.core'
          where tenant_id = $1::uuid`,
        [this.tenant.tenantId],
      ),
    );
    this.setSeam();
  }
  /** For one ask alone. */
  private async withoutFeature<T>(fn: () => Promise<T>): Promise<T> {
    await this.takeFeature();
    try {
      return await fn();
    } finally {
      await grantTenantFeature(this.tenant.tenantId, 'experiments.core');
      this.setSeam();
    }
  }

  /** Asks as a server of the tenant does: it keeps the stage, and notes the unit after the answer. */
  protected async ask({ feature, fresh, ...ask }: Home.Ask): Promise<Home.Answer> {
    if (fresh) throw new Error('nobody can ask for a read made now');
    if (feature === false) return this.withoutFeature(() => this.ask(ask));
    const { tenantId } = this.tenant;
    const { unit } = ask;
    const kept = unit === null ? undefined : this.stages.get(this.keyOf(ask, unit));
    const arm = await tenantArmFor(this.asked(), { ...ask, tenantId, stage: kept });
    const { testId, counts, stage } = arm;
    if (unit !== null && testId !== null && counts !== null && stage !== null) {
      const { stored } = await this.note(testId, { unit, version: counts, stage });
      for (const row of stored) this.stages.set(this.keyOf(ask, unit), row.stage);
    }
    return { give: arm.version, counts, why: arm.why };
  }
  protected switchTenant = (off: boolean) =>
    this.putSwitch(`tenant:${this.tenant.tenantId}`, off, this.tenant.tenantId);
  /** In a change of the caller's own. */
  private note = (testId: string, row: { unit: string; version: Key; stage: number }) =>
    commitChange(this.own, {
      actor: actsAs({ origin: 'staff', staffId: this.staffId }).actor,
      action: 'experiments.story_note',
      object: { kind: 'experiment', id: testId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        noteTenantUnits(tx, testId, [{ ...row, seenAt: this.at() }], { now: new Date(this.now()) }),
      audit: () => ({}),
      events: () => [{ topic: 'experiments.story_note', payload: {} }],
    });
  protected unitsOf = (id: string) =>
    asTenantOwner(
      this.tenant,
      'select * from tenant.experiment_units where tenant_id = $1::uuid and test_id = $2::uuid',
      [this.tenant.tenantId, id],
    );
  protected plantUnit = async (id: string, unit: string, { version, stage, share }: Draw) => {
    this.stages.set(this.keyOf((await this.stored(id)) as TestRow, unit), stage);
    await asTenantOwner(
      this.tenant,
      `insert into tenant.experiment_units (tenant_id, test_id, unit, version, stage, share, seen_at)
       values ($1::uuid, $2::uuid, $3, $4, $5, $6, now())`,
      [this.tenant.tenantId, id, unit, version, stage, share],
    );
  };
}
