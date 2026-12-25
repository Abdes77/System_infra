// Which record or person a name means (docs/design/part-46.md D6): on a tenant with the CRM
// template, through each member's own record store.
import type { ConfigObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { saveOrgUnit, setUserRoles } from '@erp/permissions/server';
import { listEntities } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type PermitSchema,
  readPermit,
  resolveName,
  resolveNames,
  resolvePerson,
} from '../../src/assistant/index.ts';
import { nameKey } from '../../src/assistant/permit.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { entityName } from '../../src/money/entity-names.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { seedTenant } from '../../src/testing.ts';
import { COMPANY, crmWorkspace, DEAL, NAME, objectOf, STAGE } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { contextOf } from './support.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const QUALIFIED = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'qualified' } } },
};
const NONE = { kind: 'none' };
const UNCLEAR = { kind: 'unclear' };

let admin: TenantContext;
let limited: TenantContext;
/** Reads deals of the stage "qualified" only. */
let partial: TenantContext;

const company = async (name: string): Promise<string> =>
  (await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: name } })).id;
const nameUser = (id: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $2 where id = $1::uuid', [id, name]),
  );
/** The context with one of its parts changed. */
const withPart = (part: Partial<TenantContext>): TenantContext => ({ ...admin, ...part });

beforeAll(async () => {
  const role = {
    id: newId(),
    kind: 'role',
    key: 'x_resolve_partial',
    rev: 1,
    body: { name: { en: 'Partial' }, grants: {}, rules: { [DEAL]: { read: QUALIFIED } } },
  } as ConfigObject;
  const w = await crmWorkspace('standard', [role]);
  const actor = { userId: null, staffId: null, requestId: 'resolve-seed' };
  await setUserRoles(w.db, actor, w.mover.userId, [role.id]);
  admin = await contextOf(w.members.admin.session, w.host);
  limited = await contextOf(w.members.limited.session, w.host);
  partial = await contextOf(w.mover.session, w.host);
}, 180_000);

