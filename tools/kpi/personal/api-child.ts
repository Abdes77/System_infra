// The product API in a process of its own, for KUP4, KUP8 and QUIET (commands: child-io.ts): the
// real `createApp` with real sessions, without a network. KUP8 starts it twice: one process is the
// API that has everything warm, the other the staff side and the admin who change something.
import { performance } from 'node:perf_hooks';
import { authDb } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import { createRoleCache } from '../../../packages/permissions/src/server/index.ts';
import type { PersonalCallPart } from '../../../packages/server/src/personal/caller.ts';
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
import { crmWorkspace, type Workspace } from '../../../packages/server/test/procedures/support.ts';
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
  personal?: { can: Record<string, unknown>; layouts: object; fields: unknown[]; pages: unknown[] };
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

/**
 * Two workspaces alike but for the four features. First the statements; then the times:
 * `config.resolved` and `me.get` of the two in turn, call by call, who comes first changing with
 * each round.
 */
async function cost({ warm, rounds, countMs }: { warm: number; rounds: number; countMs: number }) {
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
      for (const side of round % 2 === 0 ? (['off', 'on'] as const) : (['on', 'off'] as const)) {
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
  return { ms, layer, statements };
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
