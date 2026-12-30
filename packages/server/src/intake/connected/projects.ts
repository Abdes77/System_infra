// Projects that read a connection, and what their platform holds (docs/design/part-40-sources.md
// section 5; autobuild/SPEC.md Q40.335, Q40.336): what `intake.sources.*` does. Whose a project is
// comes first, as in ../store.ts: a colleague's is as unknown as none, whatever else is wrong.
//
// `objects` and `choose` ask the vendor one question each, with no transaction open. What `choose`
// saves is checked again under the lock of the project's row, since the answer took its time.
//
// The vendor's words leave here in two places: the labels of what there is, and the name of the
// account. A refusal is a code of ours; an audit entry holds ids, numbers and the key of the source.
import type { JsonObject } from '@erp/config';
import {
  commitChange,
  ForbiddenError,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  CONNECTORS_CORE_FEATURE,
  getConnector,
  oauthFlowUsable,
  oauthUsable,
} from '../../connectors/index.ts';
import { holdsGrant } from '../../context.ts';
import { takeHourlySlot } from '../../limits/hourly-slots.ts';
import type { TenantContext } from '../../middleware/context.ts';
import {
  cleanText,
  getIntakeSource,
  type IntakeSource,
  intakeSources,
  type OpenSource,
  openSource,
  SOURCE_LIMITS,
} from '../sources/index.ts';
import {
  activeRunOf,
  change,
  createProject,
  IntakeConflictError,
  type IntakeProject,
  type OptionsInput,
  ownProject,
  ownProjectForUpdate,
  projectChanged,
  type RunState,
  refuseActiveRun,
  refuseUnlessOpen,
  type SourceConfig,
} from '../store.ts';
import { askAccount, askPage, firstAsking } from './ask.ts';
import { readerOf } from './reader.ts';
import { isSwept, noticed, READ_MAX, ReadStateError, stateOf } from './state.ts';

/** Questions of people an hour for each connection; the calls of a run are not theirs. */
const ASKS_PER_HOUR = 60;
/** The most characters of one text of a parameter, such as the link of a sheet. */
const PARAM_CHARS = 2_000;
const USE_CONNECTIONS = 'config.edit.workflows';

const invalid = (path: string, code: string) => new ValidationError([{ path, code }]);
const conflict = (reason: string) => new IntakeConflictError(reason);

// ---------- which sources there are ----------

/** The sources whose keys are on, each with its connectors whose keys are. */
export function listSources(features: readonly string[]) {
  if (!features.includes(CONNECTORS_CORE_FEATURE)) return [];
  const isOn = (key: string): boolean => {
    const def = getConnector(key);
    // The rule of `openSource`.
    const usable = def?.oauth === undefined ? oauthUsable : oauthFlowUsable;
    return def !== undefined && usable(def, features);
  };
  return intakeSources()
    .filter((source) => features.includes(source.feature))
    .map(({ key, kind, connectors, params }) => ({
      key,
      kind,
      connectors: connectors.filter(isOn),
      params: params.map(({ name, labelKey, type, required, max }) => ({
        name,
        labelKey,
        type,
        required,
        max,
      })),
    }))
    .filter(({ connectors }) => connectors.length > 0);
}

// ---------- the project ----------

type ConnectedProject = IntakeProject & { connectionId: string; sourceConfig: SourceConfig };

function connected(project: IntakeProject): ConnectedProject {
  const { sourceKind, connectionId, sourceConfig } = project;
  if (sourceKind !== 'connector' || connectionId === null || sourceConfig === null) {
    throw conflict('not_a_connected_project');
  }
  return { ...project, connectionId, sourceConfig };
}

/** Makes a project of the caller that reads the connection. Nothing is asked of the vendor. */
export async function createConnectedProject(
  t: TenantContext,
  input: {
    name: string;
    options?: OptionsInput | undefined;
    source: string;
    connectionId: string;
  },
): Promise<string> {
  const source = getIntakeSource(input.source);
  if (source === undefined) throw invalid('source', 'unknown_source');
  const { connectionId } = input;
  const opened = await openSource(t.db, t.actor, { connectionId, source, features: t.features });
  // One code for every reason: another would describe a connection of a colleague.
  if (!opened.ok) throw invalid('connectionId', 'connection_unusable');
  const config: SourceConfig = { source: source.key, params: {}, objects: [], account: null };
  return createProject(t.db, t.actor, {
    userId: t.user.id,
    name: input.name,
    options: input.options,
    limits: t.limits,
    source: { connectionId, config },
  });
}

