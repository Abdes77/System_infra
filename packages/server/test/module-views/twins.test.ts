// Each view beside the procedure it stands for (autobuild/SPEC.md Q60.27): the same person, asking
// both for the same, gets the same rows in the same order with the same values, or the same refusal.
// A later view adds its own `describe` with `compareTwins` (./support.ts). The people, the filters
// and the pages are random, from one seed.
import type { ConfigObject } from '@erp/config';
import { uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type TestSession, testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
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
