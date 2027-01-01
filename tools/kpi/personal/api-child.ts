// The product API in a process of its own, for KUP4, KUP8 and QUIET (commands: child-io.ts): the
// real `createApp` with real sessions, without a network. KUP8 starts it twice: one process is the
// API that has everything warm, the other the staff side and the admin who change something.
import { performance } from 'node:perf_hooks';
import {
  type BlockNode,
  type ConfigObject,
  PERSONAL_LIMITS,
  type PersonalLayout,
  type PersonalOp,
  type ResolvedConfig,
} from '../../../packages/config/src/index.ts';
import { type Place as Container, placesOf } from '../../../packages/config/src/personal/places.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { authDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { createRoleCache } from '../../../packages/permissions/src/server/index.ts';
import type { PersonalCallPart } from '../../../packages/server/src/personal/caller.ts';
import { NAVIGATION } from '../../../packages/server/src/personal/layouts.ts';
import { personalCaller } from '../../../packages/server/src/personal/makers.ts';
import { PERSONAL_MODULE } from '../../../packages/server/src/personal/settings.ts';
import { impl } from '../../../packages/server/src/procedures/base.ts';
import { procedures } from '../../../packages/server/src/procedures/index.ts';
import {
  readTenantValues,
  setTenantValue,
} from '../../../packages/server/src/settings-module/store.ts';
import { type TestApp, testApp } from '../../../packages/server/src/testing.ts';
import { overrideFeatures } from '../../../packages/server/test/permissions/support.ts';
import {
  COMPANY,
  crmWorkspace,
  DEAL,
  objectOf,
  type Workspace,
} from '../../../packages/server/test/procedures/support.ts';
import { countStatements } from '../../../packages/server/test/support/statements.ts';
import { staffAuditScope } from '../../../packages/server-admin/src/audit.ts';
import { storePersonalSwitch } from '../../../packages/server-admin/src/procedures/personal-switch.ts';
import { signInStaff } from '../../../packages/server-admin/src/testing.ts';
import { note, serve } from './child-io.ts';

type Part = Exclude<PersonalCallPart, 'share'>;
const FEATURES = ['personal.layout', 'personal.fields', 'personal.pages', 'personal.share'];
const allOf = (keys: readonly string[]) => Object.fromEntries(keys.map((key) => [key, true]));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Who calls: a signed-in member of a workspace. */
interface Caller {
  host: string;
  cookie: string;
}
/** A member who may see the whole app and has no layer of their own. */
const adminOf = (w: Workspace): Caller => ({
  host: w.host,
  cookie: w.members.admin.session.cookie,
});

/** One call; `ms` from the request to the last byte of the answer. */
async function call(
  app: TestApp,
  who: Caller,
  procedure: string,
  input?: unknown,
  headers: Record<string, string> = {},
) {
  const request = new Request(`https://${who.host}/api/rpc/${procedure.replaceAll('.', '/')}`, {
    method: 'POST',
    headers: {
      origin: `https://${who.host}`,
      'content-type': 'application/json',
      cookie: who.cookie,
      ...headers,
    },
    body: JSON.stringify({ json: input }),
  });
  const started = performance.now();
  const res = await app.fetch(request);
  const text = await res.text();
  const ms = performance.now() - started;
  return { status: res.status, ms, data: (JSON.parse(text) as { json?: unknown }).json };
}
async function answered(app: TestApp, who: Caller, procedure: string, input?: unknown) {
  const res = await call(app, who, procedure, input);
  if (res.status !== 200) {
    throw new Error(`${procedure} answered ${res.status} ${JSON.stringify(res.data)}`);
  }
  return res;
}

interface Resolved {
  config: ResolvedConfig;
  personal?: {
    can: Record<string, unknown>;
    layouts: Record<string, PersonalLayout>;
    keep: string[];
    fields: unknown[];
    pages: unknown[];
  };
}
interface Me {
  features: string[];
}

// ---- KUP4