describe('resolveName', () => {
  it('finds the one record with that label, case and outer spaces aside', async () => {
    const id = await company('Årsta Bygg');
    await company('Årsta Bygg Nord');
    for (const name of ['Årsta Bygg', 'årsta BYGG', '  Årsta Bygg ']) {
      expect(await resolveName(admin, COMPANY, name), name).toEqual({ kind: 'one', id });
    }
  });

  it('finds none by a part of a name: "Bo" is not "Bosch"', async () => {
    const id = await company('Bosch');
    expect(await resolveName(admin, COMPANY, 'Bo')).toEqual(NONE);
    expect(await resolveName(admin, COMPANY, 'Bosch')).toEqual({ kind: 'one', id });
    expect(await resolveName(admin, COMPANY, 'Nobody Ltd')).toEqual(NONE);
    expect(await resolveName(admin, COMPANY, 'B%')).toEqual(NONE);
  });

  it('is unclear for two with the same label', async () => {
    await company('Twin');
    await company('TWIN');
    expect(await resolveName(admin, COMPANY, 'Twin')).toEqual(UNCLEAR);
  });

  it('F-53: is unclear beside one that only looks the same, and for one that is not equal', async () => {
    await company('Look AB');
    expect(await resolveName(admin, COMPANY, 'Look AB')).toMatchObject({ kind: 'one' });
    for (const [name, twin] of [
      ['Look AB', 'Look\u00a0AB'],
      ['Seen AB', 'Seen  AB'],
      ['Caf\u00e9 Nord', 'Cafe\u0301 Nord'],
      ['Mark Co', 'Mark Co\u200b'],
    ] as const) {
      await company(twin);
      // The twin alone: the user cannot see that it is written in another way.
      if (name !== 'Look AB')
        expect(await resolveName(admin, COMPANY, name), twin).toEqual(UNCLEAR);
      if (name !== 'Look AB') await company(name);
      expect(await resolveName(admin, COMPANY, name), name).toEqual(UNCLEAR);
    }
    await company('AB Look Nord');
    expect(await resolveName(admin, COMPANY, 'Nord Look')).toEqual(NONE);
  });

  it('F-86: is unclear beside a twin whose difference is inside a word or a mark', async () => {
    for (const [name, twin] of [
      ['Quartz', 'Qua\u00adrtz'],
      ['Quince AB', 'Qu\u200bince AB'],
      ['Quiver', 'Ｑｕｉｖｅｒ'],
      ['Quoffice', 'Quo\ufb03ce'],
      ['Quorum Inc', 'Quorum Inc.'],
      ["O'Quinn", 'O\u2019Quinn'],
      ['Quay-Nord', 'Quay Nord'],
    ] as const) {
      const id = await company(name);
      expect(await resolveName(admin, COMPANY, name), name).toEqual({ kind: 'one', id });
      await company(twin);
      expect(await resolveName(admin, COMPANY, name), twin).toEqual(UNCLEAR);
      expect(await resolveName(admin, COMPANY, twin), twin).toEqual(UNCLEAR);
    }
    // A new record beside a twin, and a name typed in letters that only look the same.
    await company('Qu\u00adokka');
    expect(await resolveName(admin, COMPANY, 'Quokka')).toEqual(UNCLEAR);
    expect(await resolveName(admin, COMPANY, 'Ｑｕｏｌｌ')).toEqual(UNCLEAR);
    expect(await resolveName(admin, COMPANY, 'Quoll')).toEqual(NONE);
  });

  it('is clear with 50 rows and unclear with 51, or a next page', async () => {
    const id = await company('Fifty');
    for (let i = 1; i < 50; i += 1) await company(`Fifty ${i}`);
    expect(await resolveName(admin, COMPANY, 'Fifty')).toEqual({ kind: 'one', id });
    const list: typeof admin.store.list = async (q) => ({
      ...(await admin.store.list(q)),
      nextCursor: 'more',
    });
    const paged = withPart({ store: { ...admin.store, list } });
    expect(await resolveName(paged, COMPANY, 'Fifty')).toEqual(UNCLEAR);
    await company('Fifty 50');
    expect(await resolveName(admin, COMPANY, 'Fifty')).toEqual(UNCLEAR);
  });

  it('is unclear for a name over 200 characters, or none', async () => {
    const long = 'x'.repeat(200);
    const id = await company(long);
    expect(await resolveName(admin, COMPANY, long)).toEqual({ kind: 'one', id });
    await company(`${long}x`);
    expect(await resolveName(admin, COMPANY, `${long}x`)).toEqual(UNCLEAR);
    expect(await resolveName(admin, COMPANY, ' ')).toEqual(UNCLEAR);
  });

  it('is none for a type without a label field, or with a hidden one', async () => {
    await company('Labelled');
    const types = admin.schema.types.map((t) => {
      const { labelFieldId: _, ...rest } = t;
      return t.id === COMPANY ? rest : t;
    });
    expect(await resolveName(withPart({ schema: { types } }), COMPANY, 'Labelled')).toEqual(NONE);

    const own = admin.policy.types[COMPANY] ?? admin.policy.all;
    if (!own) throw new Error('the admin has no policy for companies');
    const hidden = { ...own, hidden: [COMPANY_NAME] };
    const policy = { types: { ...admin.policy.types, [COMPANY]: hidden } };
    expect(await resolveName(withPart({ policy }), COMPANY, 'Labelled')).toEqual(NONE);
    expect(await resolveName(admin, COMPANY, 'Labelled')).toMatchObject({ kind: 'one' });
  });

  it('does not see what the role cannot read', async () => {
    const add = (name: string, stage: string) =>
      admin.store.create(DEAL, { values: { [NAME]: name, [STAGE]: stage } });
    const deal = await add('Roof', 'lead');
    expect(await resolveName(partial, DEAL, 'Roof')).toEqual(NONE);
    const seen = await add('Roof', 'qualified');
    expect(await resolveName(partial, DEAL, 'Roof')).toEqual({ kind: 'one', id: seen.id });
    expect(await resolveName(admin, DEAL, 'Roof')).toEqual(UNCLEAR);
    await admin.store.remove(DEAL, seen.id, { expectedVersion: seen.version });
    expect(await resolveName(limited, DEAL, 'Roof')).toEqual({ kind: 'one', id: deal.id });
    // The role has no rule for companies at all.
    await company('Unseen');
    expect(await resolveName(limited, COMPANY, 'Unseen')).toEqual(UNCLEAR);
    expect(await resolveName(admin, newId(), 'Unseen')).toEqual(UNCLEAR);
  });

  it('is unclear when the store throws', async () => {
    const list = async () => {
      throw new Error('the database is away');
    };
    const broken = withPart({ store: { ...admin.store, list } });
    expect(await resolveName(broken, COMPANY, 'Bosch')).toEqual(UNCLEAR);
    expect(await resolveName(admin, COMPANY, 'a\0b')).toEqual(UNCLEAR);
  });
});

