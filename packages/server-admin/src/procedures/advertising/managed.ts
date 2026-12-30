// `advertising.tasks.*` and `advertising.managedSettings.*` (Q41.1266, Q41.1204, Q41.1260; track
// TADM): what staff have to do for managed advertising accounts, and the settings that open
// platforms and let money move. Nothing here sends anything to a platform.
//
// The answers are made by `../../advertising/views.ts`; here their facts are read. A page of tasks
// takes two queries of the platform, and each customer whose request a task needs is read once,
// opened as staff do (a row in its own log). One that cannot be read does not cost the others the list.
//
// A contract names one permission, so the gate asks for `advertising.manage` for every setting, and
// the handler for `advertising.money` too where the setting lets money move or accounts be made.
import { ALARM_KIND, type REFUSALS, type TaskAbout, type TaskRow } from '@erp/api-contract-admin';
import {
  type AdsTaskAnswer,
  type AdsTaskFor,
  authDb,
  commitChange,
  type Json,
  type SqlRunner,
  TenantNotFoundError,
} from '@erp/db';
import {
  accountName,
  type ManagedPlatform,
  PLATFORM_RULES,
  putAdsTask,
  type SettingKey,
  settingOf,
  settingSchemas,
  tradeOf,
} from '@erp/server';
import {
  aboutKindOf,
  MONEY_SETTINGS,
  type Named,
  type SettingsFacts,
  settingsViewOf,
  type TaskFacts,
  taskKindsOf,
  taskRowOf,
} from '../../advertising/views.ts';
import { staffNames } from '../../auth/names.ts';
import { mapLimit } from '../../fleet/health.ts';
import { staffTenantDb } from '../../tenant-access.ts';
import { type AdminContext, impl } from '../base.ts';

const PAGE = 100;
/** Customers read at once: no more than the connections of the platform's pool. */
const READS_AT_ONCE = 4;

const iso = (value: Date | string): string => new Date(value).toISOString();
const isoOrNull = (value: Date | string | null): string | null =>
  value === null ? null : iso(value);

// ---------- the list of tasks ----------

interface TaskDbRow extends Record<string, unknown> {
  id: string;
  tenant_id: string | null;
  tenant_name: string | null;
  platform: ManagedPlatform | null;
  for: AdsTaskFor;
  code: string;
  params: Record<string, Json>;
  subject: string;
  state: 'open' | 'done';
  count: number;
  opened_at: Date | string;
  /** `opened_at` as the cursor holds it: a `Date` has no microseconds. */
  opened_key: string;
  last_at: Date | string;
  done_at: Date | string | null;
  done_by: string | null;
  answer: AdsTaskAnswer | null;
  note: string | null;
  center_currency: Json;
}

