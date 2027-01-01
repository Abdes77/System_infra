// `personalData.export` (autobuild/SPEC.md Q47.210): what members wrote for themselves, about a
// record or by one member, given to staff for the person who asks. It answers what the database
// holds, in pages; the workspace's log is told before anything is read, on every page; and neither
// that log nor the staff log says whether there was anything.
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { AUDIT_LOG_SOURCE, authDb, type Row } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pagesPart } from '../../server/src/personal/parts/pages.ts';
import { rowsOf } from '../../server/test/notifications/support.ts';
import {
  addField,
  type Desk,
  fieldRows,
  logged,
  member,
  type OwnTenant,
  ownTenant,
  purgeOwnTenants,
  record,
  seedFields,
  sql,
  TYPE,
  valueRows,
  valuesOf,
} from '../../server/test/personal/own-support.ts';
import { changesSomething, summarizeInput } from '../src/audit.ts';
import { setStaffTenantAccessForTests } from '../src/tenant-access.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const EXPORT = 'personalData.export';
const LIMIT = 1_000_000;

const staff = staffApp();
let owner: StaffTestSession;
let support: StaffTestSession;
let t: OwnTenant;
let other: OwnTenant;
beforeAll(async () => {
  [owner, support, t, other] = await Promise.all([
    signInStaff('owner'),
    signInStaff('support'),
    ownTenant(),
    ownTenant(),
  ]);
}, 60_000);
afterEach(() => setStaffTenantAccessForTests(null));
afterAll(purgeOwnTenants);

type Asked = Record<string, string>;
const about = (recordId: string, at = t): Asked => ({
  tenantId: at.tenantId,
  typeId: TYPE,
  recordId,
});
const of = (userId: string, at = t): Asked => ({ tenantId: at.tenantId, userId });
const ask = (input: unknown, who = owner) => staff.call(EXPORT, input, who.cookie);

interface Value {
  userId: string;
  fieldId: string;
  value: unknown;
}
interface Page {
  kind: string;
  values: Value[];
  fields: { fields: { id: string }[]; values: { recordId: string; data: unknown }[] } | null;
  pages: unknown;
  next: string | null;
}
async function answered(input: unknown): Promise<Page> {
  const res = await ask(input);
  expect(res.status, JSON.stringify(res.data).slice(0, 500)).toBe(200);
  return res.data as Page;
}
/** Every page until `next` is null. */
async function allPages(input: Asked): Promise<Page[]> {
  const pages: Page[] = [];
  let next: string | null = null;
  do {
    const page: Page = await answered(next === null ? input : { ...input, cursor: next });
    pages.push(page);
    next = page.next;
    if (pages.length > 100) throw new Error('the pages have no end');
  } while (next !== null);
  return pages;
}
const bytesOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');

/** The rows `staff_access.*` in the tenant's log, every column as text but those of the moment. */
const tenantRows = (at = t): Promise<Row[]> =>
  rowsOf(
    at.tenantId,
    `select (to_jsonb(a) - 'id' - 'at' - 'request_id')::text as row from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action like 'staff\\_access.%' order by a.at, a.id`,
    [at.tenantId],
  );
/** The rows of this procedure in the staff log about the tenant, in the same way. */
const staffRows = (at = t): Promise<Row[]> =>
  authDb('admin').query(
    `select (to_jsonb(a) - 'id' - 'at' #- '{detail,requestId}')::text as row
       from platform.staff_audit a
      where a.action = $1 and a.target = $2 order by a.at, a.id`,
    [EXPORT, `tenant:${at.tenantId}`],
  );
/** What `fn` added to the two logs. */
async function written(fn: () => Promise<unknown>, at = t) {
  const before = [(await tenantRows(at)).length, (await staffRows(at)).length] as const;
  await fn();
  return {
    tenant: (await tenantRows(at)).slice(before[0]).map((row) => String(row.row)),
    staff: (await staffRows(at)).slice(before[1]).map((row) => String(row.row)),
  };
}
const NONE = { tenant: [], staff: [] };

