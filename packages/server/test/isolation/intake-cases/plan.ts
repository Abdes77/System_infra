// Case 3 of docs/design/part-40-core.md section 6 at the plan of an import: a person learns nothing of
// a field hidden from them, nor of a record type they may neither create nor update. A plan that
// names one gets the very body that a made-up name in its place gets, refused or saved, and neither
// shows in what `intake.plan.get` says of the workspace. A read-only field is refused as what it is.
//
// In a workspace of its own, with two people: `limited`, whose role is the one of the case, and
// `full`, who may do everything. `full` is the control: the hidden things are really there.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { expect, it } from 'vitest';
import { seedTenant, signInAs, type TestSession } from '../../../src/testing.ts';
import { type Answer, callAs } from '../api.ts';
import { type IntakeHome, PLAN } from '../world.ts';
import { type At, addProject, okOf, sqlOf, TEST_MS } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'k1-intake-plan' };

/** What `limited` may not know: the key and label of the hidden field, its option, the two types. */
const UNSEEN = ['x_salary', 'Salary', 'opt_grade', 'Grade', 'x_vault', 'Vault', 'x_archive'];
const MADE_UP = 'x_nothing';

interface Person {
  session: TestSession;
  projectId: string;
}
interface Workspace {
  home: IntakeHome;
  host: string;
  /** The one table of each project, with the columns `Id` and `Name`. */
  table: string;
  limited: Person;
  full: Person;
}

function document(roles: { limited: string; full: string }) {
  const ids = { person: newId(), vault: newId(), archive: newId() };
  const field = { fixed: newId(), salary: newId() };
  const en = (text: string) => ({ en: text });
  const type = (id: string, key: string, name: string) => ({
    id,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: en(name), pluralName: en(`${name}s`), storage: 'json' },
  });
  const fieldOf = (typeId: string, key: string, name: string, more: object, id = newId()) => ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type: 'text', name: en(name), order: 10, ...more },
  });
  const role = (id: string, key: string, rules: object) => ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: en(key), grants: {}, rules },
  });
  const yes = { allow: true };
  const all = { read: yes, create: yes, update: yes, delete: yes };
  const refersTo = (targetTypeId: string) => ({ type: 'reference', targetTypeId });
  const objects = [
    type(ids.person, 'x_person', 'Person'),
    type(ids.vault, 'x_vault', 'Vault'),
    type(ids.archive, 'x_archive', 'Old paper'),
    fieldOf(ids.person, 'x_name', 'Name', {}),
    fieldOf(ids.person, 'x_fixed', 'Fixed', {}, field.fixed),
    fieldOf(
      ids.person,
      'x_salary',
      'Salary',
      { type: 'choice', options: [{ id: 'opt_grade', label: en('Grade') }] },
      field.salary,
    ),
    // Both fields are seen; what they point to is not.
    fieldOf(ids.person, 'x_box', 'Box', refersTo(ids.vault)),
    fieldOf(ids.person, 'x_paper', 'Paper', refersTo(ids.archive)),
    fieldOf(ids.person, 'x_boss', 'Boss', refersTo(ids.person)),
    fieldOf(ids.vault, 'x_code', 'Code', {}),
    fieldOf(ids.archive, 'x_code', 'Code', {}),
    role(roles.limited, 'x_limited', {
      [ids.person]: {
        ...all,
        fields: { [field.salary]: 'hidden', [field.fixed]: 'readonly' },
      },
      [ids.archive]: { read: yes },
    }),
    role(roles.full, 'x_full', {
      [ids.person]: all,
      [ids.vault]: all,
      [ids.archive]: all,
    }),
  ];
  return { doc: { schemaVersion: 1, objects } as unknown as ConfigDoc, personType: ids.person };
}