interface Place {
  openedAt: string;
  id: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OPENED_KEY = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;

const encodeCursor = ({ openedAt, id }: Place): string =>
  Buffer.from(JSON.stringify([openedAt, id]), 'utf8').toString('base64url');

/** Null: not a cursor of ours. */
function decodeCursor(cursor: string): Place | null {
  try {
    const [openedAt, id, ...rest] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (rest.length > 0 || !OPENED_KEY.test(openedAt) || !UUID.test(id)) return null;
    // The 30th of February has the form, and the database would refuse it.
    return iso(openedAt).slice(0, 19) === openedAt.slice(0, 19) ? { openedAt, id } : null;
  } catch {
    return null;
  }
}

interface TaskFilter {
  for?: AdsTaskFor | undefined;
  code?: string | undefined;
  platform?: ManagedPlatform | undefined;
  tenantId?: string | undefined;
  state: 'open' | 'done';
}

/**
 * One more than a page, the oldest first. The index `ads_tasks_state_idx` begins with the state and
 * whom a task is for, so each of the two is read in its order by itself.
 */
function readTasks(filter: TaskFilter, after: Place | null): Promise<TaskDbRow[]> {
  const params: unknown[] = [filter.state, filter.for ? [filter.for] : ['staff', 'tenant']];
  const where: string[] = [];
  const also = (condition: (n: string) => string, value: unknown): void => {
    params.push(value);
    where.push(`and ${condition(`$${params.length}`)}`);
  };
  if (filter.code === ALARM_KIND) also((n) => `starts_with(t.code, ${n}::text)`, `${ALARM_KIND}_`);
  else if (filter.code !== undefined) also((n) => `t.code = ${n}::text`, filter.code);
  if (filter.platform) also((n) => `t.platform = ${n}::text`, filter.platform);
  if (filter.tenantId) also((n) => `t.tenant_id = ${n}::uuid`, filter.tenantId);
  if (after) {
    params.push(after.openedAt, after.id);
    const at = params.length;
    where.push(`and (t.opened_at, t.id) > ($${at - 1}::text::timestamptz, $${at}::uuid)`);
  }
  return authDb('admin').query<TaskDbRow>(
    `select t.id::text as id, t.tenant_id::text as tenant_id, n.name as tenant_name, t.platform,
            t."for", t.code, t.params, t.subject, t.state, t.count, t.opened_at, t.last_at,
            to_char(t.opened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as opened_key,
            t.done_at, t.done_by::text as done_by, t.answer, t.note,
            case when t.code = 'center_empty' then
              (select value from platform.ads_managed_settings where key = 'centerCurrency')
            end as center_currency
       from unnest($2::text[]) as whom(who)
      cross join lateral (
        select t.* from platform.ads_tasks t
         where t.state = $1::text and t."for" = whom.who ${where.join(' ')}
         order by t.opened_at, t.id
         limit ${PAGE + 1}
      ) t
       left join platform.tenants n on n.id = t.tenant_id
      order by t.opened_at, t.id
      limit ${PAGE + 1}`,
    params,
  );
}

/** What a customer's database says to its tasks. */
interface TenantFacts {
  requests: Map<ManagedPlatform, NonNullable<TaskFacts['request']> & { page: TaskAbout | null }>;
  trade: TaskAbout | null;
}

/**
 * The customer's data says something to a task that staff can still do: the account, the name to type,
 * the trade or the Page. Nobody opens a customer's database for a task that is over or is not ours.
 */
const needsRequest = (task: TaskDbRow): boolean =>
  task.tenant_id !== null &&
  task.state === 'open' &&
  task.for === 'staff' &&
  (task.platform !== null || aboutKindOf(task.code) !== null);

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/**
 * One query for all of a customer. The legal name is the one that was sent, else the one we would send:
 * saved, else of the default legal entity. One that Stripe alone knows is null here: a list asks nobody.
 */
async function readTenant(context: AdminContext, tenantId: string): Promise<TenantFacts> {
  const db = await staffTenantDb(context, tenantId, 'advertising_read', 'admin');
  const rows = await db.read((tx) =>
    tx.query<{
      platform: ManagedPlatform | null;
      account_id: string;
      external_id: string | null;
      marker: string;
      sent_name: string | null;
      identity_id: string | null;
      identity_wanted: { id?: unknown; name?: unknown } | null;
      legal_name: string | null;
      entity_name: string | null;
      trade: string | null;
    }>(
      `select r.platform, r.account_id::text as account_id, r.external_id, r.marker,
              r.advertiser ->> 'legalName' as sent_name, r.identity_id, r.identity_wanted,
              a.legal_name, a.trade, e.legal_name as entity_name
         from (select $1::uuid as tenant_id) t
         left join tenant.ads_advertisers a on a.tenant_id = t.tenant_id
         left join tenant.legal_entities e on e.tenant_id = t.tenant_id and e.is_default
         left join tenant.ads_account_requests r on r.tenant_id = t.tenant_id`,
      [tx.tenantId],
    ),
  );
  const facts: TenantFacts = { requests: new Map(), trade: null };
  for (const row of rows) {
    const { platform, trade, identity_id: page, identity_wanted: wanted } = row;
    if (trade !== null) {
      facts.trade = { kind: 'trade', id: trade, label: tradeOf(trade)?.label.en ?? trade };
    }
    if (platform === null) continue;
    const legalName = textOf(row.sent_name) ?? textOf(row.legal_name) ?? textOf(row.entity_name);
    const pageName = wanted?.id === page ? textOf(wanted?.name) : null;
    facts.requests.set(platform, {
      tenantId,
      platform,
      accountId: row.account_id,
      externalId: row.external_id,
      nameToType: legalName && accountName(legalName, row.marker),
      page:
        page === null ? null : { kind: 'page', id: page, label: (pageName ?? page).slice(0, 500) },
    });
  }
  return facts;
}

/** Each customer of the page that a task needs, once; one that cannot be read is not in the answer. */
async function readTenants(
  context: AdminContext,
  tasks: readonly TaskDbRow[],
): Promise<Map<string, TenantFacts>> {
  const ids = [
    ...new Set(tasks.flatMap((task) => (needsRequest(task) ? [task.tenant_id as string] : []))),
  ];
  const read = new Map<string, TenantFacts>();
  await mapLimit(ids, READS_AT_ONCE, async (tenantId) => {
    try {
      read.set(tenantId, await readTenant(context, tenantId));
    } catch (error) {
      // The class only: a message can hold what was read.
      const kind = error instanceof Error ? error.name : 'unknown';
      console.warn('ads.staff_tasks_tenant_unread', { tenantId, error: kind });
    }
  });
  return read;
}

function rowOf(
  task: TaskDbRow,
  read: Map<string, TenantFacts>,
  names: Map<string, string>,
  mayManage: boolean,
): TaskRow {
  const { tenant_id: tenantId, platform, done_by: doneBy } = task;
  const facts = tenantId !== null && needsRequest(task) ? read.get(tenantId) : undefined;
  const { page = null, ...request } = (platform && facts?.requests.get(platform)) || {};
  const about = aboutKindOf(task.code) === 'page' ? page : (facts?.trade ?? null);
  return taskRowOf({
    task: {
      id: task.id,
      tenantId,
      platform,
      for: task.for,
      code: task.code,
      params: task.params,
      subject: task.subject,
      state: task.state,
      count: task.count,
      openedAt: iso(task.opened_at),
      lastAt: iso(task.last_at),
      doneAt: isoOrNull(task.done_at),
      answer: task.answer,
      note: task.note,
    },
    tenant: tenantId === null ? null : { id: tenantId, name: task.tenant_name ?? '' },
    doneBy: doneBy === null ? null : { id: doneBy, name: names.get(doneBy) ?? '' },
    requestRead: facts !== undefined,
    request: 'accountId' in request ? request : null,
    about: about && tenantId !== null ? { ...about, tenantId } : null,
    centerCurrency: settingOf('centerCurrency', task.center_currency).value,
    mayManage,
  });
}

const has = (context: AdminContext, permission: string): boolean =>
  context.permissions.includes(permission);

export const advertisingTasksList = impl.advertising.tasks.list.handler(
  async ({ input, context, errors }) => {
    const { cursor, ...filter } = input;
    const after = cursor ? decodeCursor(cursor) : null;
    if (cursor && after === null) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    }
    const found = await readTasks(filter, after);
    const tasks = found.slice(0, PAGE);
    const last = tasks.at(-1);
    const doneBy = tasks.flatMap((task) => (task.done_by === null ? [] : [task.done_by]));
    const [names, read] = await Promise.all([staffNames(doneBy), readTenants(context, tasks)]);
    const mayManage = has(context, 'advertising.manage');
    return {
      tasks: tasks.map((task) => rowOf(task, read, names, mayManage)),
      nextCursor:
        found.length > PAGE && last
          ? encodeCursor({ openedAt: last.opened_key, id: last.id })
          : null,
      kinds: taskKindsOf(),
    };
  },
);