const people = (count: number): string[] => Array.from({ length: count }, () => newId()).sort();
/** A row for each user on the record, past the store. */
const plant = (
  recordId: string,
  userIds: readonly string[],
  data: unknown = { [newId()]: 'note' },
) =>
  sql(
    t,
    `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
     select $1::uuid, $2::uuid, $3::uuid, id, $5::jsonb from unnest($4::uuid[]) id`,
    [t.tenantId, TYPE, recordId, userIds, JSON.stringify(data)],
  );
/** A row of the user on `count` new records, past the store; the ids in order. */
async function plantRecords(me: Desk, count: number, data: unknown = { [newId()]: 'note' }) {
  const ids = people(count);
  await sql(
    t,
    `insert into tenant.personal_values (tenant_id, type_id, record_id, user_id, data)
     select $1::uuid, $2::uuid, id, $3::uuid, $5::jsonb from unnest($4::uuid[]) id`,
    [t.tenantId, TYPE, me.userId, ids, JSON.stringify(data)],
  );
  return ids;
}
/** A member with a field and a note on the record, as the app writes it. */
async function note(recordId: string, text: string, at = t) {
  const me = member(at);
  const field = (await addField(me)).id;
  await valuesOf(me).set(TYPE, recordId, { [field]: text });
  return { me, field };
}