/**
 * Refuses to read a connection for a person who may not use connections. A project that is not the
 * caller's is `NotFoundError` first; one of files needs no right.
 */
export async function refuseReadWithoutRight(
  t: TenantContext,
  errors: Record<string, unknown>,
  projectId: string,
): Promise<void> {
  const { sourceKind } = await ownProject(t.db, t.user.id, projectId);
  if (sourceKind === 'files' || (await holdsGrant(t, USE_CONNECTIONS))) return;
  throw (errors as Record<string, () => Error>).FORBIDDEN?.() ?? new ForbiddenError();
}

// ---------- what a person gives ----------

type Params = Record<string, string[]>;

/** Whether the text is stored as it was given, so that it compares with what the vendor says. */
const isClean = (text: string, most: number): boolean =>
  text !== '' && text.length <= most && cleanText(text) === text;

/** What was given, else what was saved, held against the parameters of the source. */
function paramsOf(source: IntakeSource, given: Params | undefined, saved: JsonObject): Params {
  const all = given ?? (saved as Params);
  if (Object.keys(all).some((name) => !source.params.some((param) => param.name === name))) {
    // Without the name, which is the caller's text.
    throw invalid('params', 'unknown_param');
  }
  for (const { name, required, max } of source.params) {
    const texts = Object.hasOwn(all, name) ? (all[name] ?? []) : [];
    if (required && texts.length === 0) throw invalid(`params.${name}`, 'required');
    if (texts.length > max) throw invalid(`params.${name}`, 'too_many');
    if (!texts.every((text) => text.trim() !== '' && isClean(text, PARAM_CHARS))) {
      throw invalid(`params.${name}`, 'invalid');
    }
  }
  return all;
}

/** The keys of the objects chosen. Whether the platform has them is found out by the read. */
function checkObjects(keys: readonly string[]): void {
  if (keys.length === 0) throw invalid('objects', 'required');
  if (keys.length > READ_MAX.objects) throw invalid('objects', 'too_many');
  if (!keys.every((key) => isClean(key, SOURCE_LIMITS.objectKeyChars))) {
    throw invalid('objects', 'invalid');
  }
  if (new Set(keys).size !== keys.length) throw invalid('objects', 'repeated');
}

// ---------- before the vendor is asked ----------

/**
 * How many questions of people the calls of the last hour stand for. None when a run of the
 * connection moved in that hour: a record of a call does not say whose it was.
 */
async function recordedAsks(
  tx: TenantReadTx,
  connectionId: string,
  source: IntakeSource,
): Promise<number> {
  const [row] = await tx.query<{ calls: number; read: boolean }>(
    `select (select count(*)::int from tenant.connector_calls
              where tenant_id = $1::uuid and connection_id = $2::uuid and source = 'import'
                and at > now() - interval '1 hour') as calls,
            exists (select 1 from tenant.intake_projects p
                      join tenant.intake_runs r
                        on r.tenant_id = p.tenant_id and r.project_id = p.id
                     where p.tenant_id = $1::uuid and p.connection_id = $2::uuid
                       and r.kind in ('collect', 'changes')
                       and greatest(r.created_at, r.started_at, r.progress_at)
                             > now() - interval '1 hour') as read`,
    [tx.tenantId, connectionId],
  );
  return row === undefined || row.read ? 0 : row.calls / source.pace.maxCalls;
}

/**
 * Opens the source of the project for one question, or refuses: the project is open and no run of it
 * is active, nobody else reads the connection, it can be used, and the hour has a question left.
 */
