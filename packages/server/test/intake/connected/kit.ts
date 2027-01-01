// A connected project over a made-up vendor of ../sources/kit.ts, read by the job itself (TIMPVW):
// what the tests of the collector share. The vendor's clock is the slice's, so no test waits; "two
// hours" of a claim are the database's own time and are set there (`standStill`).
import type { ConfigObject, JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { JobContext, JobResult } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import type { Collector } from '../../../src/intake/collect.ts';
import { commitInSlice, registerCollector } from '../../../src/intake/collect.ts';
import { goneOf } from '../../../src/intake/connected/gone.ts';
import {
  type ConnectedCollectorOptions,
  connectedCollector,
} from '../../../src/intake/connected/index.ts';
import { type ReadStateOfRun, stateOf } from '../../../src/intake/connected/state.ts';
import {
  COLLECT_JOB,
  createProject,
  type RunState,
  SWEEP_JOB,
  startCollect,
} from '../../../src/intake/store.ts';
import { runIntakeCollect } from '../../../src/jobs/intake-collect.ts';
import { endRun, moving, takeUp, workOnRun } from '../../../src/jobs/intake-run.ts';
import { runIntakeSweep } from '../../../src/jobs/intake-sweep.ts';
import type { StartedSource } from '../sources/kit.ts';
import { addRun, sql } from '../support.ts';

/** What the kit needs of a started source; a file with a vendor of its own gives as much. */
export type Vendor = Pick<StartedSource, 'actor' | 'clock' | 'connectionId' | 'db' | 'features'> & {
  source: Pick<StartedSource['source'], 'key'>;
};

// ---------- the workspace ----------

/** The role the kit gave a person of a workspace without a configuration, and its last version. */
const roles = new Map<string, { id: string; version: number }>();

/**
 * Says in the configuration whether the kit's role may use connections. The roles a person holds are
 * kept for 30 seconds by the process, the configuration is not.
 */
export async function setRight({ db, actor }: Vendor, may: boolean): Promise<void> {
  const role = roles.get(db.tenantId);
  if (!role) throw new Error('kit: this workspace has roles of its own');
  const { version } = await commitVersion(db, actor, {
    ...(role.version === 0
      ? { source: 'provision', expectedVersion: null }
      : { source: 'upgrade', expectedVersion: role.version }),
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: role.id,
          kind: 'role',
          key: 'x_reads_connections',
          rev: role.version + 1,
          body: {
            name: { en: 'Reads' },
            grants: may ? { 'config.edit.workflows': true } : {},
            rules: {},
          },
        } as ConfigObject,
      ],
    },
  });
  role.version = version;
}

/** The keys that are on, and the right to use connections for the vendor's person. */
async function prepare(vendor: Vendor): Promise<void> {
  const { db, actor, features } = vendor;
  const { tenantId } = db;
  for (const key of ['intake.core', ...features]) await grantTenantFeature(tenantId, key);
  const [own] = await sql(
    { tenantId },
    'select 1 from tenant.config_versions where tenant_id = $1::uuid limit 1',
  );
  if (own) return;
  const id = newId();
  roles.set(tenantId, { id, version: 0 });
  await setRight(vendor, true);
  await setUserRoles(db, actor, actor.userId as string, [id]);
}

// ---------- the job ----------

/** The collectors of the projects that are read now; the job finds them through one of its own. */
const collectors = new Map<string, Collector>();
let atWork = 0;
let takeOut = (): void => {};
const byProject: Collector = (slice) => {
  const collector = collectors.get(slice.project.id);
  if (!collector) throw new Error('kit: a slice of a project that is not of the kit');
  return collector(slice);
};

/** Runs `work` with the kit's collectors in the place of the one that is built in. */
export async function withCollectors<T>(work: () => Promise<T>): Promise<T> {
  if (atWork === 0) takeOut = registerCollector('connector', byProject);
  atWork += 1;
  try {
    return await work();
  } finally {
    atWork -= 1;
    if (atWork === 0) takeOut();
  }
}

/**
 * One slice of a run of the kind `changes`, which no job runs yet: the project's collector between
 * the same commits as in `intake.collect`.
 */