describe('personalData.export: what it answers', () => {
  it("personal data 1: every member's own values on a record, and nobody else's", async () => {
    const [id, second] = [await record(t), await record(t)];
    const notes = [await note(id, 'one'), await note(id, 'two')];
    await note(second, 'elsewhere');
    await note(await record(other), 'another workspace', other);
    const page = await answered(about(id));
    expect(page).toEqual({
      kind: 'record',
      values: notes
        .map(({ me, field }, i) => ({
          userId: me.userId,
          fieldId: field,
          label: 'My note',
          type: 'longText',
          options: [],
          value: ['one', 'two'][i],
          removed: false,
        }))
        .sort((a, b) => (a.userId < b.userId ? -1 : 1)),
      next: null,
    });
  });

  it('personal data 2: everything one member made for themselves, and nothing of a colleague', async () => {
    const id = await record(t);
    const { me, field } = await note(id, 'mine');
    await note(id, 'of a colleague');
    const page = await answered(of(me.userId));
    expect(page).toMatchObject({
      kind: 'member',
      layout: null,
      fields: {
        fields: [{ id: field, typeId: TYPE, label: 'My note', removedAt: null }],
        values: [{ typeId: TYPE, recordId: id, data: { [field]: 'mine' } }],
      },
      pages: null,
      share: null,
      next: null,
    });
    expect(page.fields?.fields).toHaveLength(1);
    expect(page.fields?.values).toHaveLength(1);
  });

  it('personal data 3: a record of 1,001 members, page after page, is what the database holds', async () => {
    const id = newId();
    const users = people(1001);
    await plant(id, users);
    const pages = await allPages(about(id));
    expect(pages.map((page) => page.values.length)).toEqual([500, 500, 1]);
    expect(pages.flatMap((page) => page.values.map((value) => value.userId))).toEqual(users);
  });

  it('personal data 4: a member with more than a page of both lists is what the database holds', async () => {
    const me = member(t);
    await seedFields(me, 501);
    await plantRecords(me, 1100);
    const pages = await allPages(of(me.userId));
    const places = pages.map((page) => page.next?.split('/')[0] ?? null);
    // The place stands in the fields, then inside the values, then is none.
    expect(places).toEqual(['fields:fields', 'fields:values', 'fields:values', null]);
    const fields = pages.flatMap((page) => page.fields?.fields ?? []);
    expect(fields.map((field) => field.id)).toEqual(
      (await fieldRows(me)).map((field) => field.id).sort(),
    );
    const values = pages.flatMap((page) => page.fields?.values ?? []);
    expect(values.map((row) => [row.recordId, row.data])).toEqual(
      (await valueRows(me)).map((row) => [row.record_id, row.data]),
    );
  });

  it('personal data 5: a page of either form ends by its bytes', async () => {
    const id = newId();
    const users = people(20);
    const data = { [newId()]: 'x'.repeat(60_000) };
    await plant(id, users, data);
    const record = await allPages(about(id));
    expect(record.map((page) => page.values.length)).toEqual([16, 4]);
    expect(record.flatMap((page) => page.values.map((value) => value.userId))).toEqual(users);
    const me = member(t);
    const ids = await plantRecords(me, 20, data);
    const own = await allPages(of(me.userId));
    expect(own.map((page) => page.fields?.values.length)).toEqual([16, 4]);
    expect(own.flatMap((page) => page.fields?.values.map((row) => row.recordId))).toEqual(ids);
    for (const page of [...record, ...own]) expect(bytesOf(page)).toBeLessThanOrEqual(LIMIT);
  });

  it('personal data 6: a page that ends between two parts goes on with the next one', async () => {
    const me = member(t);
    const ids = await plantRecords(me, 16, { [newId()]: 'x'.repeat(60_000) });
    // The part `pages` has no table yet: here it has one thing that does not fit any more.
    const thing = { title: 'p'.repeat(500_000) };
    pagesPart.export = async (_tx, who) => ({
      data: who.userId === me.userId ? [thing] : null,
      next: null,
    });
    try {
      const pages = await allPages(of(me.userId));
      expect(pages.map((page) => page.next)).toEqual(['pages:', null]);
      expect(pages[0]?.fields?.values.map((row) => row.recordId)).toEqual(ids);
      expect(pages.map((page) => page.pages)).toEqual([null, [thing]]);
      expect(pages[1]?.fields).toBeNull();
    } finally {
      delete pagesPart.export;
    }
  });

  it('personal data 7: unknown and without anything are one answer: empty', async () => {
    const noRecord = { kind: 'record', values: [], next: null };
    expect(await answered(about(newId()))).toEqual(noRecord);
    expect(await answered(about(await record(t)))).toEqual(noRecord);
    expect(await answered({ ...about(newId()), typeId: newId() })).toEqual(noRecord);
    const noMember = {
      kind: 'member',
      layout: null,
      fields: null,
      pages: null,
      share: null,
      next: null,
    };
    expect(await answered(of(newId()))).toEqual(noMember);
    // Somebody of this workspace, and something of the other one, asked for at the wrong place.
    const id = await record(other);
    const { me } = await note(id, 'elsewhere', other);
    expect(await answered(of(me.userId))).toEqual(noMember);
    expect(await answered(about(id))).toEqual(noRecord);
  });

  it('personal data 8: who left the workspace is answered as long as their rows stand', async () => {
    // Nobody of these tests is a member by the sign-in tables: what counts are the rows.
    const { me } = await note(await record(t), 'left behind');
    const members = await authDb('admin').query(
      'select 1 from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [t.tenantId, me.userId],
    );
    expect(members).toEqual([]);
    expect(JSON.stringify(await answered(of(me.userId)))).toContain('left behind');
  });

  it('personal data 9: an id in capitals is the same id', async () => {
    const id = await record(t);
    const { me } = await note(id, 'found');
    const upper = (input: Asked) =>
      Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value.toUpperCase()]));
    expect((await answered(upper(about(id)))).values).toHaveLength(1);
    expect((await answered(upper(of(me.userId)))).fields?.values).toHaveLength(1);
  });
});

