// Each view beside the procedure it stands for (autobuild/SPEC.md Q60.27): the same person, asking
// both for the same, gets the same rows in the same order with the same values, or the same refusal.
// A later view adds its own `describe` with `compareTwins` (./support.ts). The people, the filters
// and the pages are random, from one seed.
import type { ConfigObject } from '@erp/config';
import { getDraft } from '@erp/config/server';
import { uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { encodeCursor, queryFingerprint } from '@erp/records/query';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  CHANNELS,
  FIELD,
  type FieldColumn,
  type InboxPerson,
  type InboxPlace,
  inboxPlace,
  LEAD,
  STATUS,
} from './inbox.ts';
import { type Ask, compareTwins, type Input, prng } from './support.ts';

const SEED = 6023;

/** `manageMembers` and nothing else. */
const AUDITOR = newId();
const auditorRole = {
  id: AUDITOR,
  kind: 'role',
  key: 'x_auditor',
  rev: 1,
  body: { name: { en: 'Auditor' }, grants: { manageMembers: true }, rules: {} },
} as ConfigObject;

type App = ReturnType<typeof testApp>;
interface Person {
  name: string;
  ask: Ask;
}

afterAll(removeSupportStaff);

// ---------- audit.entries, audit.list ----------

describe(`audit.entries beside audit.list, seed ${SEED}`, () => {
  const VIEW = 'views.audit.entries';
  const TWIN = 'audit.list';
  const START = Date.parse('2026-02-01T00:00:00.000Z');
  const DAY = 86_400_000;
  const users = [newId(), newId()];
  const staff = [newId(), newId(), newId()];
  const actions = ['plan.change', "it's; drop table", 'files.add', 'Åtgärd', 'personal.pages.add'];
  const kinds = ['record', 'tenant', 'a "kind"'];
  let app: App;
  let places: { name: string; workspace: Workspace; people: Person[]; times: string[] }[];

  const askAs =
    (session: TestSession, host: string): Ask =>
    (procedure, input) =>
      answer<Record<string, unknown>>(app.as(session, host).call(procedure, input));

  /** Runs `fn` as the owner of the tables, in one transaction of the workspace. */
  const asOwner = (
    { tenantId }: Workspace,
    fn: (query: (text: string, params?: unknown[]) => Promise<unknown>) => Promise<void>,
  ) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await fn((text, params) => c.query(text, params));
      await c.query('commit');
    });

  /** An id as `newId()` makes it at that time: the twin finds a day's rows by it. */
  const idAt = (ms: number) => uuid7Floor(ms).slice(0, 14) + newId().slice(14);

  /** 160 random rows in the given tables; a few in both, as the switch leaves them. */
  async function plant(workspace: Workspace, tables: string[], seed: number): Promise<string[]> {
    const rnd = prng(seed);
    const times: string[] = [];
    await asOwner(workspace, async (query) => {
      for (let i = 0; i < 160; i++) {
        // Often the same instant, and often the same millisecond.
        const ms = START + rnd.int(12) * 9 * DAY + rnd.int(3);
        const at = new Date(ms)
          .toISOString()
          .replace('Z', `${String(rnd.int(3) * 499).padStart(3, '0')}Z`);
        times.push(new Date(ms).toISOString());
        const id = rnd.next() < 0.15 ? crypto.randomUUID() : idAt(ms);
        const mine = rnd.next() < 0.12;
        const detail = rnd.pick([
          null,
          {},
          { procedure: 'members.remove' },
          { procedure: 'personal.pages.save' },
          { procedure: 'personal.pages.share' },
          { procedure: 'personal.admin.reset' },
          { procedure: 7 },
          { changes: { name: 'x' } },
        ]);
        const staffId = rnd.next() < 0.35 ? rnd.pick(staff) : null;
        const values = [
          workspace.tenantId,
          id,
          at,
          rnd.next() < 0.3 ? null : rnd.pick([...users, workspace.members.admin.userId]),
          staffId,
          mine ? 'personal.changed' : rnd.pick(actions),
          rnd.pick(kinds),
          `o${i}`,
          detail === null ? null : JSON.stringify(detail),
          rnd.next() < 0.2 ? null : `r-${i}`,
        ];
        const into = rnd.next() < 0.1 ? tables : [rnd.pick(tables)];
        for (const table of into) {
          await query(
            `insert into ${table} (tenant_id, id, at, actor_user_id, actor_staff_id, action,
               object_kind, object_id, detail, request_id)
             values ($1::uuid, $2::uuid, $3::timestamptz, $4::uuid, $5::uuid, $6, $7, $8,
               $9::jsonb, $10)`,
            values,
          );
        }
      }
      // One member of the staff is known by a row of the log, one by a sign-in, one not at all.
      await query(
        `insert into ${tables[0]} (tenant_id, id, at, actor_staff_id, action, object_kind,
           object_id, detail)
         values ($1::uuid, $2::uuid, $3::timestamptz, $4::uuid, 'staff_access.export', 'tenant',
           $1::text, '{"staffName":"Kim Staff"}'::jsonb)`,
        [workspace.tenantId, idAt(START), new Date(START).toISOString(), staff[0]],
      );
      await query(
        `insert into tenant.staff_access
           (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
         values ($1, $2, $3, $4, 'Lee Support', $5, now(), now() + interval '1 hour')`,
        [workspace.tenantId, newId(), newId(), staff[1], newId()],
      );
    });
    return times;
  }

  beforeAll(async () => {
    app = testApp();
    const OLD = 'tenant.audit_log';
    const NEW = 'tenant.audit_log_v2';
    places = [];
    for (const [name, tables] of [
      ['both tables', [NEW, OLD]],
      ['the old table alone', [OLD]],
    ] as const) {
      const workspace = await crmWorkspace('standard', [auditorRole]);
      const seedActor = { userId: null, staffId: null, requestId: 'twins-seed' };
      await setUserRoles(workspace.db, seedActor, workspace.mover.userId, [AUDITOR]);
      await overrideFeatures(workspace.tenantId, { 'audit.log': true });
      const { admin, sales, viewer } = workspace.members;
      const support = async (userId: string) =>
        (await supportSession(app, userId, workspace)) as TestSession;
      const people = [
        { name: 'admin', session: admin.session },
        { name: 'auditor', session: workspace.mover.session },
        { name: 'support for the admin', session: await support(admin.userId) },
        { name: 'sales, without the grant', session: sales.session },
        { name: 'support for the viewer', session: await support(viewer.userId) },
      ].map(({ name, session }) => ({ name, ask: askAs(session, workspace.host) }));
      const times = await plant(workspace, [...tables], SEED + places.length);
      if (tables.length === 1) {
        // What the workspace wrote while it was made goes to the old table too.
        const columns =
          'tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, detail, request_id';
        await asOwner(workspace, async (query) => {
          await query(
            `insert into ${OLD} (${columns}) select ${columns} from ${NEW}
              where tenant_id = $1::uuid on conflict do nothing`,
            [workspace.tenantId],
          );
          await query(`delete from ${NEW} where tenant_id = $1::uuid`, [workspace.tenantId]);
        });
      }
      const [count] = await workspace.db.read((tx) =>
        tx.query<{ fresh: number; old: number }>(
          `select (select count(*)::int from ${NEW} where tenant_id = $1::uuid) as fresh,
                  (select count(*)::int from ${OLD} where tenant_id = $1::uuid) as old`,
          [workspace.tenantId],
        ),
      );
      expect((count?.fresh ?? 0) > 0, name).toBe(tables.length === 2);
      expect(count?.old, name).toBeGreaterThan(40);
      places.push({ name, workspace, people, times });
    }
  }, 120_000);

  const rowsOf = (data: unknown) =>
    (data as { items: Record<string, unknown>[] }).items.map((item) => {
      const { id, at, actorUserId, staffName, action, objectKind, objectId, requestId } = item;
      return {
        id: String(id),
        values: { at, actorUserId, staffName, action, objectKind, objectId, requestId },
      };
    });

  type Conditions = { view: Input; twin: Input };
  /** One random question, as each of the two is asked it. */
  function question(rnd: ReturnType<typeof prng>, times: string[], admin: string): Conditions {
    const twin: Input = {};
    const args: unknown[] = [];
    const add = (op: string, field: string, value: unknown) => {
      // Either side, and now and then as what is not so.
      args.push(
        op === 'eq' && rnd.next() < 0.3
          ? { op, left: { value }, right: { field } }
          : { op, left: { field }, right: { value } },
      );
    };
    const chosen = (chance: number) => rnd.next() < chance;
    if (chosen(0.3)) {
      twin.actorUserId = rnd.pick([...users, admin, newId()]);
      add('eq', 'actorUserId', twin.actorUserId);
    }
    if (chosen(0.25)) {
      twin.action = rnd.pick([...actions, 'personal.changed', 'nobody.did', "x' or '1'='1"]);
      add('eq', 'action', twin.action);
    }
    if (chosen(0.25)) {
      twin.objectKind = rnd.pick([...kinds, 'none']);
      add('eq', 'objectKind', twin.objectKind);
    }
    const around = () => new Date(Date.parse(rnd.pick(times)) + rnd.int(3) - 1).toISOString();
    if (chosen(0.35)) {
      twin.from = around();
      add('gte', 'at', twin.from);
    }
    if (chosen(0.35)) {
      // The twin's `to` takes in the whole of its millisecond.
      twin.to = around();
      add('lt', 'at', new Date(Date.parse(twin.to as string) + 1).toISOString());
    }
    const staffOnly = rnd.pick([null, false, true, undefined]);
    if (typeof staffOnly === 'boolean') twin.staffOnly = staffOnly;
    const filter = { v: 1, root: args.length === 1 ? args[0] : { op: 'and', args } };
    const view: Input = {
      ...(staffOnly !== undefined && { params: { staffOnly } }),
      ...(args.length > 0 && { filter }),
      ...(chosen(0.3) && { sort: [{ column: 'at', dir: 'desc' }] }),
    };
    return { view, twin };
  }

  it('240 random questions: the same rows, or the same refusal', async () => {
    const rnd = prng(SEED);
    const seen = { rows: 0, later: 0, empty: 0, refused: 0 };
    const asked = new Set<string>();
    for (let round = 0; round < 240; round++) {
      const { name, workspace, people, times } = rnd.pick(places);
      // Those who may read it are asked three times as often as those who may not.
      const person = rnd.pick(rnd.next() < 0.75 ? people.slice(0, 3) : people.slice(3));
      const { view, twin } = question(rnd, times, workspace.members.admin.userId);
      const limit = rnd.pick([1, 2, 7, 25, 100]);
      // Now and then something neither of them takes.
      if (rnd.next() < 0.05) {
        const wrong = rnd.pick(['cursor', 'action']);
        if (wrong === 'cursor') {
          Object.assign(view, { cursor: 'x' });
          Object.assign(twin, { cursor: 'x' });
        }
        if (wrong === 'action') {
          const root = { op: 'eq', left: { field: 'action' }, right: { value: 'a\0' } };
          Object.assign(view, { filter: { v: 1, root } });
          Object.assign(twin, { action: 'a\0' });
        }
      }
      const what = `seed ${SEED}, round ${round}, ${name}, ${person.name}: ${JSON.stringify({ view, twin, limit })}`;
      const result = await compareTwins({
        what,
        ask: person.ask,
        view: { procedure: VIEW, input: { ...view, limit } },
        twin: { procedure: TWIN, input: { ...twin, limit } },
        rowsOf,
        pages: 6,
      });
      if ('refused' in result) {
        seen.refused += 1;
        asked.add(`${name}, ${person.name}: ${result.refused}`);
        continue;
      }
      asked.add(`${name}, ${person.name}`);
      if (result.rows === 0) seen.empty += 1;
      else seen.rows += 1;
      if (result.pages > 1) seen.later += 1;
    }
    expect(seen.rows).toBeGreaterThan(80);
    expect(seen.later).toBeGreaterThan(40);
    expect(seen.refused).toBeGreaterThan(30);
    expect(seen.empty).toBeGreaterThan(5);
    for (const { name } of places) {
      for (const person of ['admin', 'auditor', 'support for the admin']) {
        expect(asked).toContain(`${name}, ${person}`);
      }
      expect(asked).toContain(`${name}, sales, without the grant: FORBIDDEN`);
      expect(asked).toContain(`${name}, support for the viewer: FORBIDDEN`);
    }
  }, 120_000);

  it('the whole log of each workspace, and the same upwards', async () => {
    for (const { name, people } of places) {
      const [admin] = people as [Person];
      const whole = await compareTwins({
        what: name,
        ask: admin.ask,
        view: { procedure: VIEW, input: { limit: 40 } },
        twin: { procedure: TWIN, input: { limit: 40 } },
        rowsOf,
      });
      expect(whole, name).toMatchObject({ rows: expect.any(Number) });
      expect((whole as { rows: number }).rows, name).toBeGreaterThan(100);

      type Page = { rows: { id: string }[]; nextCursor: string | null };
      const walk = async (dir: 'asc' | 'desc') => {
        const ids: string[] = [];
        let cursor: string | null = null;
        do {
          const { data } = await admin.ask(VIEW, {
            sort: [{ column: 'at', dir }],
            limit: 33,
            ...(cursor !== null && { cursor }),
          });
          const page = data as Page;
          ids.push(...page.rows.map((row) => row.id));
          cursor = page.nextCursor;
        } while (cursor !== null);
        return ids;
      };
      const down = await walk('desc');
      expect(await walk('asc'), name).toEqual([...down].reverse());
      expect(new Set(down).size).toBe(down.length);
      expect(down.length).toBe((whole as { rows: number }).rows);
    }
  }, 60_000);

  it('the names of the staff stand on the rows of the staff', async () => {
    const [place] = places as [(typeof places)[number]];
    const { data } = await (place.people[0] as Person).ask(VIEW, {
      params: { staffOnly: true },
      limit: 100,
    });
    const names = (data as { rows: { values: { staffName: string | null } }[] }).rows.map(
      (row) => row.values.staffName,
    );
    expect(new Set(names)).toEqual(new Set(['Kim Staff', 'Lee Support', 'Test staff', null]));
    expect(JSON.stringify(data)).not.toContain('@staff.test');
  });

  it('is refused with the feature off, and without a session, as its twin', async () => {
    const [{ workspace }] = places as [(typeof places)[number]];
    const both = async (ask: Ask) => {
      const answers = [await ask(VIEW, {}), await ask(TWIN, {})];
      return answers.map(({ status, data }) => [status, (data as { code: string }).code]);
    };
    const nobody = askAs(null as never, workspace.host);
    const [view, twin] = await both(nobody);
    expect(view).toEqual(twin);
    expect(view?.[0]).toBe(401);
    await overrideFeatures(workspace.tenantId, { 'audit.log': false });
    try {
      const fresh = testApp({ now: () => Date.now() + 120_000 });
      const { session } = workspace.members.admin;
      const off = await both((procedure, input) =>
        answer<Record<string, unknown>>(fresh.as(session, workspace.host).call(procedure, input)),
      );
      expect(off).toEqual([
        [404, 'NOT_FOUND'],
        [404, 'NOT_FOUND'],
      ]);
    } finally {
      await overrideFeatures(workspace.tenantId, { 'audit.log': true });
    }
  });
});