async function makeWorkspace(): Promise<Workspace> {
  const subdomain = `k1p${newId().replaceAll('-', '').slice(-10)}`;
  const emails = {
    limited: `limited.${subdomain}@example.test`,
    full: `full.${subdomain}@example.test`,
  };
  const { tenantId, host, users } = await seedTenant({
    subdomain,
    plan: PLAN,
    users: Object.values(emails),
  });
  const roles = { limited: newId(), full: newId() };
  const { doc, personType } = document(roles);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, { source: 'provision', expectedVersion: null, pins: [], doc });
  const home = {
    tenantId,
    subdomain,
    ownerId: users[emails.full] as string,
    sharedTypeId: personType,
    recordId: newId(),
  };
  const person = async (who: keyof typeof roles): Promise<Person> => {
    const userId = users[emails[who]] as string;
    await setUserRoles(db, actor, userId, [roles[who]]);
    const { projectId } = await addProject(home, userId);
    return { session: await signInAs(emails[who], host), projectId };
  };
  return {
    home,
    host,
    table: `${subdomain} contacts`,
    limited: await person('limited'),
    full: await person('full'),
  };
}

type Fields = Record<string, unknown>[];
const text = { kind: 'text' };
const field = (to: object, transform: object = text, column = 'Name') => ({
  to,
  from: { column },
  transform,
  onError: 'skip_value',
});
const object = (source: string, target: object, fields: Fields, more: object = {}) => ({
  source,
  target,
  match: { by: 'link' },
  fields,
  ...more,
});

/** Every place of a plan that a name can stand in: the hidden one and the plan with a name there. */
function places(table: string): [what: string, unseen: string, plan: (name: string) => object][] {
  const person = { typeKey: 'x_person' };
  const planOf = (...objects: object[]) => ({ version: 1, objects });
  const label = 'A label';
  const map = { 'Ada L': { optionId: 'opt_grade' } };
  const refer = { kind: 'reference', object: table, by: { column: 'Id' } };
  const seen = [field({ fieldKey: 'x_name' })];
  const on = (fields: Fields, more = {}) => planOf(object(table, person, fields, more));
  return [
    ['a field', 'x_salary', (key) => on([field({ fieldKey: key })])],
    [
      'a field with its option',
      'x_salary',
      (key) => on([field({ fieldKey: key }, { kind: 'choice', map, other: 'empty' })]),
    ],
    [
      'a field twice',
      'x_salary',
      (key) => on([field({ fieldKey: key }), field({ fieldKey: key })]),
    ],
    [
      'the field to match by',
      'x_salary',
      (key) => on([...seen, field({ fieldKey: key })], { match: { by: 'field', fieldKey: key } }),
    ],
    [
      'the key of a new field',
      'x_salary',
      (key) => on([...seen, field({ newField: { key, type: 'text', label } })]),
    ],
    ...['x_vault', 'x_archive'].flatMap(
      (unseen): ReturnType<typeof places> => [
        ['a type', unseen, (key) => planOf(object(table, { typeKey: key }, []))],
        [
          'a type with a field of it',
          unseen,
          (key) => planOf(object(table, { typeKey: key }, [field({ fieldKey: 'x_code' })])),
        ],
        [
          'the key of a new type',
          unseen,
          (key) => planOf(object(table, { newType: { key, label } }, [])),
        ],
        [
          'a type a field really refers to',
          unseen,
          (key) =>
            planOf(
              object(table, { typeKey: key }, [
                field({ fieldKey: unseen === 'x_vault' ? 'x_box' : 'x_paper' }, refer),
              ]),
            ),
        ],
      ],
    ),
  ];
}

/** An answer without the id of the request, with `name` for the made-up one. */
const bodyOf = (answer: Answer, name: string): unknown => {
  const text = JSON.stringify(answer, (key, value) => (key === 'requestId' ? undefined : value));
  return JSON.parse(text.replaceAll(name, MADE_UP));
};