describe('personalData.export: what the two logs hold', () => {
  it('personal data 10: one row in each, without the record in the workspace and without a count', async () => {
    const id = await record(t);
    await note(id, 'SENTINEL');
    const rows = await written(() => answered(about(id)));
    expect(rows.tenant.map((row) => JSON.parse(row))).toEqual([
      {
        tenant_id: t.tenantId,
        actor_user_id: null,
        actor_staff_id: owner.staffId,
        action: 'staff_access.export',
        object_kind: 'tenant',
        object_id: t.tenantId,
        detail: { procedure: EXPORT, staffName: 'owner' },
      },
    ]);
    expect(rows.staff.map((row) => JSON.parse(row))).toEqual([
      {
        staff_id: owner.staffId,
        action: EXPORT,
        target: `tenant:${t.tenantId}`,
        detail: { input: about(id), typeId: TYPE, recordId: id },
      },
    ]);
  });

  it('personal data 11: about a record: byte for byte the same with and without anything', async () => {
    const id = await record(t);
    const without = await written(() => answered(about(id)));
    await note(id, 'there is something now');
    const withSome = await written(() => answered(about(id)));
    expect(withSome).toEqual(without);
    expect([withSome.tenant.length, withSome.staff.length]).toEqual([1, 1]);
  });

  it('personal data 12: of a member: the same with and without, and for one who never was', async () => {
    const me = member(t);
    const without = await written(() => answered(of(me.userId)));
    await addField(me);
    const withSome = await written(() => answered(of(me.userId)));
    expect(withSome).toEqual(without);
    expect(JSON.parse(withSome.staff[0] as string).detail).toEqual({
      input: of(me.userId),
      userId: me.userId,
    });
    const nobody = await written(() => answered(of(newId())));
    // The workspace is told the same of a member as of a record.
    const aRecord = await written(() => answered(about(newId())));
    expect(nobody.tenant).toEqual(without.tenant);
    expect(aRecord.tenant).toEqual(without.tenant);
  });

  it('personal data 13: each page of a record leaves both rows, all alike', async () => {
    const id = newId();
    await plant(id, people(1001));
    const rows = await written(() => allPages(about(id)));
    expect([rows.tenant.length, rows.staff.length]).toEqual([3, 3]);
    expect(new Set(rows.tenant).size).toBe(1);
    expect(new Set(rows.staff).size).toBe(1);
    expect(rows.staff[0]).not.toContain('cursor');
    // And they are those of an answer that had nothing.
    const one = await written(() => answered(about(newId())));
    expect(one.tenant[0]).toBe(rows.tenant[0]);
    expect(Object.keys(JSON.parse(one.staff[0] as string).detail).sort()).toEqual(
      Object.keys(JSON.parse(rows.staff[0] as string).detail).sort(),
    );
  });

  it('personal data 14: each page of a member leaves both rows, all alike', async () => {
    const me = member(t);
    await seedFields(me, 501);
    await plantRecords(me, 600);
    const rows = await written(() => allPages(of(me.userId)));
    expect([rows.tenant.length, rows.staff.length]).toEqual([3, 3]);
    expect(new Set(rows.tenant).size).toBe(1);
    expect(new Set(rows.staff).size).toBe(1);
    expect(rows.staff[0]).not.toContain('cursor');
  });

  it('personal data 15: the cursor is left out of this summary whole, and kept in any other', () => {
    expect(summarizeInput({ userId: 'u', cursor: 'c' }, EXPORT)).toEqual({ userId: 'u' });
    expect(summarizeInput({ userId: 'u', cursor: 'c' }, 'audit.list')).toEqual({
      userId: 'u',
      cursor: 'c',
    });
  });

  it('personal data 16: no content, and no id a colleague could use, in a line of the console', async () => {
    const id = await record(t);
    const { me, field } = await note(id, 'SENTINEL');
    const said = await logged(async () => {
      await answered(about(id));
      await answered(of(me.userId));
      await ask({ ...about(id), cursor: 'SENTINEL' });
    });
    for (const secret of ['SENTINEL', id, me.userId, field]) expect(said).not.toContain(secret);
  });
});