/** Limits so wide that no call of a measure counts as over one. */
async function widen(tenantId: string): Promise<void> {
  const limits = { 'limits.enforce': 0, 'rate.user': 1_000_000, 'rate.tenant': 1_000_000 };
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

const PROCEDURES = { config: 'config.resolved', me: 'me.get' } as const;

type Side = 'off' | 'on';
type Procedure = keyof typeof PROCEDURES;

/** What a process keeps longest beside the roles: the state of a tenant for the cap on its work. */
const KEPT_S = 60;

/**
 * The statements of single warm calls. A call in which this process refreshes something it keeps
 * sends more, with the layer or without: so the app keeps the state of a tenant and the roles for
 * good, and all of it ends before the process is as old as what else it keeps.
 */
async function statementsOf(callers: Record<Side, Caller>, countMs: number) {
  const app = testApp({ now: () => 0, roles: createRoleCache({ ttlMs: 3_600_000 }) });
  const count = (side: Side, key: Procedure) =>
    countStatements(async () => {
      await answered(app, callers[side], PROCEDURES[key]);
    });
  const several = async (side: Side, key: Procedure) => {
    // The first call fills what a process keeps.
    await count(side, key);
    const counts: number[] = [];
    for (let i = 0; i < 5; i += 1) counts.push(await count(side, key));
    return counts;
  };
  const configOff = await several('off', 'config');
  const meOff = await several('off', 'me');
  const configOn = await several('on', 'config');
  await count('on', 'me');
  // Long enough that the switch must be read again.
  const meOn: number[] = [];
  const from = performance.now();
  while (performance.now() - from < countMs) {
    meOn.push(await count('on', 'me'));
    await sleep(50);
  }
  const meOnMs = performance.now() - from;
  if (process.uptime() >= KEPT_S) throw new Error('too slow to count the statements of warm calls');
  return { configOff, meOff, configOn, meOn, meOnMs };
}

const several = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

/**
 * `count` pages of a workspace's own and a group of the menu that opens them: on each a list with
 * eight columns, a detail with two sections, and ten blocks beside these, four in one of them.
 */
function manyPages(count: number): ConfigObject[] {
  const node = (type: string, settings: unknown, children?: BlockNode[]): BlockNode => ({
    ...{ id: newId(), type, v: 1, settings: settings as BlockNode['settings'] },
    ...(children && { children }),
  });
  const texts = (n: number) => several(n, () => node('text', { text: { en: 'A text' } }));
  const fieldsOf = (typeId: string, keys: string) =>
    keys.split(' ').map((key) => objectOf('field', key, typeId).id);
  const kinds = [
    { typeId: COMPANY, fields: 'name website phone email industry size address owner' },
    { typeId: DEAL, fields: 'name company contact amount stage expected_close probability owner' },
  ].map(({ typeId, fields }) => ({ typeId, fields: fieldsOf(typeId, fields) }));
  const more = newId();
  const group = { id: more, kind: 'nav_item', key: 'x_more', rev: 1 };
  const pages = several(count, (i) => {
    const { typeId, fields } = kinds[i % kinds.length] as (typeof kinds)[number];
    const page = newId();
    const title = { en: `Page ${i}` };
    const root = node('text', { text: title }, [
      node('text', { text: { en: 'A group' } }, texts(4)),
      node('list', { typeId, pageSize: 25, columns: fields.map((field) => ({ field })) }),
      node('detail', {
        ...{ typeId, recordId: { var: 'page.item' } },
        sections: [
          { title: { en: 'Main' }, fields: fields.slice(0, 4) },
          { title: { en: 'Details' }, fields: fields.slice(4) },
        ],
      }),
      ...texts(5),
    ]);
    const params = [{ name: 'item', type: 'id' }];
    const nav = { label: title, order: i, parentId: more, pageId: page };
    return [
      {
        id: page,
        kind: 'page',
        key: `x_page_${i}`,
        rev: 1,
        body: { title, params, vars: [], root },
      },
      { id: newId(), kind: 'nav_item', key: `x_nav_${i}`, rev: 1, body: nav },
    ];
  });
  const all = [{ ...group, body: { label: { en: 'More' }, order: 90 } }, ...pages.flat()];
  return all as unknown as ConfigObject[];
}

/** A whole new order of a container, its last one first, and the second one hidden where it may go. */
function arranged(container: string, place: Container, stays: ReadonlySet<string>): PersonalOp[] {
  const ids = place.groups.flat();
  const last = ids.at(-1);
  if (last === undefined) return [];
  const second = ids[1] as string;
  const hide = ids.length > 3 && !stays.has(second) && !stays.has(`${container}/${second}`);
  return [
    { op: 'place', container, id: last, after: null },
    ...(hide ? [{ op: 'hide', container, id: second } as const] : []),
  ];
}

/**
 * Arranges, as the user of `who` would, the menu and one page after the other, until the store takes
 * no further one. Every id is one of the app the server answers. What stands then: the targets, the
 * bytes as the store counts them (the larger of `layout` and `previous`).
 */
async function arrangeAll(app: TestApp, w: Workspace) {
  const who = adminOf(w);
  const { config, personal } = (await answered(app, who, 'config.resolved')).data as Resolved;
  const stays = new Set(personal?.keep);
  const own = { fields: [], pages: [] };
  const bases = [
    { target: NAVIGATION, base: { nav: config.navigation } },
    // The generated pages first: the small ones of the template fill what is left.
    ...[...config.pages].reverse().map((page) => ({ target: page.id, base: { page } })),
  ];
  let refused = 0;
  for (const { target, base } of bases) {
    const ops = [...placesOf(base, own)].flatMap(([key, place]) => arranged(key, place, stays));
    if (ops.length === 0) continue;
    const { status, data } = await call(app, who, 'personal.layout.change', { target, ops });
    if (status === 422 && JSON.stringify(data).includes('too_large')) refused += 1;
    else if (status !== 200) throw new Error(`a change answered ${status} ${JSON.stringify(data)}`);
  }
  const rows = await w.db.read((tx) =>
    tx.query<{ layout: unknown; previous: unknown }>(
      'select layout, previous from tenant.personal_layouts where tenant_id = $1 and user_id = $2',
      [w.tenantId, w.members.admin.userId],
    ),
  );
  const bytes = rows.reduce(
    (sum, { layout, previous }) => sum + Math.max(bytesOf(layout), bytesOf(previous ?? {})),
    0,
  );
  if (refused === 0 && rows.length < PERSONAL_LIMITS.layoutTargets) {
    throw new Error(`the app is too small: all of it is ${rows.length} targets, ${bytes} bytes`);
  }
  return { targets: rows.length, bytes };
}

/** Who is asked first changes with each round. */
const inTurn = (round: number): readonly Side[] =>
  round % 2 === 0 ? ['off', 'on'] : ['on', 'off'];

/**
 * `config.resolved` of two larger workspaces in turn, alike but for the features and the largest
 * arrangement the store takes, which a member of the one has.
 */
async function costOfLargest(app: TestApp, warm: number, rounds: number, pages: number) {
  const extra = manyPages(pages);
  const large = {
    off: await crmWorkspace('standard', extra),
    on: await crmWorkspace('standard', extra),
  };
  await overrideFeatures(large.on.tenantId, allOf(FEATURES));
  await Promise.all([widen(large.off.tenantId), widen(large.on.tenantId)]);
  const largest = {
    ms: { off: [] as number[], on: [] as number[] },
    stored: await arrangeAll(app, large.on),
    /** Of all answers the least: what was told of the layer, and how large the app was. */
    told: { targets: Number.MAX_SAFE_INTEGER, bytes: Number.MAX_SAFE_INTEGER },
    pages: { off: Number.MAX_SAFE_INTEGER, on: Number.MAX_SAFE_INTEGER },
    /** The answers of the other side with a layer: none may have one. */
    layerOff: 0,
  };
  for (let round = -warm; round < rounds; round += 1) {
    for (const side of inTurn(round)) {
      const res = await answered(app, adminOf(large[side]), PROCEDURES.config);
      if (round < 0) continue;
      largest.ms[side].push(res.ms);
      const { config, personal } = res.data as Resolved;
      largest.pages[side] = Math.min(largest.pages[side], config.pages.length);
      if (side === 'off') largest.layerOff += personal === undefined ? 0 : 1;
      else {
        const { told } = largest;
        const layouts = personal?.layouts ?? {};
        const bytes = Object.values(layouts).reduce((sum, layout) => sum + bytesOf(layout), 0);
        told.targets = Math.min(told.targets, Object.keys(layouts).length);
        told.bytes = Math.min(told.bytes, bytes);
      }
    }
  }
  return largest;
}

/**
 * Two workspaces alike but for the four features. First the statements; then the times:
 * `config.resolved` and `me.get` of the two in turn, call by call, who comes first changing with
 * each round. Last the largest arrangement, in rounds of its own, so that the larger answers put no
 * work on these; its workspaces are made after the statements, which must be counted before the
 * process is as old as what it keeps.
 */
async function cost(asked: { warm: number; rounds: number; countMs: number; pages: number }) {
  const { warm, rounds, countMs, pages } = asked;
  const [off, on] = [await crmWorkspace(), await crmWorkspace()];
  await overrideFeatures(on.tenantId, allOf(FEATURES));
  await Promise.all([widen(off.tenantId), widen(on.tenantId)]);
  const callers = { off: adminOf(off), on: adminOf(on) };
  const statements = await statementsOf(callers, countMs);
  const app = testApp();
  const ms: Record<Procedure, Record<Side, number[]>> = {
    config: { off: [], on: [] },
    me: { off: [], on: [] },
  };
  // What the answers say, so that a reading is of the layer and not of its absence.
  const layer = { off: 0, on: 0, bare: 0 };
  for (let round = -warm; round < rounds; round += 1) {
    for (const key of ['config', 'me'] as const) {
      for (const side of inTurn(round)) {
        const res = await answered(app, callers[side], PROCEDURES[key]);
        if (round < 0) continue;
        ms[key][side].push(res.ms);
        const { personal } = res.data as Resolved;
        if (key !== 'config' || personal === undefined) continue;
        layer[side] += 1;
        const own = [Object.keys(personal.layouts), personal.fields, personal.pages].flat();
        if (own.length === 0 && personal.can.layout === true) layer.bare += 1;
      }
    }
  }
  const largest = await costOfLargest(app, warm, rounds, pages);
  return { ms, layer, statements, largest };
}

// ---- QUIET

/**
 * A workspace whose log has `kept` ordinary rows and then `hidden` newer ones no reader of the
 * tenant gets, all in the new log table; then the first page of `audit.list`, `readings` times.
 */
async function quiet({ kept, hidden, warm, readings }: Record<string, number>) {
  const w = await crmWorkspace();
  await overrideFeatures(w.tenantId, { 'audit.log': true });
  await widen(w.tenantId);
  const seed = (action: string, rows: unknown, from: string) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      // Ids as `newId()` makes them: the milliseconds first, then the version 7 and chance.
      await c.query(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, actor_user_id, action, object_kind,
           object_id, detail, request_id)
         select $1::uuid,
                (lpad(to_hex((extract(epoch from at) * 1000)::bigint), 12, '0') || '7'
                  || substr(md5(random()::text), 1, 3) || '8' || substr(md5(random()::text), 1, 15))::uuid,
                at, $2::uuid, $3, 'personal', $2, '{}'::jsonb, 'kpi-quiet'
           from (select clock.now + n * interval '10 microseconds' as at
                   from (select clock_timestamp() + $5::interval as now) clock,
                        generate_series(1, $4::int) n) rows`,
        [w.tenantId, w.members.sales.userId, action, rows, from],
      );
      await c.query('commit');
    });
  await seed('personal.reset', kept, '0 seconds');
  await sleep(50);
  await seed('personal.changed', hidden, '0 seconds');
  // As the server's own upkeep does after so many new rows.
  await withConn('migrator', 'tenant', (c) => c.query('analyze tenant.audit_log_v2'));
  const app = testApp();
  const who = adminOf(w);
  const ms: number[] = [];
  /** Whole pages of ordinary rows alone; anything else is no reading of this. */
  let whole = 0;
  for (let i = -Number(warm); i < Number(readings); i += 1) {
    const res = await answered(app, who, 'audit.list', {});
    if (i < 0) continue;
    ms.push(res.ms);
    const { items } = res.data as { items: { action: string }[] };
    if (items.length === 50 && items.every((row) => row.action === 'personal.reset')) whole += 1;
  }
  const inFront = await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from tenant.audit_log_v2
        where tenant_id = $1::uuid and action = 'personal.changed'
          and at > (select max(at) from tenant.audit_log_v2
                     where tenant_id = $1::uuid and action <> 'personal.changed')`,
      [w.tenantId],
    );
    await c.query('rollback');
    return row?.n ?? 0;
  });
  return { ms, whole, inFront };
}

