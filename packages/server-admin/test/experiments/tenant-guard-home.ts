// The home of one tenant as the stories of the guard see it (track TAB3): the tests are rows of the
// tenant, moved by packages/server/src/experiments/tenant-store.ts; the staff's list is the
// platform's. What both homes share is in platform-guard-home.ts.
import { type Actor, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { Key, LimitSpec } from '@erp/experiment-rules';
import type { Stage, TestInput } from '@erp/experiments';
import {
  type By,
  type Confirm,
  columnsOf,
  createTenantTest,
  readTenantTest,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  type TestRow,
} from '@erp/server/experiments';
import { recheckStep } from '../../../server/src/experiments/steps/recheck.ts';
import { jobContext } from '../../../server/test/experiments/job-context.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import type * as Home from './guard/home.ts';
import { type PlacedRecord, StoredGuardHome } from './platform-guard-home.ts';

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
  private readonly own;

  constructor(private readonly tenant: TestTenant) {
    super();
    this.own = getTenantDb(tenant.tenantId);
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
    // The store calls the end of a test by what somebody did to it.
    return rows.map(({ event, version }) => ({
      what: event === 'stopped' ? 'ended' : event,
      version,
    }));
  }

  protected plant = (over: Partial<TestRow>) => plantTest(this.tenant, over);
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
    await purgeTenant(this.tenant.tenantId);
  };
}