const sliceOfChanges = (ctx: JobContext): Promise<JobResult> =>
  workOnRun(ctx, 'changes', async (at, owner, limits) => {
    const run = await takeUp(ctx, at.run);
    const rest = { owner, limits, sliceMs: 15_000, clock: Date.now };
    const answer = await byProject({ ctx, ...at, ...rest, run });
    if (answer.state === 'again') {
      await commitInSlice(ctx, moving(ctx, run, 'run.progress', { state: 'running' }));
      return { again: { afterSeconds: answer.afterSeconds } };
    }
    if (answer.state === 'paused') {
      await commitInSlice(
        ctx,
        moving(ctx, run, 'run.pause', { state: 'paused', code: answer.code }),
      );
      return;
    }
    if (answer.state === 'stopped') {
      return endRun(ctx, run, { state: 'failed', code: answer.code });
    }
    const end = moving(ctx, run, 'run.end', { state: 'done' });
    await ctx.commit({
      ...end,
      apply: async (tx) => {
        if (answer.confirm && !(await answer.confirm(tx))) {
          throw new Error('kit: a table went out of date at the end of a read of changes');
        }
        return end.apply(tx);
      },
    });
  });

export interface RunRow {
  state: RunState;
  code: string | null;
}
export interface StagedTable {
  state: string;
  rows: number;
  columns: string[];
  /** Each row as its cells by column, by the vendor's id. */
  byId: Record<string, Record<string, string | null>>;
}