// ---- KUP8, the side that changes something

const actor = { userId: null, staffId: null, requestId: 'kpi-kup8' };
let workspace: Workspace;
let staffId: string;

async function seed() {
  workspace = await crmWorkspace();
  await overrideFeatures(workspace.tenantId, allOf([...FEATURES, CALLER_FEATURE]));
  ({ staffId } = await signInStaff('owner'));
  return adminOf(workspace);
}

/** Each of the three ways to take a part away, or to give it back; answers when it was done. */
const changes = {
  /** The stop for all, as `personalSwitch.set` does it: the other parts stay on. */
  async switch({ part, on }: { part: Part; on: boolean }) {
    const input = {
      ...{ layout: true, fields: true, pages: true, share: true },
      [part]: on,
      reason: 'measured by KUP8',
    };
    const procedure = 'personalSwitch.set';
    const audit = staffAuditScope({ staffId, procedure, input, requestId: actor.requestId });
    await authDb('admin').transaction((tx) => storePersonalSwitch(tx, input, audit));
    return Date.now();
  },
  async feature({ part, on }: { part: Part; on: boolean }) {
    await overrideFeatures(workspace.tenantId, { [`personal.${part}`]: on });
    return Date.now();
  },
  async setting({ part, on }: { part: Part; on: boolean }) {
    const { db } = workspace;
    const rows = await readTenantValues(db, PERSONAL_MODULE);
    const expectedVersion = rows.find((row) => row.key === part)?.version ?? null;
    const value = { module: PERSONAL_MODULE, key: part, value: on, expectedVersion };
    await setTenantValue(db, actor, value);
    return Date.now();
  },
};