// ---------- a task for a customer ----------

/** The audit row and the event of a task that staff asked a customer for. */
const TASK_ASKED = 'advertising.task.asked';

const isTenantGone = (error: unknown): boolean =>
  error instanceof TenantNotFoundError ||
  (error as { code?: unknown } | null)?.code === 'TENANT_NOT_FOUND';

export const advertisingTasksAdd = impl.advertising.tasks.add.handler(
  async ({ input, context, errors }) => {
    const now = new Date().toISOString();
    const { platform, code } = input;
    const tenantId = input.tenantId.toLowerCase();
    // Only there do we ask the owner of a page for access; TikTok's account is linked by an invitation.
    if (code === 'page_access' && PLATFORM_RULES[platform].identity !== 'before_creating') {
      throw errors.VALIDATION({
        data: { issues: [{ path: 'platform', code: 'not_at_platform' }] },
      });
    }
    try {
      // The customer's log says who opened its workspace before anything is written. The task stands in
      // the platform's database, so the row that names it follows: none ever says what was not done.
      const db = await staffTenantDb(context, tenantId, 'advertising_write', 'admin');
      await putAdsTask({ tenantId, platform, code, params: null, now });
      await commitChange(db, {
        actor: {
          userId: null,
          staffId: context.staff.staffId,
          requestId: context.requestId,
        },
        action: TASK_ASKED,
        object: { kind: 'ads_task', id: `${platform}/${code}` },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({ platform, code }),
        events: () => [{ topic: TASK_ASKED, payload: { platform, code } }],
      });
    } catch (error) {
      if (isTenantGone(error)) throw errors.NOT_FOUND();
      throw error;
    }
    return { ok: true as const };
  },
);