async function openFor(
  t: TenantContext,
  project: ConnectedProject,
  source: IntakeSource,
): Promise<OpenSource> {
  const { connectionId } = project;
  const recorded = await t.db.read(async (tx) => {
    if (await activeRunOf(tx, project.id)) throw conflict('run_active');
    if (await readerOf(tx, connectionId)) throw conflict('connection_busy');
    return recordedAsks(tx, connectionId, source);
  });
  const opened = await openSource(t.db, t.actor, { connectionId, source, features: t.features });
  if (!opened.ok) throw conflict(opened.code);
  if (!takeHourlySlot(`import:${t.db.tenantId}:${connectionId}`, recorded, ASKS_PER_HOUR)) {
    throw invalid('projectId', 'rate_limited');
  }
  return opened.value;
}

/** The caller's connected project that is open, and its source. */
async function toAsk(t: TenantContext, projectId: string) {
  const project = connected(await ownProject(t.db, t.user.id, projectId));
  refuseUnlessOpen(project);
  const source = getIntakeSource(project.sourceConfig.source);
  // A source that is no longer built in.
  if (source === undefined) throw conflict('connection_off');
  return { project, source };
}

/** One page of what the platform holds. */
export async function objectsOf(
  t: TenantContext,
  input: { projectId: string; cursor?: string | undefined; params?: Params | undefined },
) {
  const { project, source } = await toAsk(t, input.projectId);
  const params = paramsOf(source, input.params, project.sourceConfig.params);
  const { cursor = null } = input;
  if (cursor !== null && !isClean(cursor, SOURCE_LIMITS.cursorChars)) {
    throw invalid('cursor', 'invalid');
  }
  const open = await openFor(t, project, source);
  const at = cursor === null ? firstAsking : { ...firstAsking, cursor, kept: cursor, pages: 1 };
  const asked = await askPage(open, source, 'objects', { params }, at, new Date());
  if (asked.state !== 'page') throw conflict(asked.code ?? 'unavailable');
  const taken = new Set(project.sourceConfig.objects);
  return {
    items: asked.items.map(({ key, label, count, changes }) => ({
      key,
      label,
      count,
      changes,
      taken: taken.has(key),
    })),
    cursor: asked.next?.cursor ?? null,
    notices: noticesOut(noticed({}, asked.notices)),
  };
}

// ---------- the choice ----------

type Account = NonNullable<SourceConfig['account']>;

/** What is said of an account: its name. Null: not asked yet, or the vendor has none. */
const accountOut = (account: SourceConfig['account']): { label: string | null } | null =>
  account === null || (account.id === null && account.label === null)
    ? null
    : { label: account.label };

/**
 * What the answer of a connection depends on, as one text to compare: where it leads, its version and
 * when a person last signed in; null when it is gone or switched off.
 */
async function stateOfConnection(
  tx: TenantReadTx | TenantWriteTx,
  connectionId: string,
): Promise<string | null> {
  const [row] = await tx.query<{ now: string }>(
    `select jsonb_build_array(c.connector, c.host, c.version, c.created_at, o.connected_at)::text
              as now
       from tenant.integration_connections c
       left join tenant.integration_oauth o
         on o.tenant_id = c.tenant_id and o.connection_id = c.id
      where c.tenant_id = $1::uuid and c.id = $2::uuid and c.status = 'active'`,
    [tx.tenantId, connectionId],
  );
  return row?.now ?? null;
}

/**
 * `stateOfConnection` in a change, with the connection as it is until that ends. The lock is a
 * statement of its own: one that waited for the row would go on with the sign-in it read before.
 */
async function heldConnection(tx: TenantWriteTx, connectionId: string): Promise<string | null> {
  await tx.query(
    `select 1 from tenant.integration_connections
      where tenant_id = $1::uuid and id = $2::uuid for share`,
    [tx.tenantId, connectionId],
  );
  return stateOfConnection(tx, connectionId);
}

/**
 * The account of a project is set once: rows and links of another company would mix with those of
 * the first, whose ids are the same numbers. Without the id of one, an id is taken only while
 * nothing was read.
 */
async function refuseOtherAccount(
  tx: TenantWriteTx,
  { id, sourceConfig }: ConnectedProject,
  found: Account,
): Promise<void> {
  const saved = sourceConfig.account?.id ?? null;
  if (saved === found.id) return;
  if (saved === null) {
    const [row] = await tx.query<{ read: boolean }>(
      `select exists (select 1 from tenant.intake_links
                       where tenant_id = $1::uuid and project_id = $2::uuid)
           or exists (select 1 from tenant.intake_rows
                       where tenant_id = $1::uuid and project_id = $2::uuid) as read`,
      [tx.tenantId, id],
    );
    if (row?.read === false) return;
  }
  throw conflict('other_account');
}