describe('personalData.export: the row first, then the reading', () => {
  it('personal data 17: what is read is what stands once the row is being written', async () => {
    const id = newId();
    const me = member(t);
    const field = (await addField(me)).id;
    for (const input of [about(id), of(me.userId)]) {
      const text = `written meanwhile ${newId()}`;
      const userId = 'userId' in input ? me.userId : newId();
      setStaffTenantAccessForTests({
        write: async () => {
          await plant('userId' in input ? newId() : id, [userId], { [field]: text });
        },
      });
      expect(JSON.stringify(await answered(input))).toContain(text);
    }
  });

  it('personal data 18: the row is committed when the database is handed out, on a later page too', async () => {
    const id = newId();
    await plant(id, people(501));
    const before = (await tenantRows()).length;
    const seen: number[] = [];
    const looks: Promise<unknown>[] = [];
    setStaffTenantAccessForTests({
      opened: (entry) => {
        expect(entry).toMatchObject({ access: 'export', role: 'admin', procedure: EXPORT });
        looks.push(tenantRows().then((rows) => seen.push(rows.length - before)));
      },
    });
    const first = await answered(about(id));
    await Promise.all(looks);
    await answered({ ...about(id), cursor: first.next });
    await Promise.all(looks);
    expect(seen).toEqual([1, 2]);
  });

  it('personal data 19: when the row cannot be written nothing is answered, opened or logged', async () => {
    const id = await record(t);
    const { me } = await note(id, 'SENTINEL');
    const opened: unknown[] = [];
    setStaffTenantAccessForTests({
      write: () => Promise.reject(new Error('the log row cannot be written (test)')),
      opened: (entry) => void opened.push(entry),
    });
    await logged(async () => {
      for (const input of [about(id), of(me.userId)]) {
        const rows = await written(async () => {
          const res = await ask(input);
          expect(res.status).toBeGreaterThanOrEqual(500);
          expect(JSON.stringify(res.data)).not.toContain('SENTINEL');
        });
        expect(rows).toEqual(NONE);
      }
    });
    expect(opened).toEqual([]);
  });
});