// ---- KUP8, the side that is asked

/**
 * The procedure `personalCaller` stands in for, with the context the request path makes: no part has
 * a procedure of its own yet. The header names the part.
 */
const CALLER = 'notifications.test';
const CALLER_FEATURE = 'notifications.inbox';
const PART_HEADER = 'x-kpi-part';
const caller = impl.notifications.test.handler(async ({ context }) => {
  await personalCaller(context, 'read', context.headers.get(PART_HEADER) as Part);
  return { ok: true as const };
});

let app: TestApp;
let who: Caller;

type Place = 'config' | 'me' | 'caller';
/**
 * Whether `part` is on in the answer of a place. `witness`, a part nobody switches off, must be on:
 * else the whole layer is missing, and that is no answer to the question.
 */
const places: Record<Place, (part: Part, witness: Part) => Promise<boolean>> = {
  async config(part, witness) {
    const { personal } = (await answered(app, who, 'config.resolved')).data as Resolved;
    if (personal?.can[witness] !== true) throw new Error('config.resolved has no layer at all');
    return personal.can[part] === true;
  },
  async me(part, witness) {
    const { features } = (await answered(app, who, 'me.get')).data as Me;
    if (!features.includes(`personal.${witness}`)) throw new Error('me.get has no key at all');
    return features.includes(`personal.${part}`);
  },
  async caller(part, witness) {
    const ask = async (of: Part) =>
      (await call(app, who, CALLER, undefined, { [PART_HEADER]: of })).status;
    const status = await ask(part);
    // `NOT_FOUND` is the refusal of a part that is off; the witness shows it is not the procedure's.
    if (status !== 200 && status !== 404) throw new Error(`personalCaller answered ${status}`);
    if ((await ask(witness)) !== 200) throw new Error('personalCaller refuses every part');
    return status === 200;
  },
};