// ---------- the settings ----------

const SET = 'advertising.managedSettings.set';
const settingTarget = (key: string): string => `advertising:setting:${key}`;

/**
 * Why no money may go into managed accounts (TADM contract section 6, point 37): nothing in this
 * version compares the platforms' invoices with our books, so nothing can open that gate.
 */
const SPENDING_REFUSED: (typeof REFUSALS)[number] = 'no_invoice_comparison';

/** Both, because the gate asks for the first and the handler for the second. */
const mayMoney = (context: AdminContext): boolean =>
  has(context, 'advertising.manage') && has(context, 'advertising.money');

/**
 * Every stored setting, with who set it and when. The table keeps no instant: it is that of the staff
 * audit row of the same version and person, so a value that came another way has none.
 */
async function readSettings(): Promise<SettingsFacts['stored']> {
  const rows = await authDb('admin').query<{
    key: string;
    value: Json;
    version: number;
    set_by: string | null;
    set_at: Date | string | null;
  }>(
    `select s.key, s.value, s.version, s.set_by::text as set_by, a.at as set_at
       from platform.ads_managed_settings s
       left join (
         select target, detail ->> 'version' as version, staff_id, max(at) as at
           from platform.staff_audit where action = $1::text group by 1, 2, 3
       ) a on a.target = $2::text || s.key and a.version = s.version::text
         and a.staff_id = s.set_by`,
    [SET, settingTarget('')],
  );
  const names = await staffNames(rows.flatMap((row) => (row.set_by === null ? [] : [row.set_by])));
  const by = (id: string | null): Named | null =>
    id === null ? null : { id, name: names.get(id) ?? '' };
  return Object.fromEntries(
    rows.map(({ key, value, version, set_by, set_at }) => [
      key,
      { value, version, setBy: by(set_by), setAt: isoOrNull(set_at) },
    ]),
  );
}

const PLATFORMS = Object.keys(PLATFORM_RULES) as ManagedPlatform[];