describe('personalData.export: who may not, and what is refused', () => {
  const refused = async (input: unknown, status: number, body: unknown, at = t) => {
    const rows = await written(async () => {
      const res = await ask(input);
      expect(res.status, JSON.stringify(res.data)).toBe(status);
      expect(res.data).toMatchObject(body as object);
    }, at);
    return rows;
  };
  const issue = (...issues: { path: string; code: string }[]) => ({
    code: 'VALIDATION',
    data: { issues },
  });

  it('personal data 20: it has the right of `tenants.export`, and is a use worth its row', async () => {
    const metaOf = (path: string) =>
      contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta;
    expect(metaOf(EXPORT)).toEqual({ feature: 'admin.core', permission: 'tenants.write' });
    expect(metaOf(EXPORT)).toEqual(metaOf('tenants.export'));
    expect(changesSomething(EXPORT)).toBe(true);
  });

  it('personal data 21: support staff and nobody signed in are refused, unlogged', async () => {
    const id = await record(t);
    await note(id, 'SENTINEL');
    const rows = await written(async () => {
      const res = await ask(about(id), support);
      expect(res).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
      const nobody = await adminTestApp({ session: null }).call(EXPORT, about(id));
      expect(nobody.status).toBe(401);
      expect(JSON.stringify([res, nobody])).not.toContain('SENTINEL');
    });
    expect(rows).toEqual(NONE);
  });

  it('personal data 22: one record or one member, never both, neither or more', async () => {
    const both = { ...about(newId()), ...of(newId()) };
    for (const input of [
      both,
      { tenantId: t.tenantId },
      { tenantId: t.tenantId, typeId: TYPE },
      { ...about(newId()), limit: 5 },
      { ...of(newId()), recordId: newId() },
      { ...of(newId()), cursor: 5 },
      undefined,
    ]) {
      const rows = await written(async () => {
        expect((await ask(input)).status, JSON.stringify(input)).toBe(400);
      });
      expect(rows).toEqual(NONE);
    }
  });

  it('personal data 23: a malformed id is named by its path, before anything is opened', async () => {
    for (const [input, paths] of [
      [{ ...about('x') }, ['recordId']],
      [{ ...about(newId()), typeId: 'x' }, ['typeId']],
      [of('x'), ['userId']],
      [{ tenantId: 'x', userId: `${newId()} ` }, ['tenantId', 'userId']],
    ] as const) {
      const issues = paths.map((path) => ({ path, code: 'invalid_id' }));
      expect(await refused(input, 422, issue(...issues))).toEqual(NONE);
    }
  });

  it('personal data 24: a place of another form is refused; the workspace saw the staff member come', async () => {
    const id = newId();
    for (const input of [
      { ...about(newId()), cursor: '' },
      { ...about(newId()), cursor: 'x' },
      { ...about(newId()), cursor: `fields:fields/${id}` },
      { ...of(newId()), cursor: '' },
      { ...of(newId()), cursor: id },
      { ...of(newId()), cursor: 'fields:values/x/y' },
      { ...of(newId()), cursor: 'nothing:' },
    ]) {
      const rows = await refused(input, 422, issue({ path: 'cursor', code: 'invalid' }));
      expect([rows.tenant.length, rows.staff.length]).toEqual([1, 0]);
      expect(rows.tenant[0]).not.toContain('cursor');
    }
  });

  it('personal data 25: an unknown workspace is NOT_FOUND', async () => {
    const input = { ...of(newId()), tenantId: newId() };
    expect(await refused(input, 404, { code: 'NOT_FOUND' })).toEqual(NONE);
  });

  it('personal data 26: a workspace another region serves is refused, unlogged', async () => {
    const at = await ownTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenants set region = 'na' where id = $1::uuid`, [at.tenantId]),
    );
    const conflict = { code: 'CONFLICT', data: { reason: 'other_region' } };
    expect(await refused(of(newId(), at), 409, conflict, at)).toEqual(NONE);
    expect(await refused(about(newId(), at), 409, conflict, at)).toEqual(NONE);
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenants set region = 'eu' where id = $1::uuid`, [at.tenantId]),
    );
  });

  it('personal data 27: while a deletion runs it is refused, unlogged', async () => {
    const at = await ownTenant();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, lease_until)
         values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day',
                 now() + interval '1 day')`,
        [newId(), at.tenantId],
      ),
    );
    try {
      const conflict = { code: 'CONFLICT', data: { reason: 'deletion_running' } };
      expect(await refused(of(newId(), at), 409, conflict, at)).toEqual(NONE);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.tenant_operations where tenant_id = $1::uuid', [at.tenantId]),
      );
    }
  });

  it('personal data 28: while a restore is open it is refused, unlogged; a dry run does not matter', async () => {
    const at = await ownTenant();
    const preview = newId();
    const run = (id: string, dry: boolean) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_restore_runs
             (id, tenant_id, at, dry_run, preview_id, reason, requested_by, via)
           values ($1::uuid, $2::uuid, now(), $3, $4::uuid, 'personal data', $5::uuid, 'api')`,
          [id, at.tenantId, dry, dry ? null : preview, owner.staffId],
        ),
      );
    const clear = () =>
      withConn('migrator', 'platform', (c) =>
        c
          .query(
            `delete from platform.tenant_restore_runs where tenant_id = $1::uuid and not dry_run`,
            [at.tenantId],
          )
          .then(() =>
            c.query('delete from platform.tenant_restore_runs where tenant_id = $1::uuid', [
              at.tenantId,
            ]),
          ),
      );
    try {
      await run(preview, true);
      await answered(of(newId(), at));
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.tenant_restore_runs set state = 'done', finished_at = now()
            where id = $1::uuid`,
          [preview],
        ),
      );
      await run(newId(), false);
      const conflict = { code: 'CONFLICT', data: { reason: 'restore_open' } };
      expect(await refused(of(newId(), at), 409, conflict, at)).toEqual(NONE);
    } finally {
      await clear();
    }
  });
});