/** A new app with nothing kept, then every place asked once. Answers when the first was asked. */
async function open(given: Caller & { part: Part; witness: Part }) {
  who = given;
  const notifications = { ...procedures.notifications, test: caller };
  app = testApp({ router: { ...procedures, notifications } as never });
  const at = Date.now();
  for (const ask of Object.values(places)) await ask(given.part, given.witness);
  return at;
}

/**
 * Asks every place of `of` again and again until each says `on`: when the first request started
 * that was answered so with none after it answered otherwise, and how many before it were not.
 */
async function watch(input: { part: Part; witness: Part; on: boolean; of: Place[]; ms: number }) {
  const seen: Partial<Record<Place, number>> = {};
  const before: Partial<Record<Place, number>> = {};
  const end = Date.now() + input.ms;
  let told = false;
  for (let settled = 0; settled < 5; ) {
    for (const place of input.of) {
      const at = Date.now();
      if ((await places[place](input.part, input.witness)) === input.on) seen[place] ??= at;
      else {
        delete seen[place];
        before[place] = (before[place] ?? 0) + 1;
      }
    }
    settled = input.of.every((place) => seen[place] !== undefined) ? settled + 1 : 0;
    // Only now may the change be made: every place was asked while it still had the part.
    if (!told) note('watching', {});
    told = true;
    if (Date.now() > end) throw new Error(`not seen within ${input.ms / 1000} s`);
    await sleep(10);
  }
  return { seen, before };
}

serve({ cost, quiet, seed, ...changes, open, watch });