/** A project of the vendor's person that reads its connection. */
export async function connectedProject(
  started: StartedSource | Vendor,
  { objects, params = {} }: { objects: string[]; params?: JsonObject },
  options: ConnectedCollectorOptions = {},
) {
  await prepare(started);
  const { db, actor, connectionId, clock, source } = started;
  const { tenantId } = db;
  const userId = actor.userId as string;
  const projectId = await createProject(db, actor, {
    userId,
    name: 'Connected',
    limits: { 'intake.projects': 1_000 },
    source: { connectionId, config: { source: source.key, params, objects, account: null } },
  });
  /** Reads on with other options, or with a made-up collector. */
  const use = (next: ConnectedCollectorOptions | Collector): void => {
    collectors.set(
      projectId,
      typeof next === 'function' ? next : connectedCollector({ clock, ...next }),
    );
  };
  use(options);

  /** The context of a run of the job outside the queue; its event exists nowhere. */
  const contextOf = (runId: string, more: Partial<JobContext>): JobContext => {
    const id = newId();
    const own = getTenantDb(tenantId);
    return {
      job: COLLECT_JOB,
      tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: own,
      actor: { userId: null, staffId: null, requestId: `job:${id}` },
      event: { id, topic: `job.${COLLECT_JOB}`, payload: { runId }, createdAt: new Date() },
      idempotencyKey: `${COLLECT_JOB}:${id}`,
      commit: (change) => commitChange(own, change),
      ...more,
    };
  };
  /** The runs of changes of this kit. */
  const ofChanges = new Set<string>();
  const slice = (runId: string, more: Partial<JobContext> = {}): Promise<JobResult> =>
    withCollectors(() =>
      (ofChanges.has(runId) ? sliceOfChanges : runIntakeCollect)(contextOf(runId, more)),
    );

  const runRow = async (runId: string): Promise<RunRow> => {
    const [row] = await sql<RunRow>(
      { tenantId },
      `select state, error_code as code from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    if (!row) throw new Error('kit: no such run');
    return row;
  };
  const place = async (runId: string): Promise<ReadStateOfRun> => {
    const [row] = await sql<{ progress: JsonObject; cursor: JsonObject }>(
      { tenantId },
      `select progress, cursor from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    if (!row) throw new Error('kit: no such run');
    return stateOf(row.progress, row.cursor);
  };

  return {
    projectId,
    use,
    /** Starts to read, or goes on with the paused run, as the person does. */
    start: (): Promise<string> => startCollect(db, actor, userId, projectId),
    /** Starts a read of what changed, or goes on with this one, which is paused, as TIMPD will. */
    async startChanges(paused?: string): Promise<string> {
      if (paused === undefined) {
        const runId = await addRun({ tenantId }, { projectId, kind: 'changes' });
        ofChanges.add(runId);
        return runId;
      }
      await sql(
        { tenantId },
        `update tenant.intake_runs set state = 'queued', error_code = null, progress_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and state = 'paused'`,
        [paused],
      );
      return paused;
    },
    /** Who is gone as `goneOf` says it, in order; null when it says nothing. */
    async gone(runId: string, object: string): Promise<string[] | null> {
      const ids = await getTenantDb(tenantId).read((tx) => goneOf(tx, runId, object));
      return ids && [...ids].sort();
    },
    /** The ids kept of a run as they are saved, believed or not. */
    async keptAsGone(runId: string, object: string): Promise<string[]> {
      const pages = await sql<{ items: string[] }>(
        { tenantId },
        `select items from tenant.intake_source_info
          where tenant_id = $1::uuid and project_id = $2::uuid and run_id = $3::uuid
            and kind = 'deleted' and object = $4`,
        [projectId, runId, object],
      );
      return pages.flatMap(({ items }) => items).sort();
    },
    /** One slice, as the queue runs it: what the job answers. */
    slice,
    /**
     * Slice after slice, the clock moved by each wait, until the run is over or paused; `stopAt`
     * looks at what is saved after each slice and ends it earlier. How the run stands then.
     */
    async run(
      runId: string,
      { stopAt }: { stopAt?: (saved: ReadStateOfRun) => boolean } = {},
    ): Promise<RunRow & { slices: number }> {
      for (let slices = 1; slices <= 200; slices += 1) {
        const answer = await slice(runId);
        const isOver = !answer || (stopAt ? stopAt(await place(runId)) : false);
        if (isOver) return { ...(await runRow(runId)), slices };
        clock.advance((answer.again.afterSeconds ?? 0) * 1_000);
      }
      throw new Error('kit: 200 slices did not end the read');
    },
    runRow,
    place,
    /** A table as it is staged; null when there is none. */
    async staged(object: string): Promise<StagedTable | null> {
      const [table] = await sql<Omit<StagedTable, 'byId'> & { no: number }>(
        { tenantId },
        `select object_no as no, state, rows, columns from tenant.intake_objects
          where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
        [projectId, object],
      );
      if (!table) return null;
      const rows = await sql<{ id: string; cells: (string | null)[] }>(
        { tenantId },
        `select read_id as id, cells from tenant.intake_rows
          where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int
          order by row_no`,
        [projectId, table.no],
      );
      const { no: _, ...rest } = table;
      const byId = Object.fromEntries(
        rows.map(({ id, cells }) => [
          id,
          Object.fromEntries(rest.columns.map((column, i) => [column, cells[i] ?? null])),
        ]),
      );
      if (Object.keys(byId).length !== rows.length) throw new Error('kit: an id is staged twice');
      return { ...rest, byId };
    },
    /** The pages saved of the fields of an object: the names of their columns. */
    async fieldPages(object: string): Promise<string[][]> {
      const pages = await sql<{ items: { column: string }[] }>(
        { tenantId },
        `select items from tenant.intake_source_info
          where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'fields' and object = $3
          order by seq`,
        [projectId, object],
      );
      return pages.map(({ items }) => items.map(({ column }) => column));
    },
    /** The run last moved this many hours ago. */
    standStill: (runId: string, hours: number) =>
      sql(
        { tenantId },
        `update tenant.intake_runs
            set created_at = now() - $3 * interval '1 hour', progress_at = null,
                started_at = now() - $3 * interval '1 hour'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId, hours],
      ),
    /** Whether the run moved within the last minute, and whether the sweep sent its event since. */
    async moves(runId: string): Promise<{ moved: boolean; asked: boolean }> {
      const [row] = await sql<{ moved: boolean; asked: boolean }>(
        { tenantId },
        `select greatest(created_at, started_at, progress_at) > now() - interval '1 minute' as moved,
                asked_at is not null as asked
           from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
        [runId],
      );
      if (!row) throw new Error('kit: no such run');
      return row;
    },
    /** The daily sweep of the workspace, as if it came `ms` from now. */
    sweep: (runId: string, ms = 0): Promise<JobResult> =>
      runIntakeSweep(contextOf(runId, { job: SWEEP_JOB }), { clock: () => Date.now() + ms }),
  };
}
export type ConnectedKit = Awaited<ReturnType<typeof connectedProject>>;

/** Turns a key of the workspace on or off. */
export const setKey = ({ db }: Vendor, key: string, on: boolean): Promise<unknown> =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set features = features || jsonb_build_object($2::text, $3::boolean)
        where tenant_id = $1::uuid`,
      [db.tenantId, key, on],
    ),
  );

/** Runs `work` while the workspace has these limits, and takes them away again. */
export async function withLimits<T>(
  { db }: Vendor,
  limits: Record<string, number>,
  work: () => Promise<T>,
): Promise<T> {
  const change = (set: string, value: unknown) =>
    withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenant_overrides set limits = ${set} where tenant_id = $1::uuid`, [
        db.tenantId,
        value,
      ]),
    );
  await change('limits || $2::jsonb', JSON.stringify(limits));
  try {
    return await work();
  } finally {
    await change('limits - $2::text[]', Object.keys(limits));
  }
}
