// Rebuild (docs/design/part-02.md section 2.12): the queue is disposable. Per tenant, one change
// through `commitChange` writes a pointer again for every outbox row that is not processed and has
// not failed for good (`attempts < 10`). A pointer written twice is harmless: the queue's exclusive
// key and `tenant.jobs_done` decide. Which rows is one choice (`topics`): the staff rows
// (`job.staff.*`) or all others; as whom is another (`role`, `tenantRole`). The client role points
// at the others only: the database refuses it the pointers of staff rows. The pending rows are
// those of both outbox tables (`OUTBOX_SOURCE`, part 11 2.3): an event written before the switch of
// the flag is pointed at too.
import {
  type Change,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  sweepLocalTenants,
  type TenantReadTx,
  type TenantWriteTx,
  withTickReach,
  writePointer,
} from '@erp/db';

/** The outbox rows a rebuild points at again: unprocessed and not failed for good. */
const MAX_ATTEMPTS = 10;
const STAFF_TOPIC = 'job.staff.';
const TENANT_PAGE = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RebuildTopics = 'tenant' | 'staff';

export interface RebuildOptions {
  /** One tenant only. */
  tenantId?: string;
  /** These tenants only (default: every active tenant of `activeTenants`). */
  tenantIds?: readonly string[];
  /** The role the pointers are written as (default `client`). */
  role?: 'client' | 'admin';
  /**
   * `reach`: the tenants are opened by the reach of each database (`withTickReach`), and `role` is
   * for the list of tenants only. For a process of the staff side, with or without a `CLIENT_*`
   * address.
   */
  tenantRole?: 'reach';
  /**
   * Whose events: `staff` the staff jobs' (`job.staff.*`), `tenant` all others (default).
   * `erp_client` may not point at staff rows, so `staff` needs the role `admin` or `tenantRole`.
   */
  topics?: RebuildTopics;
  /** Called once per tenant that got pointers. */
  onTenant?: (tenantId: string, pointers: number) => void;
  /** Runs the work of each tenant (default: `run()`); an error it passes on ends the rebuild. */
  visit?: (tenantId: string, run: () => Promise<void>) => Promise<void>;
}

export interface RebuildResult {
  /** Tenants that got pointers. */
  tenants: number;
  /** Pointers written. */
  pointers: number;
}

/** The topic condition of a set: constant SQL, no parameter. */
function topicFilter(topics: RebuildTopics): string {
  return topics === 'staff'
    ? `left(topic, ${STAFF_TOPIC.length}) = '${STAFF_TOPIC}'`
    : `left(topic, ${STAFF_TOPIC.length}) <> '${STAFF_TOPIC}'`;
}

function pending(topics: RebuildTopics): string {
  return `from ${OUTBOX_SOURCE} o
           where tenant_id = $1::uuid and processed_at is null and attempts < ${MAX_ATTEMPTS}
             and ${topicFilter(topics)}`;
}

/**
 * The active tenants, walked with `sweepLocalTenants` in pages: as `client` those this deployment's
 * region serves, as `admin` those of every region.
 */
async function activeTenants(role: 'client' | 'admin'): Promise<string[]> {
  const out: string[] = [];
  let after: string | null = null;
  for (;;) {
    const ids = await sweepLocalTenants(after, TENANT_PAGE, { role });
    out.push(...ids);
    if (ids.length < TENANT_PAGE) return out;
    after = ids[ids.length - 1] ?? null;
  }
}

/** What a rebuild of one tenant did: the pointers it wrote, and as which role. */
interface Rebuilt {
  pointers: number;
  /** The role of the connection: by the reach of a database it is `ops` or `admin`. */
  role: string;
}

function rebuildChange(tenantId: string, topics: RebuildTopics): Change<Rebuilt> {
  return {
    actor: { userId: null, staffId: null, requestId: 'jobs:rebuild' },
    action: 'jobs.rebuild',
    object: { kind: 'jobs', id: tenantId },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx: TenantWriteTx) {
      const rows = await tx.query<{ id: string; topic: string; run_at: Date }>(
        `select id::text, topic, greatest(available_at, now()) as run_at ${pending(topics)}
          order by created_at, id`,
        [tx.tenantId],
      );
      for (const row of rows) {
        await writePointer(tx, {
          outboxId: row.id,
          topic: row.topic,
          runAt: new Date(row.run_at),
        });
      }
      const [who] = await tx.query<{ role: string }>(
        `select pg_catalog.regexp_replace(current_user::text, '^erp_', '') as role`,
      );
      return { pointers: rows.length, role: String(who?.role) };
    },
    audit: ({ pointers, role }) => ({ pointers, role, topics }),
    events: ({ pointers, role }) => [
      { topic: 'jobs.rebuilt', payload: { pointers, role, topics } },
    ],
  };
}

/**
 * Writes the pointers of the active tenants (as `client` of this deployment's region, as `admin`
 * of every region; or the ones given) again. A tenant with nothing to do gets no change. Throws `TypeError` for a tenant id that is not a UUID.
 */
export async function rebuildPointers(options: RebuildOptions = {}): Promise<RebuildResult> {
  if (options.tenantRole !== 'reach') return rebuild(options);
  return withTickReach(() => rebuild(options));
}

async function rebuild(options: RebuildOptions): Promise<RebuildResult> {
  const role = options.role ?? 'client';
  if (role !== 'client' && role !== 'admin') {
    throw new TypeError('rebuildPointers: the role is "client" or "admin"');
  }
  const topics = options.topics ?? 'tenant';
  if (topics !== 'tenant' && topics !== 'staff') {
    throw new TypeError('rebuildPointers: the topics are "tenant" or "staff"');
  }
  const byReach = options.tenantRole === 'reach';
  if (topics === 'staff' && role === 'client' && !byReach) {
    throw new TypeError('rebuildPointers: the staff topics need the role "admin" or the reach');
  }
  const given =
    options.tenantId !== undefined
      ? [options.tenantId]
      : options.tenantIds
        ? [...options.tenantIds]
        : null;
  for (const id of given ?? []) {
    if (typeof id !== 'string' || !UUID.test(id)) {
      throw new TypeError(`rebuildPointers: "${String(id)}" is not a tenant id`);
    }
  }
  const tenants = given ?? (await activeTenants(role));
  const result: RebuildResult = { tenants: 0, pointers: 0 };
  const rebuildTenant = async (tenantId: string): Promise<void> => {
    const db = byReach ? getTenantDb(tenantId) : getTenantDb(tenantId, role);
    const found = await db.read(async (tx: TenantReadTx) => {
      const rows = await tx.query<{ found: boolean }>(
        `select exists (select 1 ${pending(topics)}) as found`,
        [tenantId],
      );
      return rows[0]?.found === true;
    });
    if (!found) return;
    const { pointers } = await commitChange(db, rebuildChange(tenantId, topics));
    if (pointers === 0) return;
    result.tenants++;
    result.pointers += pointers;
    options.onTenant?.(tenantId, pointers);
  };
  for (const tenantId of tenants) {
    const run = () => rebuildTenant(tenantId);
    await (options.visit ? options.visit(tenantId, run) : run());
  }
  return result;
}