describe('resolvePerson', () => {
  const staffed = async (names: string[]) => {
    const emails = names.map(() => `${unique('p')}@example.test`);
    const t = await seedTenant({ subdomain: unique('ppl'), plan: 'standard', users: emails });
    const ids = emails.map((email) => t.users[email] as string);
    for (const [i, id] of ids.entries()) await nameUser(id, names[i] as string);
    clearPeopleCache();
    const ctx = withPart({
      tenant: { ...admin.tenant, id: t.tenantId },
      db: getTenantDb(t.tenantId),
    });
    return { ctx, ids };
  };
  const annas = (n: number) => ['Anna', ...Array.from({ length: n - 1 }, (_, i) => `Anna B${i}`)];

  it('finds the one member with that name among 19 matches, and is unclear with 20', async () => {
    const some = await staffed(annas(19));
    expect(await resolvePerson(some.ctx, ' anna ')).toEqual({ kind: 'one', id: some.ids[0] });
    const many = await staffed(annas(20));
    expect(await resolvePerson(many.ctx, 'Anna')).toEqual(UNCLEAR);
    expect(await resolvePerson(many.ctx, 'Anna B7')).toMatchObject({ kind: 'one' });
  }, 60_000);

  it('F-86: is unclear beside a member whose name only looks the same', async () => {
    const { ctx, ids } = await staffed([
      'Eva Lind',
      'Eva\u200b Lind',
      'Ida Ek',
      'Ida E\u00adk',
      'Bo Ek',
    ]);
    expect(await resolvePerson(ctx, 'Eva Lind')).toEqual(UNCLEAR);
    expect(await resolvePerson(ctx, 'Ida Ek')).toEqual(UNCLEAR);
    expect(await resolvePerson(ctx, 'Bo Ek')).toEqual({ kind: 'one', id: ids[4] });
    expect(await resolvePerson(ctx, 'Ｂｏ Ek')).toEqual(UNCLEAR);
  }, 60_000);

  it('is none for a part of a name or an accent less, and unclear for two or a long name', async () => {
    const long = 'y'.repeat(80);
    const { ctx, ids } = await staffed(['José', 'Kim Ek', 'Kim Ek', long, `${long}y`, '']);
    expect(await resolvePerson(ctx, 'José')).toEqual({ kind: 'one', id: ids[0] });
    expect(await resolvePerson(ctx, 'Jose')).toEqual(NONE);
    expect(await resolvePerson(ctx, 'Kim')).toEqual(NONE);
    expect(await resolvePerson(ctx, 'Kim Ek')).toEqual(UNCLEAR);
    expect(await resolvePerson(ctx, long)).toEqual({ kind: 'one', id: ids[3] });
    expect(await resolvePerson(ctx, `${long}y`)).toEqual(UNCLEAR);
    expect(await resolvePerson(ctx, '')).toEqual(UNCLEAR);
    const failing = {
      ...ctx.tenant,
      get id(): string {
        throw new Error('the member list is away');
      },
    };
    expect(await resolvePerson({ ...ctx, tenant: failing }, 'José')).toEqual(UNCLEAR);
  }, 60_000);
});