/** The places as `platform_api.ads_slot_take` counts them (migration 4121). */
async function readPlaces(now: string): Promise<SettingsFacts['places']> {
  const reusable = PLATFORMS.filter((platform) => PLATFORM_RULES[platform].reusable);
  const rows = await authDb('admin').query<{
    platform: ManagedPlatform;
    used: number;
    this_week: number;
    waiting: number;
  }>(
    `select s.platform,
            (count(*) filter (where s.state in ('held', 'used')
              or (s.state = 'freed' and s.platform <> all($2::text[]))))::int as used,
            (count(*) filter (where s.taken_at > $1::text::timestamptz - interval '7 days'))::int
              as this_week,
            (count(*) filter (where s.state = 'waiting'
              and s.seen_at > $1::text::timestamptz - interval '36 hours'))::int as waiting
       from platform.ads_slots s group by s.platform`,
    [now, reusable],
  );
  const found = new Map(rows.map((row) => [row.platform, row]));
  return Object.fromEntries(
    PLATFORMS.map((platform) => {
      const { used = 0, this_week: thisWeek = 0, waiting = 0 } = found.get(platform) ?? {};
      return [platform, { used, thisWeek, waiting }];
    }),
  ) as SettingsFacts['places'];
}

export const advertisingManagedSettingsGet = impl.advertising.managedSettings.get.handler(
  async ({ context }) => {
    const now = new Date().toISOString();
    const [stored, places] = await Promise.all([readSettings(), readPlaces(now)]);
    return settingsViewOf({
      stored,
      places,
      spendingRefused: SPENDING_REFUSED,
      mayManage: has(context, 'advertising.manage'),
      mayMoney: mayMoney(context),
    });
  },
);

/** Our own name and address: the audit row says that they were set, never what they are. */
const PRIVATE_SETTINGS: readonly SettingKey[] = ['ourAddress', 'ourLegalName'];

const presentSetting = async (tx: SqlRunner, key: SettingKey) =>
  (
    await tx.query<{ value: Json; version: number }>(
      'select value, version from platform.ads_managed_settings where key = $1::text for update',
      [key],
    )
  )[0] ?? { value: null, version: 0 };

export const advertisingManagedSettingsSet = impl.advertising.managedSettings.set.handler(
  async ({ input, context, errors }) => {
    const { key, version } = input;
    if (MONEY_SETTINGS.includes(key) && !mayMoney(context)) throw errors.FORBIDDEN();
    const parsed = settingSchemas[key].safeParse(input.value);
    if (!parsed.success) {
      const issues = parsed.error.issues.map(({ path, code }) => ({
        path: path.length === 0 ? 'value' : path.join('.'),
        code: code === 'custom' ? 'invalid' : code,
      }));
      throw errors.VALIDATION({ data: { issues } });
    }
    const value = parsed.data as Json;

    return authDb('admin').transaction(async (tx) => {
      const before = await presentSetting(tx, key);
      const [stored] =
        before.version !== version
          ? []
          : await tx.query<{ version: number }>(
              // The text first: a driver may encode a text given as jsonb once more.
              version === 0
                ? `insert into platform.ads_managed_settings (key, value, set_by)
                   values ($1::text, $2::text::jsonb, $3::uuid)
                   on conflict (key) do nothing returning version`
                : `update platform.ads_managed_settings
                      set value = $2::text::jsonb, set_by = $3::uuid, version = version + 1
                    where key = $1::text returning version`,
              [key, JSON.stringify(value), context.staff.staffId],
            );
      if (!stored) {
        // Read again: of two first settings at once the second waited for the first.
        const present = await presentSetting(tx, key);
        throw errors.CONFLICT({
          data: {
            reason: 'changed_since',
            value: settingOf(key, present.value).value,
            version: present.version,
          },
        });
      }
      await context.audit.record(tx, {
        target: settingTarget(key),
        detail: {
          version: stored.version,
          ...(PRIVATE_SETTINGS.includes(key) ? {} : { set: value }),
        },
      });
      const held = (list: Json) => settingOf('heldTrades', list).value;
      const freed =
        key === 'heldTrades'
          ? held(before.value).filter((trade) => !held(value).includes(trade))
          : [];
      return {
        key,
        version: stored.version,
        freedTrades: freed.map((trade) => ({
          key: trade,
          label: tradeOf(trade)?.label.en ?? trade,
        })),
      };
    });
  },
);