// ---------- members.*, roles.all and people.all beside members.list, config.resolved, people.list ----------

describe(`the views of people beside their twins, seed ${SEED}`, () => {
  const PORTAL = newId();
  const SWEDISH = newId();
  const roles = [
    {
      ...auditorRole,
      body: { ...auditorRole.body, name: { en: 'Auditor', sv: 'Revisor' } },
    },
    {
      id: PORTAL,
      kind: 'role',
      key: 'x_customer',
      rev: 1,
      body: { name: { en: 'Customer', sv: 'Kund' }, audience: 'portal', grants: {}, rules: {} },
    },
    {
      id: SWEDISH,
      kind: 'role',
      key: 'x_aa_first',
      rev: 1,
      body: { name: { en: 'First, by its key', sv: 'Först' }, grants: {}, rules: {} },
    },
  ] as ConfigObject[];
  /** An id no role has any more. */
  const GONE = newId();
  const FIRST = ['Ann', 'Åsa', 'Örjan', 'Zoë', 'محمد', 'Γιώργος', 'annika', 'Bo-Ann', ''];
  const LAST = ['Berg', 'Öst', 'Ek', 'van Ann', 'Zander', ''];
  const seedActor = { userId: null, staffId: null, requestId: 'twins-people' };

  interface Shown {
    id: string;
    values: Record<string, unknown>;
  }
  interface Asker {
    name: string;
    session: TestSession;
  }
  interface Place {
    name: string;
    workspace: Workspace;
    /** Those who may read the members first, three of them. */
    people: Asker[];
    /** Every member's user id, and the ids of nobody here. */
    ids: string[];
    strangers: string[];
  }
  let app: App;
  let places: Place[];
  let leaver: Asker & { userId: string };

  const nameUsers = (names: [userId: string, name: string][]) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth."user" u set name = n.name
           from unnest($1::uuid[], $2::text[]) as n(id, name) where u.id = n.id`,
        [names.map(([id]) => id), names.map(([, name]) => name)],
      ),
    );

  beforeAll(async () => {
    app = testApp();
    const [big, small] = [
      await crmWorkspace('standard', roles),
      await crmWorkspace('standard', roles),
    ];
    const rnd = prng(SEED);
    // Over 100 members, the page of the sign-in library, with names in several scripts.
    const ids = Object.values(big.members).map(({ userId }) => userId);
    ids.push(big.mover.userId);
    const join = async (workspace: Workspace, email: string, roleIds: string[]) => {
      const userId = await findOrCreateUser(email);
      await addOrganizationMember(workspace.tenantId, userId);
      await setUserRoles(workspace.db, seedActor, userId, roleIds);
      return userId;
    };
    for (let i = 0; i < 108; i++) {
      const some = [ROLE_IDS.sales, ROLE_IDS.viewer, SWEDISH, AUDITOR, GONE];
      const held = some.filter(() => rnd.next() < 0.3);
      ids.push(await join(big, `${unique('tw')}@example.test`, held));
    }
    await nameUsers(ids.map((id) => [id, `${rnd.pick(FIRST)} ${rnd.pick(LAST)}`]));
    for (const { db, mover } of [big, small]) {
      await setUserRoles(db, seedActor, mover.userId, [AUDITOR]);
    }

    // One person in both: with the grant in the small workspace, without it in the big one.
    const two = small.members.admin;
    await addOrganizationMember(big.tenantId, two.userId);
    await setUserRoles(big.db, seedActor, two.userId, [ROLE_IDS.viewer]);
    ids.push(two.userId);
    const twoInBig = await signInAs(two.email, big.host);
    const leaverEmail = `${unique('leaver')}@example.test`;
    leaver = {
      name: 'removed',
      userId: await join(big, leaverEmail, [ROLE_IDS.admin]),
      session: await signInAs(leaverEmail, big.host),
    };

    // The directory manages two of them, one no longer.
    await overrideFeatures(big.tenantId, { 'signin.scim': true });
    await overrideFeatures(small.tenantId, { 'builder.role_preview': true });
    // Before the app reads what the workspace may have.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, '{"seats": 140}')
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [big.tenantId],
      ),
    );
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [big.tenantId]);
      for (const [i, userId] of ids.slice(8, 11).entries()) {
        await c.query(
          `insert into tenant.directory_users (tenant_id, id, user_id, user_name, active)
           values ($1, $2, $3, $4, $5)`,
          [big.tenantId, newId(), userId, `managed-${i}`, i < 2],
        );
      }
      // One reads in the language of their notifications, whatever the browser says.
      await c.query(
        `insert into tenant.notification_users (tenant_id, user_id, digest_hour, time_zone, locale)
         values ($1, $2, 8, 'UTC', 'sv')`,
        [big.tenantId, big.mover.userId],
      );
      await c.query('commit');
    });
    for (const [workspace, count] of [
      [big, 9],
      [small, 3],
    ] as const) {
      for (let i = 0; i < count; i++) {
        const some = [ROLE_IDS.viewer, SWEDISH, ROLE_IDS.sales];
        const { session } = workspace.members.admin;
        const made = await app.as(session, workspace.host).call('members.invite', {
          email: `${unique('guest')}@example.test`,
          roleIds: some.filter(() => rnd.next() < 0.5),
        });
        expect(made.status, JSON.stringify(made.data)).toBe(200);
      }
    }
    // One of them ran out, and the others were made on three days.
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `with mine as (
           select id, row_number() over (order by id) as n from auth.invitation
            where organization_id = $1::uuid)
         update auth.invitation i
            set created_at = date_trunc('day', now()) - (m.n / 4) * interval '1 day',
                expires_at = case when m.n = 5 then now() - interval '1 hour' else i.expires_at end
           from mine m where m.id = i.id`,
        [big.tenantId],
      );
    });

    const support = async (workspace: Workspace, userId: string) =>
      (await supportSession(app, userId, workspace)) as TestSession;
    const strangers = [small.members.sales.userId, newId(), 'nobody', 'x'.repeat(300)];
    places = [];
    for (const [name, workspace, own] of [
      ['big', big, ids],
      ['small', small, Object.values(small.members).map(({ userId }) => userId)],
    ] as const) {
      const { admin, sales, viewer } = workspace.members;
      places.push({
        name,
        workspace,
        ids: own,
        strangers: name === 'big' ? strangers : [big.members.sales.userId, newId()],
        people: [
          { name: name === 'big' ? 'admin' : 'admin, of two workspaces', session: admin.session },
          { name: 'auditor', session: workspace.mover.session },
          { name: 'support for the admin', session: await support(workspace, admin.userId) },
          { name: 'sales, without the grant', session: sales.session },
          { name: 'support for the viewer', session: await support(workspace, viewer.userId) },
          ...(name === 'big'
            ? [{ name: 'of two workspaces, without the grant', session: twoInBig }]
            : []),
        ],
      });
    }
    clearPeopleCache();
  }, 300_000);

  type Headers = Record<string, string>;
  /** Calls with the headers of a browser in some language, in a preview or not. */
  const asking =
    (session: TestSession | null, host: string, headers: Headers): Ask =>
    async (procedure, input) => {
      const res = await app.fetch(
        new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            ...(session && { cookie: session.cookie }),
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      return { status: res.status, data: ((await res.json()) as { json: unknown }).json };
    };

  interface Listing {
    members: {
      userId: string;
      name: string;
      email: string;
      roleIds: string[];
      joinedAt: string;
      directoryManaged: boolean;
    }[];
    invitations: {
      id: string;
      email: string;
      roleIds: string[];
      createdAt: string;
      expiresAt: string;
    }[];
    seats: { used: number; limit: number | null };
  }
  interface Role {
    id: string;
    key: string;
    name: Record<string, string>;
    audience?: 'portal';
  }
  const inWords = (name: Record<string, string>, lang: string) => name[lang] ?? name.en ?? '';

  /** Asks the twin once and the view to its end; the refusal of both, or the rows of both. */
  async function both(
    what: string,
    ask: Ask,
    twin: [procedure: string, input: Input | undefined],
    view: [procedure: string, input: Input],
  ): Promise<{ refused: string } | { twin: unknown; rows: Shown[]; pages: number }> {
    const theirs = await ask(twin[0], twin[1] as Input);
    const rows: Shown[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const mine = await ask(view[0], { ...view[1], ...(cursor !== null && { cursor }) });
      const codeOf = (data: unknown) => (data as { code?: string }).code;
      expect([mine.status, codeOf(mine.data)], what).toEqual([theirs.status, codeOf(theirs.data)]);
      if (theirs.status !== 200) return { refused: String(codeOf(theirs.data)) };
      const page = mine.data as {
        rows?: Shown[];
        row?: Shown;
        nextCursor?: string | null;
        hidden: string[];
      };
      expect(page.hidden, what).toEqual([]);
      expect(page, what).not.toHaveProperty('truncated');
      rows.push(...(page.rows ?? [page.row as Shown]));
      cursor = page.nextCursor ?? null;
      pages += 1;
    } while (cursor !== null);
    return { twin: theirs.data, rows, pages };
  }

  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
  const collator = new Intl.Collator('en');
  /** The roles of an answer of `config.resolved`, and what the view of a list of them says. */
  async function namesFor(ask: Ask, lang: string) {
    const { data } = await ask('config.resolved', undefined as never);
    const { roles: known } = (data as { config: { roles: Role[] } }).config;
    return (ids: string[]) =>
      known
        .filter(({ id }) => ids.includes(id))
        .map(({ name }) => inWords(name, lang))
        .join(', ') || null;
  }

  const VIEWS = ['members.all', 'members.invitations', 'members.seats', 'roles.all', 'people.all'];
  type View = (typeof VIEWS)[number];

  async function round(
    rnd: ReturnType<typeof prng>,
    view: View,
    place: Place,
    person: Asker,
    seen: Map<string, number>,
  ): Promise<void> {
    const lang = rnd.pick(['en', 'sv', 'de']);
    const preview = rnd.next() < 0.25;
    const headers: Headers = {
      'accept-language': lang === 'en' ? 'en' : `${lang},en;q=0.5`,
      ...(preview && { [PREVIEW_HEADER]: '1' }),
    };
    const ask = asking(person.session, place.workspace.host, headers);
    const shownIn = place.name === 'big' && person.name === 'auditor' ? 'sv' : lang;
    const what = `seed ${SEED}, ${view}, ${place.name}, ${person.name}, ${JSON.stringify(headers)}`;
    const count = (key: string) => seen.set(key, (seen.get(key) ?? 0) + 1);
    const limit = rnd.pick([undefined, 1, 3, 20, 40, 100]);
    const page: Input = limit === undefined ? {} : { limit };
    const done = (got: Awaited<ReturnType<typeof both>>, expected?: (twin: never) => Shown[]) => {
      if ('refused' in got) {
        count(`${view}, ${place.name}, ${person.name}: ${got.refused}`);
        return;
      }
      count(`${view}, ${place.name}, ${person.name}`);
      if (got.pages > 1) count(`${view}: pages`);
      if (got.rows.length > 0) count(`${view}: rows`);
      expect(
        got.rows.map(({ id, values }) => ({ id, values })),
        `${what}, ${JSON.stringify(page)}`,
      ).toEqual(expected?.(got.twin as never));
    };

    if (view === 'members.all') {
      const namesOf = await namesFor(ask, shownIn);
      const text = rnd.pick(['an', 'Berg', 'ö', '@']);
      const since = new Date(Date.now() - rnd.int(60_000)).toISOString();
      const [filter, keeps] = rnd.pick<[object | null, (v: Shown['values']) => boolean]>([
        [null, () => true],
        [
          { op: 'contains', left: { field: 'name' }, right: { value: text } },
          ({ name }) => String(name).toLowerCase().includes(text.toLowerCase()),
        ],
        [
          { op: 'gte', left: { field: 'joinedAt' }, right: { value: since } },
          ({ joinedAt }) => String(joinedAt) >= since,
        ],
      ]);
      const sort = rnd.pick([null, 'name', 'email', 'joinedAt']);
      const dir = rnd.pick(['asc', 'desc'] as const);
      if (filter) page.filter = { v: 1, root: filter };
      if (sort) page.sort = [{ column: sort, dir }];
      const got = await both(what, ask, ['members.list', undefined], [`views.${view}`, page]);
      done(got, ({ members }: Listing) => {
        const times = members.map(({ joinedAt }) => joinedAt);
        expect(times, what).toEqual([...times].sort());
        const column = sort ?? 'joinedAt';
        const order = (a: Shown, b: Shown) => {
          const [x, y] = [a, b].map(({ values }) => String(values[column])) as [string, string];
          const by =
            column === 'joinedAt'
              ? Number(x > y) - Number(x < y)
              : collator.compare(x, y) || Buffer.compare(Buffer.from(x), Buffer.from(y));
          return (sort !== null && dir === 'desc' ? -by : by) || byId(a, b);
        };
        return members
          .map(({ userId, name, email, roleIds, joinedAt, directoryManaged }) => ({
            id: userId,
            values: { name, email, roles: namesOf(roleIds), joinedAt, directoryManaged },
          }))
          .filter(({ values }) => keeps(values))
          .sort(order);
      });
    } else if (view === 'members.invitations') {
      const namesOf = await namesFor(ask, shownIn);
      const got = await both(what, ask, ['members.list', undefined], [`views.${view}`, page]);
      done(got, ({ invitations }: Listing) => {
        const times = invitations.map(({ createdAt }) => createdAt);
        expect(times, what).toEqual([...times].sort().reverse());
        return invitations
          .map(({ id, email, roleIds, createdAt, expiresAt }) => ({
            id,
            values: { email, roles: namesOf(roleIds), createdAt, expiresAt },
          }))
          .sort((a, b) => {
            const [x, y] = [a.values.createdAt, b.values.createdAt];
            return x === y ? byId(a, b) : x > y ? -1 : 1;
          });
      });
    } else if (view === 'members.seats') {
      const got = await both(what, ask, ['members.list', undefined], [`views.${view}`, {}]);
      done(got, ({ seats }: Listing) => [{ id: 'seats', values: { ...seats } }]);
    } else if (view === 'roles.all') {
      const got = await both(what, ask, ['config.resolved', undefined], [`views.${view}`, page]);
      done(got, ({ config }: { config: { roles: Role[] } }) =>
        config.roles.map(({ id, key, name, audience }) => ({
          id,
          values: { name: inWords(name, shownIn), key, portal: audience === 'portal' },
        })),
      );
    } else {
      const params: Input = {};
      const chosen = rnd.next();
      if (chosen < 0.6) params.query = rnd.pick(['a', 'ann', 'ÅS', 'o', 'محمد', 'γ', 'zz', '']);
      if (chosen > 0.5) {
        const pool = rnd.next() < 0.8 ? [...place.ids, ...place.strangers] : place.strangers;
        params.ids = Array.from({ length: rnd.pick([0, 1, 5, 100]) }, () => rnd.pick(pool)).filter(
          // The field of a list of texts takes at most 200 characters.
          (id) => id.length <= 200,
        );
      }
      if (rnd.next() < 0.2) for (const name of ['query', 'ids']) params[name] ??= null;
      const given = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== null));
      const asked = limit === undefined ? {} : { limit: Math.min(limit, 20) };
      const got = await both(
        `${what}, ${JSON.stringify(params)}`,
        ask,
        ['people.list', { ...given, ...asked }],
        [`views.${view}`, { ...page, params }],
      );
      done(got, ({ people }: { people: { id: string; name: string }[] }) =>
        people.map(({ id, name }) => ({ id, values: { name } })),
      );
      if (!('refused' in got)) expect(got.pages, what).toBe(1);
    }
  }

  it('300 random questions: the same rows and values, or the same refusal', async () => {
    const rnd = prng(SEED);
    const seen = new Map<string, number>();
    // Everybody asks for each view once; then it is left to chance.
    const everybody = places.flatMap((place) => place.people.map((person) => ({ place, person })));
    const all = everybody.flatMap((who) => VIEWS.map((view) => ({ ...who, view })));
    const may = all.filter(({ place, person }) => place.people.indexOf(person) < 3);
    for (let i = 0; i < 300; i++) {
      const { place, person, view } = all[i] ?? rnd.pick(rnd.next() < 0.7 ? may : all);
      await round(rnd, view, place, person, seen);
    }
    for (const view of VIEWS) expect(seen.get(`${view}: rows`), view).toBeGreaterThan(20);
    for (const view of ['members.all', 'members.invitations', 'roles.all']) {
      expect(seen.get(`${view}: pages`), view).toBeGreaterThan(3);
    }
    for (const { place, person, view } of all) {
      const who = `${view}, ${place.name}, ${person.name}`;
      const given = !view.startsWith('members.') || place.people.indexOf(person) < 3;
      expect([seen.has(who), seen.has(`${who}: FORBIDDEN`)], who).toEqual([given, !given]);
    }
  }, 240_000);

  it('the big workspace has what the rounds need', async () => {
    const [{ workspace }] = places as [Place];
    const ask = asking(workspace.members.admin.session, workspace.host, {});
    const listing = (await ask('members.list', undefined as never)).data as Listing;
    expect(listing.members.length).toBeGreaterThan(100);
    expect(listing.members.filter((m) => m.directoryManaged)).toHaveLength(2);
    expect(listing.members.some((m) => m.roleIds.includes(GONE))).toBe(true);
    expect(listing.invitations).toHaveLength(8);
    expect(listing.seats.limit).toBe(140);
    const roleRows = (await ask('views.roles.all', {})).data as { rows: Shown[] };
    expect(roleRows.rows.filter(({ values }) => values.portal)).toMatchObject([
      { id: PORTAL, values: { key: 'x_customer', name: 'Customer' } },
    ]);
  });

  it('people.all: nobody more than people.list, whatever is asked', async () => {
    const [{ workspace, ids }] = places as [Place];
    const { viewer } = workspace.members;
    const ask = asking(viewer.session, workspace.host, {});
    const of = async (input: Input) => (await ask('views.people.all', input)).data;
    const list = async (input: Input) =>
      ((await ask('people.list', input)).data as { people: { id: string; name: string }[] }).people;
    const asRows = (people: { id: string; name: string }[]) => ({
      rows: people.map(({ id, name }) => ({ id, values: { name } })),
      nextCursor: null,
      hidden: [],
    });
    expect(await of({})).toEqual(asRows(await list({})));
    expect((await list({})).length).toBe(10);
    expect(await of({ limit: 100 })).toEqual(asRows(await list({ limit: 20 })));
    // Up to 100 ids, in the order given, whatever the limit.
    const hundred = [...ids].reverse().slice(0, 100);
    const found = await of({ params: { ids: hundred }, limit: 1 });
    expect(found).toEqual(asRows(await list({ ids: hundred, limit: 1 })));
    expect((found as { rows: Shown[] }).rows.map(({ id }) => id)).toEqual(hundred);

    const refused = async (input: Input) => {
      const { status, data } = await ask('views.people.all', input);
      expect(status, JSON.stringify(input).slice(0, 60)).toBe(422);
      return (data as { data: { issues: { path: string; code: string }[] } }).data.issues;
    };
    expect(await refused({ params: { query: 'x'.repeat(81) } })).toEqual([
      { path: 'params.query', code: 'too_big' },
    ]);
    expect(await refused({ params: { ids: [...hundred, 'one more'] } })).toEqual([
      { path: 'params.ids', code: 'too_big' },
    ]);
    expect(await refused({ sort: [{ column: 'name', dir: 'desc' }] })).toEqual([
      { path: 'sort', code: 'unknown_column' },
    ]);
    // A cursor of this very question, written by hand: the fingerprint is no secret.
    const q = queryFingerprint('people.all', null, [], undefined, { query: null, ids: null });
    const cursor = encodeCursor(q, { k: [], id: ids[0] as string });
    expect(await refused({ cursor })).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
  });

  it('somebody removed a moment ago: gone from both, and refused by both', async () => {
    const [{ workspace }] = places as [Place];
    const { admin } = workspace.members;
    const asLeaver = asking(leaver.session, workspace.host, {});
    const asAdmin = asking(admin.session, workspace.host, {});
    const pairs = [
      ['views.members.all', 'members.list'],
      ['views.members.invitations', 'members.list'],
      ['views.members.seats', 'members.list'],
      ['views.roles.all', 'config.resolved'],
      ['views.people.all', 'people.list'],
    ] as const;
    const rowIds = async () => {
      const { rows } = (
        await asAdmin('views.members.all', {
          limit: 100,
          sort: [{ column: 'joinedAt', dir: 'desc' }],
        })
      ).data as { rows: Shown[] };
      return rows.map(({ id }) => id);
    };
    for (const pair of pairs)
      for (const name of pair) {
        expect((await asLeaver(name, {})).status, name).toBe(200);
      }
    expect(await rowIds()).toContain(leaver.userId);

    const removed = await asAdmin('members.remove', { userId: leaver.userId });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    for (const [view, twin] of pairs) {
      const [mine, theirs] = [await asLeaver(view, {}), await asLeaver(twin, {})];
      expect([view, mine.status, mine.data]).toEqual([view, theirs.status, theirs.data]);
      expect(mine.status).toBeGreaterThanOrEqual(400);
    }
    expect(await rowIds()).not.toContain(leaver.userId);
    const people = { ids: [leaver.userId] };
    const view = (await asAdmin('views.people.all', { params: people })).data as { rows: Shown[] };
    const twin = (await asAdmin('people.list', people)).data as { people: { id: string }[] };
    expect(view.rows.map(({ id }) => id)).toEqual(twin.people.map(({ id }) => id));
  });

  it('nobody signed in is refused as by the twin', async () => {
    const [{ workspace }] = places as [Place];
    const ask = asking(null, workspace.host, {});
    const { status, data } = await ask('members.list', undefined as never);
    expect(status).toBe(401);
    for (const view of VIEWS) {
      expect(await ask(`views.${view}`, {}), view).toEqual({ status, data });
    }
  });

  it('in a preview, also as other roles, the roles are those config.resolved gives', async () => {
    const [, { workspace }] = places as [Place, Place];
    const admin = workspace.members.admin.session;
    const plain = asking(admin, workspace.host, {});
    const draft = await getDraft(workspace.db);
    const body = { grants: {}, rules: {} };
    const applied = await plain('builder.draftApply', {
      expectedRev: draft?.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'role',
            key: 'x_new',
            body: { ...body, name: { en: 'New' } },
          },
        },
        { op: 'update', id: SWEDISH, body: { ...body, name: { en: 'Renamed' } } },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    for (const headers of [
      {},
      { [PREVIEW_HEADER]: '1' },
      { [PREVIEW_HEADER]: '1', [PREVIEW_ROLES_HEADER]: PORTAL },
      { [PREVIEW_HEADER]: '1', [PREVIEW_ROLES_HEADER]: ROLE_IDS.viewer },
    ]) {
      const ask = asking(admin, workspace.host, headers);
      const { config } = (await ask('config.resolved', undefined as never)).data as {
        config: { roles: Role[] };
      };
      const { rows } = (await ask('views.roles.all', { limit: 100 })).data as { rows: Shown[] };
      expect(config.roles.length).toBeGreaterThan(0);
      expect(rows, JSON.stringify(headers)).toEqual(
        config.roles.map(({ id, key, name, audience }) => ({
          id,
          values: { name: inWords(name, 'en'), key, portal: audience === 'portal' },
        })),
      );
    }
  });
});

// ---------- inbox.leads beside inbox.leads.list, and by name beside records.list ----------

describe(`inbox.leads beside inbox.leads.list, seed ${SEED}`, () => {
  const VIEW = 'views.inbox.leads';
  let place: InboxPlace;

  beforeAll(async () => {
    place = await inboxPlace(SEED, 90);
  }, 180_000);

  interface TwinItem {
    row: { id: string; version: number; values: Record<string, unknown> };
    channels: string[];
    lastMessagePreview: string | null;
    lastChannel: string | null;
    lastMessageAt: string | null;
    unreadCount: number;
    lastInboundAt: string | null;
  }
  const seenBy = ({ hidden }: InboxPerson, values: Record<string, unknown>) => {
    for (const name of hidden) {
      // No field of the record: `twinRows` holds the twin to the time and the twin refuses whoever
      // does not see the count; `records.list` has neither.
      if (name === 'lastInboundAt' || name === 'unreadCount') continue;
      expect(values[name] ?? null, `${name} in the twin`).toBeNull();
    }
    return Object.fromEntries(
      Object.entries(values).filter(([name]) => !(hidden as string[]).includes(name)),
    );
  };
  /**
   * The rows of the twin; `name` and `assignee` it gives in the record alone.
   *
   * One value differs, and only so: on a page where no lead has a `lastMessageAt` the twin gives
   * nobody a `lastInboundAt`. What a person sees in a view does not hang on the rest of the page, so
   * the view gives it there to who has it on every other page; `times` counts the times the view alone
   * gives, and those of both.
   */
  const twinRows =
    (person: InboxPerson, times?: { both: number; view: number }) => (data: unknown) => {
      const { items } = data as { items: TwinItem[] };
      const isUntimed = items.every(({ row }) => row.values[FIELD.lastMessageAt] === undefined);
      const mayKnow = !person.hidden.includes('lastInboundAt');
      return items.map(({ row, ...item }) => {
        if (isUntimed || !mayKnow) expect(item.lastInboundAt, 'the time in the twin').toBeNull();
        const lastInboundAt =
          isUntimed && mayKnow
            ? (place.leads.find(({ id }) => id === row.id)?.state.lastInboundAt ?? null)
            : item.lastInboundAt;
        if (times && lastInboundAt !== null) times[isUntimed ? 'view' : 'both'] += 1;
        const values = {
          ...item,
          lastInboundAt,
          name: row.values[FIELD.name] ?? null,
          assignee: row.values[FIELD.assignee] ?? null,
          // The twin says an empty list where the record has no value; the view says none.
          channels: row.values[FIELD.channels] ?? null,
        };
        expect(values.channels ?? []).toEqual(item.channels);
        return { id: row.id, version: row.version, values: seenBy(person, values) };
      });
    };

  const field = (column: string) => ({ field: column });
  const joined = (args: object[]) => {
    if (args.length === 0) return {};
    return { filter: { v: 1, root: args.length === 1 ? args[0] : { op: 'and', args } } };
  };

  it('260 random questions to the end: the same rows, or the same refusal', async () => {
    const rnd = prng(SEED);
    const everybody = Object.values(place.people);
    const seen = { rows: 0, later: 0, empty: 0 };
    const times = { both: 0, view: 0 };
    const asked = new Map<string, number>();
    const count = (key: string) => asked.set(key, (asked.get(key) ?? 0) + 1);
    for (let round = 0; round < 260; round++) {
      const person = everybody[round] ?? rnd.pick(everybody);
      const twin: { channel?: string; assignee?: string | null } = {};
      const args: object[] = [];
      // Everybody asks once for the whole list.
      const chosen = (chance: number) => round >= everybody.length && rnd.next() < chance;
      if (chosen(0.35)) {
        twin.channel = rnd.pick(CHANNELS);
        args.push({ op: 'hasAny', left: field('channels'), right: [{ value: twin.channel }] });
      }
      if (chosen(0.4)) {
        const { admin, desk, limited } = place.people;
        twin.assignee = rnd.pick([null, admin.userId, desk.userId, limited.userId, 'nobody']);
        const value = { value: twin.assignee };
        args.push(
          rnd.pick(
            twin.assignee === null
              ? [{ op: 'empty', arg: field('assignee') }]
              : [
                  { op: 'eq', left: field('assignee'), right: value },
                  { op: 'eq', left: value, right: field('assignee') },
                  { op: 'in', left: field('assignee'), right: [value] },
                ],
          ),
        );
      }
      const limit = rnd.pick(args.length === 0 ? [17, 25, 50] : [2, 7, 25, 50]);
      const wrong = chosen(0.03) && { cursor: 'x' };
      const sort = rnd.pick([undefined, [], [{ column: 'lastMessageAt', dir: 'desc' }]]);
      const view: Input = { ...joined(args), ...(sort && { sort }), limit, ...wrong };
      const result = await compareTwins({
        what: `seed ${SEED}, round ${round}, ${person.name}: ${JSON.stringify(view)}`,
        ask: person.ask,
        view: { procedure: VIEW, input: view },
        twin: {
          procedure: 'inbox.leads.list',
          input: { ...(args.length > 0 && { filter: twin }), limit, ...wrong },
        },
        rowsOf: twinRows(person, times),
        hidden: person.hidden,
        pages: 200,
      });
      if ('refused' in result) {
        count(`${person.name}: ${result.refused}`);
        continue;
      }
      count(person.name);
      if (result.rows > 0) seen.rows += 1;
      else seen.empty += 1;
      if (result.pages > 1) seen.later += 1;
      if (round < everybody.length) {
        const theirs = place.leads.filter((lead) => person.reads?.(lead)).length;
        expect(result.rows, person.name).toBe(theirs);
        expect(theirs, person.name).toBeGreaterThan(5);
      }
    }
    expect(seen.rows).toBeGreaterThan(100);
    expect(seen.later).toBeGreaterThan(60);
    expect(seen.empty).toBeGreaterThan(3);
    // The one difference is met, and it is rare: nearly every time is that of the twin.
    expect(times.view).toBeGreaterThan(0);
    expect(times.both).toBeGreaterThan(20 * times.view);
    for (const { name } of everybody) {
      const codes = ['FORBIDDEN', 'VALIDATION'].filter((code) => asked.has(`${name}: ${code}`));
      if (name === 'limited') expect([asked.has(name), codes]).toEqual([false, ['FORBIDDEN']]);
      // The order of the twin tells the hidden time, so both refuse the whole question.
      else if (name === 'timeless')
        expect([asked.has(name), codes]).toEqual([false, ['VALIDATION']]);
      else expect(asked.has(name), name).toBe(true);
    }
    // A filter by a hidden field, and what neither of them takes.
    expect(asked.get('blind: VALIDATION')).toBeGreaterThan(3);
    expect(asked.has('admin: VALIDATION')).toBe(true);
  }, 240_000);

  it('80 random questions by name: the rows records.list gives', async () => {
    const rnd = prng(SEED + 1);
    const states = new Map(place.leads.map(({ id, state }) => [id, state]));
    const everybody = Object.values(place.people);
    const answered = new Map<string, number>();
    for (let round = 0; round < 80; round++) {
      const person = rnd.pick(everybody);
      const sort = [{ column: 'name', dir: rnd.pick(['asc', 'desc']) }];
      if (rnd.next() < 0.4) sort.push({ column: 'lastMessageAt', dir: rnd.pick(['asc', 'desc']) });
      if (rnd.next() < 0.2) sort.reverse();
      const text = rnd.pick(['ann', 'ö', '%', 'berg', '']);
      const names = rnd.pick([
        [],
        [(name: string) => ({ op: 'contains', left: field(name), right: { value: text } })],
        [
          (name: string) => ({
            op: 'not',
            arg: { op: 'eq', left: field(name), right: field(name) },
          }),
        ],
        [(name: string) => ({ op: 'gt', left: field(name), right: { value: text } })],
      ] as ((name: string) => object)[][]);
      const limit = rnd.pick([7, 25, 100]);
      const result = await compareTwins({
        what: `seed ${SEED + 1}, round ${round}, ${person.name}: ${JSON.stringify([sort, names.map((of) => of('name')), limit])}`,
        ask: person.ask,
        view: { procedure: VIEW, input: { ...joined(names.map((of) => of('name'))), sort, limit } },
        twin: {
          procedure: 'records.list',
          input: {
            typeId: LEAD,
            ...joined(names.map((of) => of(FIELD.name))),
            sort: sort.map(({ column, dir }) => ({ field: FIELD[column as FieldColumn], dir })),
            limit,
          },
        },
        rowsOf: (data) =>
          (data as { rows: TwinItem['row'][] }).rows.map(({ id, version, values }) => {
            const own = Object.entries(FIELD).map(([name, of]) => [name, values[of] ?? null]);
            const all = { ...Object.fromEntries(own), ...states.get(id) };
            return { id, version, values: seenBy(person, all) };
          }),
        hidden: person.hidden,
      });
      const key = 'refused' in result ? `${person.name}: ${result.refused}` : person.name;
      answered.set(key, (answered.get(key) ?? 0) + 1);
    }
    for (const name of [
      'admin',
      'desk',
      'branch',
      'timeless',
      'preview',
      'textless',
      'messageless',
    ]) {
      expect(answered.get(name), name).toBeGreaterThan(1);
    }
    for (const name of ['timeless', 'blind']) {
      expect(answered.has(`${name}: VALIDATION`), name).toBe(true);
    }
    expect(answered.has('blind')).toBe(false);
  }, 120_000);

  it('when the customer last wrote: told by neither to who may not read the text of messages', async () => {
    const { textless, messageless, admin, limited } = place.people;
    // Nobody gave them a lead.
    const nobody = limited.userId;
    const twinTimes = async ({ ask }: InboxPerson) => {
      const { status, data } = await ask('inbox.leads.list', { limit: 50 });
      expect(status).toBe(200);
      return (data as { items: TwinItem[] }).items.filter((item) => item.lastInboundAt !== null);
    };
    expect((await twinTimes(admin)).length).toBeGreaterThan(5);
    for (const person of [textless, messageless]) {
      expect(await twinTimes(person), person.name).toEqual([]);
      // An empty page hides the same.
      for (const [filter, root] of [
        [{}, null],
        [{ assignee: nobody }, { op: 'eq', left: field('assignee'), right: { value: nobody } }],
      ] as const) {
        const result = await compareTwins({
          what: person.name,
          ask: person.ask,
          view: { procedure: VIEW, input: { ...joined(root ? [root] : []), limit: 50 } },
          twin: { procedure: 'inbox.leads.list', input: { filter, limit: 50 } },
          rowsOf: twinRows(person),
          hidden: ['lastInboundAt'],
        });
        expect(result).toMatchObject({ rows: root ? 0 : place.leads.length });
      }
    }
  });

  it('leads merged into another one are left out, as by the twin', async () => {
    const { tenantId } = place.workspace;
    const { store } = await inboxRecords(tenantId);
    // Two that a merge moved, and one whose status somebody set by hand: the inbox knows of no merge.
    // The one kept is made between the two, so that a merge names it first once and second once.
    const [moved, kept, other, byHand] = place.leads.map(({ id }) => id) as [
      string,
      string,
      string,
      string,
    ];
    const statusTo = async (status: string) => {
      for (const id of [moved, other, byHand]) {
        const row = await store.get(LEAD, id);
        await store.update(LEAD, id, {
          expectedVersion: (row as { version: number }).version,
          values: { [STATUS]: status },
        } as never);
      }
    };
    const bind = (binding: object) =>
      place.asOwner(
        `update tenant.inbox_settings set lead_binding = $2::jsonb
          where tenant_id = $1::uuid returning 1`,
        [JSON.stringify(binding)],
      );
    await statusTo('merged');
    await place.asOwner(
      `insert into tenant.inbox_merge_suggestions
         (tenant_id, id, type_id, lead_id, other_lead_id, reason, state, keep_lead_id)
       select $1::uuid, s.id, $2::uuid, least(s.lead, $5::uuid), greatest(s.lead, $5::uuid),
              'member', 'merged', $5::uuid
         from unnest($3::uuid[], $4::uuid[]) as s(id, lead)`,
      [LEAD, [newId(), newId()], [moved, other], kept],
    );
    expect(
      await bind({ typeId: LEAD, statusFieldId: STATUS, values: { merged: 'merged' } }),
    ).toHaveLength(1);
    try {
      const gone = new Map<string, number>();
      for (const person of Object.values(place.people)) {
        for (const limit of [3, 50]) {
          const result = await compareTwins({
            what: `${person.name}, ${limit}`,
            ask: person.ask,
            view: { procedure: VIEW, input: { limit } },
            twin: { procedure: 'inbox.leads.list', input: { limit } },
            rowsOf: twinRows(person),
            hidden: person.hidden,
          });
          if ('refused' in result) continue;
          const theirs = place.leads.filter((lead) => person.reads?.(lead)).length;
          gone.set(person.name, theirs - result.rows);
        }
      }
      expect(gone.get('admin')).toBe(3);
      // The status is hidden from them: they do not see what only the status says.
      expect(gone.get('blind')).toBe(2);
      // One a page: where a merged lead stood, both give an empty page and go on.
      const { blind } = place.people;
      const single = await compareTwins({
        what: 'blind, 1',
        ask: blind.ask,
        view: { procedure: VIEW, input: { limit: 1 } },
        twin: { procedure: 'inbox.leads.list', input: { limit: 1 } },
        rowsOf: twinRows(blind),
        hidden: blind.hidden,
        pages: 200,
      });
      const all = place.leads.length;
      expect(single).toEqual({ pages: all, rows: all - 2 });
      // Also in another order, which the twin does not have.
      const byName = await place.people.timeless.ask(VIEW, {
        sort: [{ column: 'name', dir: 'asc' }],
        limit: 100,
      });
      const ids = (byName.data as { rows: { id: string }[] }).rows.map(({ id }) => id);
      expect(ids).toHaveLength(place.leads.length - 3);
      for (const id of [moved, other, byHand]) expect(ids).not.toContain(id);
    } finally {
      await bind({});
      await statusTo('new');
    }
  }, 60_000);

  it('is refused with the feature off, as its twin', async () => {
    const { workspace } = place;
    const { session } = workspace.members.admin;
    await overrideFeatures(workspace.tenantId, { 'inbox.core': false });
    try {
      const fresh = testApp({ now: () => Date.now() + 120_000 });
      for (const procedure of [VIEW, 'inbox.leads.list']) {
        const { status, data } = await fresh.as(session, workspace.host).call(procedure, {});
        expect([status, (data as { code: string }).code]).toEqual([404, 'NOT_FOUND']);
      }
    } finally {
      await overrideFeatures(workspace.tenantId, { 'inbox.core': true });
    }
  });
});