/** Asks which account the connection reads and saves the choice with it. */
export async function chooseObjects(
  t: TenantContext,
  input: { projectId: string; objects: string[]; params?: Params | undefined },
) {
  const { project: seen, source } = await toAsk(t, input.projectId);
  const { objects } = input;
  checkObjects(objects);
  paramsOf(source, input.params, seen.sourceConfig.params);
  const { connectionId } = seen;
  const before = await t.db.read((tx) => stateOfConnection(tx, connectionId));
  const open = await openFor(t, seen, source);
  const asked = await askAccount(open, source);
  if (!asked.ok) throw conflict(asked.code);
  const account = asked.value;
  await commitChange(t.db, {
    ...change(t.actor, 'project.choose', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx) => {
      const project = connected(await ownProjectForUpdate(tx, t.user.id, seen.id));
      refuseUnlessOpen(project);
      await refuseActiveRun(tx, project.id);
      const now = await heldConnection(tx, project.connectionId);
      if (now === null) throw conflict('connection_off');
      // Somebody changed it or signed in meanwhile: the answer may be of another account.
      if (now !== before) throw conflict('connection_busy');
      await refuseOtherAccount(tx, project, account);
      // Another choice may have saved others meanwhile.
      const params = paramsOf(source, input.params, project.sourceConfig.params);
      const config: SourceConfig = { source: source.key, params, objects, account };
      await tx.query(
        `update tenant.intake_projects set source_config = $3::jsonb, touched_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id, JSON.stringify(config)],
      );
    },
    audit: () => ({ projectId: seen.id, source: source.key, objects: objects.length }),
    events: () => [projectChanged(seen.id)],
  });
  return { account: accountOut(account) };
}

// ---------- how the reading goes ----------

const noticesOut = (counts: Record<string, number>) =>
  Object.entries(counts).map(([code, count]) => ({ code, count }));

/** The newest read of the project; null when there is none, or the sweep cut its state down. */
async function readingOf(tx: TenantReadTx, projectId: string) {
  const [run] = await tx.query<{
    state: RunState;
    code: string | null;
    progress: JsonObject;
    cursor: JsonObject;
  }>(
    `select state, error_code as code, progress, cursor from tenant.intake_runs
      where tenant_id = $1::uuid and project_id = $2::uuid and kind in ('collect', 'changes')
      order by created_at desc, id desc limit 1`,
    [tx.tenantId, projectId],
  );
  if (run === undefined || isSwept(run.progress, run.cursor)) return null;
  const { state, code } = run;
  const ended = state !== 'queued' && state !== 'running';
  try {
    const { progress, place } = stateOf(run.progress, run.cursor);
    return {
      state,
      code,
      waitsUntil: ended ? null : place.notBefore,
      objects: progress.order.flatMap((key) => {
        const one = progress.objects[key];
        if (one === undefined) return [];
        const { state, rows, gone, code = null } = one;
        return [{ key, state, rows, gone, code, notices: noticesOut(one.notices) }];
      }),
      lists: (['objects', 'pipelines', 'users', 'files'] as const).flatMap((list) => {
        const one = progress.lists[list];
        if (one === undefined) return [];
        const { state, items, code = null } = one;
        return [{ list, state, items, code, notices: noticesOut(one.notices) }];
      }),
    };
  } catch (error) {
    if (!(error instanceof ReadStateError)) throw error;
    // The run itself fails on a damaged state; its page still opens and says how the run stands.
    return { state, code, waitsUntil: null, objects: [], lists: [] };
  }
}

/** What was chosen, and how the newest read of it goes. */
export async function choiceOf(t: TenantContext, projectId: string) {
  const project = connected(await ownProject(t.db, t.user.id, projectId));
  const { source, params, objects, account } = project.sourceConfig;
  return {
    source,
    connectionId: project.connectionId,
    account: accountOut(account),
    params: params as Params,
    objects,
    reading: await t.db.read((tx) => readingOf(tx, project.id)),
  };
}