describe('resolveNames', () => {
  it('answers each name by type or person, once', async () => {
    const id = await company('Mapped');
    await nameUser(admin.user.id, 'Mia Map');
    clearPeopleCache();
    const found = await resolveNames(admin, [
      { of: COMPANY, name: 'Mapped' },
      { of: COMPANY, name: 'mapped' },
      { of: DEAL, name: 'Mapped' },
      { of: 'person', name: 'Mia Map' },
    ]);
    expect([...found]).toEqual([
      [nameKey(COMPANY, 'Mapped'), { kind: 'one', id }],
      [nameKey(DEAL, 'Mapped'), NONE],
      [nameKey('person', 'Mia Map'), { kind: 'one', id: admin.user.id }],
    ]);
  });

  it('F-89: says whether a unit or a company of the workspace has the name', async () => {
    const unit = { parentId: null, kind: 'department', name: { en: 'Sales', sv: 'Försäljning' } };
    await saveOrgUnit(admin.db, admin.actor, unit);
    const ask = async (of: string, name: string) =>
      (await resolveNames(admin, [{ of, name }])).get(nameKey(of, name));
    expect(await ask('orgUnit', 'sales')).toEqual(UNCLEAR);
    expect(await ask('orgUnit', 'Försäljning')).toEqual(UNCLEAR);
    expect(await ask('orgUnit', 'Sale')).toEqual(NONE);
    expect(await ask('legalEntity', 'Sales')).toEqual(NONE);
    // The first company of a workspace has the name of the workspace.
    const [entity] = await listEntities(admin.db);
    const name = entity ? entityName(entity, admin.tenant.name) : '';
    if (name !== '') expect(await ask('legalEntity', name)).toEqual(UNCLEAR);
    const broken = withPart({ db: null as never });
    const away = await resolveNames(broken, [{ of: 'orgUnit', name: 'Sales' }]);
    expect(away.get(nameKey('orgUnit', 'Sales'))).toEqual(UNCLEAR);
  });

  it('looks up at most 200 names', async () => {
    let asked = 0;
    const list = async () => {
      asked += 1;
      return { rows: [], nextCursor: null };
    };
    const ctx = withPart({ store: { ...admin.store, list } });
    const wanted = Array.from({ length: 201 }, (_, i) => ({ of: COMPANY, name: `N${i}` }));
    const found = await resolveNames(ctx, wanted);
    expect(asked).toBe(200);
    expect(found.get(nameKey(COMPANY, 'N199'))).toEqual(NONE);
    expect(found.get(nameKey(COMPANY, 'N200'))).toEqual(UNCLEAR);
  });

  it('gives a permit for one record and none for two of the same name', async () => {
    const id = await company('Solo');
    await company('Pair');
    await company('Pair');
    const schema: PermitSchema = {
      types: [
        {
          id: COMPANY,
          names: ['Company'],
          create: true,
          update: true,
          fields: [{ id: COMPANY_NAME, names: ['Name'], type: 'text' }],
        },
      ],
    };
    const read = async (record: string) => {
      const names = await resolveNames(admin, [{ of: COMPANY, name: record }]);
      const values = [{ field: 'Name', piece: 'Nord' }];
      const answer = { changes: [{ kind: 'update', record, values }] };
      return readPermit(answer, {
        typed: [`set the name of ${record} to "Nord"`],
        place: {},
        schema,
        names,
      });
    };
    expect((await read('Solo'))?.changes[0]).toMatchObject({ typeId: COMPANY, recordId: id });
    expect(await read('Pair')).toBeNull();
    expect(await read('Sol')).toBeNull();
  });
});