export function cases(at: At): void {
  let made: Promise<Workspace> | undefined;
  const workspace = () => {
    made ??= makeWorkspace();
    return made;
  };
  const call = (ws: Workspace, who: Person, path: string, input: object) =>
    callAs(at().app, { host: ws.host, cookie: who.session.cookie }, path, {
      projectId: who.projectId,
      ...input,
    });
  const write = (ws: Workspace, who: Person, plan: object | null) =>
    sqlOf(
      ws.home.tenantId,
      'update tenant.intake_projects set plan = $2::jsonb, plan_version = 0 where id = $1::uuid',
      [who.projectId, plan && JSON.stringify(plan)],
    );
  /** Saves `plan` in the place of none. */
  const save = async (ws: Workspace, who: Person, plan: object): Promise<Answer> => {
    await write(ws, who, null);
    return call(ws, who, 'intake.plan.save', { expectedVersion: 0, plan });
  };
  const told = ({ data }: Answer): string => {
    const { targets, issues, needs, open } = data as Record<string, unknown>;
    expect(targets, 'the answer of plan.get').toBeInstanceOf(Array);
    return JSON.stringify({ targets, issues, needs, open });
  };

  it(
    'TIMPS1 case 3: the targets name no hidden field and no type the person may not import into',
    async () => {
      const ws = await workspace();
      const all = told(await call(ws, ws.full, 'intake.plan.get', {}));
      const mine = await call(ws, ws.limited, 'intake.plan.get', {});
      for (const name of UNSEEN) {
        expect(all, 'the control').toContain(name);
        expect(told(mine)).not.toContain(name);
      }
      const { targets } = okOf<{ targets: { key: string; fields: Record<string, unknown>[] }[] }>(
        mine,
        'intake.plan.get',
      );
      expect(
        targets.map(({ key, fields }) => [
          key,
          fields.map((f) => `${f.key} ${f.writable} ${f.referenceTo ?? '-'}`).sort(),
        ]),
      ).toEqual([
        [
          'x_person',
          [
            'x_boss true x_person',
            'x_box true -',
            'x_fixed false -',
            'x_name true -',
            'x_paper true -',
          ],
        ],
      ]);
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 3: a plan that names something hidden is answered as one with a made-up name',
    async () => {
      const ws = await workspace();
      const answered: Record<string, number> = {};
      for (const [what, unseen, plan] of places(ws.table)) {
        const where = `${what}: ${unseen}`;
        const hidden = await save(ws, ws.limited, plan(unseen));
        const unknown = await save(ws, ws.limited, plan(MADE_UP));
        expect([200, 422], where).toContain(hidden.status);
        expect(bodyOf(hidden, unseen), where).toEqual(bodyOf(unknown, MADE_UP));
        // A refusal does not repeat the name, so there the two bodies are the same as they stand.
        if (hidden.status === 422)
          expect(bodyOf(hidden, MADE_UP)).toEqual(bodyOf(unknown, MADE_UP));
        else expect(told(hidden), where).not.toContain(unseen);
        answered[what] = hidden.status;

        // The control: to the person who may, the name says more than the made-up one.
        const known = await save(ws, ws.full, plan(unseen));
        const none = await save(ws, ws.full, plan(MADE_UP));
        expect(bodyOf(known, unseen), `${where}, the control`).not.toEqual(bodyOf(none, MADE_UP));
      }
      expect(answered).toEqual({
        'a field': 422,
        'a field with its option': 422,
        'a field twice': 422,
        'the field to match by': 422,
        'the key of a new field': 200,
        'a type': 422,
        'a type with a field of it': 422,
        'the key of a new type': 200,
        'a type a field really refers to': 422,
      });
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 3: a plan saved before a right was lost is told the same as one with a made-up name',
    async () => {
      const ws = await workspace();
      for (const [what, unseen, plan] of places(ws.table)) {
        const where = `${what}: ${unseen}`;
        await write(ws, ws.limited, plan(unseen));
        const hidden = await call(ws, ws.limited, 'intake.plan.get', {});
        await write(ws, ws.limited, plan(MADE_UP));
        const unknown = await call(ws, ws.limited, 'intake.plan.get', {});
        expect(hidden.status, where).toBe(200);
        expect(bodyOf(hidden, unseen), where).toEqual(bodyOf(unknown, MADE_UP));
        expect(told(hidden), where).not.toContain(unseen);
      }
    },
    TEST_MS,
  );

  it(
    'TIMPS1 case 3: a read-only field is refused as one that cannot be filled',
    async () => {
      const ws = await workspace();
      const plan = {
        version: 1,
        objects: [object(ws.table, { typeKey: 'x_person' }, [field({ fieldKey: 'x_fixed' })])],
      };
      expect(await save(ws, ws.limited, plan)).toMatchObject({
        status: 422,
        data: {
          code: 'VALIDATION',
          data: {
            issues: [{ path: 'objects.0.fields.0.to.fieldKey', code: 'field_not_writable' }],
          },
        },
      });
      okOf(await save(ws, ws.full, plan), 'the control');
    },
    TEST_MS,
  );
}
