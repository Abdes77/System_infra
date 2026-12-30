// The attack cases of `intake.plan.suggest` (TIMPSCS01; autobuild/SPEC.md Q40.729 and Q40.735),
// written before the procedure: how one table or one column of an import would be read. Each is titled
// `TIMPSC case <n>: …`:
//
//   1  a project of another workspace       2  a colleague's, an administrator among the callers
//   3  a record type hidden from the person 4  a hidden field
//   5  a table the project does not have, one of another project among them
//   6  a reference to a table of another project, or of a hidden type
//   7  a call writes nothing, says nothing and asks no model
//
// They call by path, and each makes the owner's valid call first: until the procedure is built every
// one fails with `intake.plan.suggest` and 404, and for no other reason.
//
// **The switch.** They are mounted as soon as the tenant contract has the procedure, or when
// `TIMPSC_CASES=all` is set (`.env.example`), as `timpsc-gate.mjs red` does. TIMPSCS02 takes the switch
// out with the procedure: `isMounted`, the test in its place, the variable and its line there.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { detectColumns } from '@erp/intake';
import { setUserRoles } from '@erp/permissions/server';
import { expect, it } from 'vitest';
import {
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../../src/adapters/model.ts';
import { seedTenant, signInAs, type TestSession } from '../../../src/testing.ts';
import { type Answer, callAs } from '../api.ts';
import { tenantProcedures } from '../registry.ts';
import { changed, type IntakeHome, type IntakeIds, PLAN } from '../world.ts';
import {
  type At,
  addProject,
  call,
  colleagues,
  expectAsUnknown,
  type IntakeWorld,
  okOf,
  resetIntake,
  rowsOf,
  sqlOf,
  TEST_MS,
  unknownIntake,
} from './support.ts';

const PATH = 'intake.plan.suggest';
const isInContract = tenantProcedures.some(({ path }) => path === PATH);
const isMounted = isInContract || process.env.TIMPSC_CASES === 'all';

const MADE_UP = 'x_nothing';
type Input = Record<string, unknown>;

/** A body without the id of the request, with the made-up name for `name`. */
const bodyOf = ({ status, data }: Answer, name = MADE_UP): unknown => {
  const text = JSON.stringify({ status, data }, (key, value) =>
    key === 'requestId' ? undefined : value,
  );
  return JSON.parse(text.replaceAll(name, MADE_UP));
};

type Cells = Record<string, string[]>;
/** Stages tables as a collect leaves them, with their profiles, behind those of the project. */
async function stage(
  tenantId: string,
  projectId: string,
  tables: Record<string, Cells>,
): Promise<void> {
  for (const [name, cells] of Object.entries(tables)) {
    const columns = Object.keys(cells);
    const lists = Object.values(cells);
    const rows = (lists[0] ?? []).map((_, n) => lists.map((list) => list[n] ?? null));
    const profiles = detectColumns({ name, columns, rows });
    await sqlOf(
      tenantId,
      `with next as (
         select coalesce(max(object_no), 0) + 1 as no from tenant.intake_objects
          where tenant_id = $1::uuid and project_id = $2::uuid),
       staged as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, next.no, r.n, r.cells
           from next, jsonb_array_elements($6::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       select $1::uuid, $2::uuid, next.no, $3, $3, $4::jsonb, '', jsonb_array_length($6::jsonb),
              octet_length(($6::jsonb)::text), $5::jsonb, 'ready' from next`,
      [
        tenantId,
        projectId,
        name,
        JSON.stringify(columns),
        JSON.stringify(profiles),
        JSON.stringify(rows),
      ],
    );
  }
}

const object = (source: string, typeKey: string, column: string, fieldKey: string) => ({
  source,
  target: { typeKey },
  match: { by: 'link' },
  fields: [
    { to: { fieldKey }, from: { column }, transform: { kind: 'text' }, onError: 'skip_value' },
  ],
});

// ---------- in the world's workspaces: cases 1, 2 and 7 ----------

/** The two forms of the call, for the project of `ids` with a saved plan of its one table. */
const FORMS: [what: string, input: (ids: IntakeIds) => Input][] = [
  [
    'a table',
    (ids) => ({
      projectId: ids.intakeProjectId,
      expectedVersion: 1,
      table: ids.intakeObjectKey,
      typeKey: 'x_item',
    }),
  ],
  [
    'a column',
    (ids) => ({
      projectId: ids.intakeProjectId,
      expectedVersion: 1,
      table: ids.intakeObjectKey,
      column: 'Name',
      to: { fieldKey: 'x_name' },
    }),
  ],
];

/** A's project as it was seeded, with a plan; the owner's two calls are valid then, and are made. */
async function validFirst(s: IntakeWorld): Promise<void> {
  await resetIntake(s);
  const { ids } = s.w.a;
  const [columns, rows] = [['Id', 'Name'], [['1', `${ids.subdomain} person`]]];
  await sqlOf(
    ids.tenantId,
    'update tenant.intake_objects set profiles = $2::jsonb where project_id = $1::uuid',
    [ids.intakeProjectId, JSON.stringify(detectColumns({ name: 'contacts', columns, rows }))],
  );
  const plan = { version: 1, objects: [object(ids.intakeObjectKey, 'x_item', 'Name', 'x_name')] };
  const saved = { projectId: ids.intakeProjectId, expectedVersion: 0, plan };
  okOf(await call(s, s.owner, 'intake.plan.save', saved), 'intake.plan.save');
  for (const [what, input] of FORMS) {
    okOf(await call(s, s.owner, PATH, input(ids)), `${PATH}, ${what}`);
  }
}

// ---------- in a workspace of its own: cases 3 to 6 ----------

interface Person {
  session: TestSession;
  /** A project with `people`, `firms` and `vault`, and a plan of what the person may import into. */
  projectId: string;
  /** Another one of the same person, with `people` and `lone` only. */
  otherId: string;
}
interface Workspace {
  home: IntakeHome;
  host: string;
  /** Their role hides the field `x_salary`, the type `x_vault`, and lets them only read `x_archive`. */
  limited: Person;
  /** Who may do everything: the control, that the hidden things are really there. */
  full: Person;
}

/** The keys of the tables. `people` has names of `firms` and `vault` in two of its columns. */
const [PEOPLE, FIRMS, VAULT, LONE] = ['k1 people', 'k1 firms', 'k1 papers', 'k1 lone'] as const;
const NAMES = {
  firms: ['Acme Harbour', 'Bolt Works', 'Cog Mill'],
  vault: ['Deed seven', 'Lease nine', 'Will three'],
};
const TABLES: Record<string, Cells> = {
  [PEOPLE]: {
    Id: ['p1', 'p2', 'p3'],
    Name: ['Ada Ek', 'Bo Lund', 'Cy Berg'],
    Salary: ['Grade', 'Grade', 'Grade'],
    Firm: NAMES.firms,
    Box: NAMES.vault,
  },
  [FIRMS]: { Key: ['f1', 'f2', 'f3'], Title: NAMES.firms },
  [VAULT]: { Key: ['v1', 'v2', 'v3'], Code: NAMES.vault },
  [LONE]: { Key: ['l1', 'l2', 'l3'], Title: NAMES.firms },
};
const tablesOf = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, TABLES[name] as Cells]));

const planOf = (...objects: object[]) => ({ version: 1, objects });
const people = object(PEOPLE, 'x_person', 'Name', 'x_name');
const firms = object(FIRMS, 'x_firm', 'Title', 'x_title');
const papers = (typeKey: string) => object(VAULT, typeKey, 'Code', 'x_code');

function document(roles: { limited: string; full: string }) {
  const ids = { person: newId(), firm: newId(), vault: newId(), archive: newId() };
  const salary = newId();
  const en = (text: string) => ({ en: text });
  const made = (kind: string, key: string, body: object, id = newId()) => ({
    id,
    kind,
    key,
    rev: 1,
    body,
  });
  const type = (id: string, key: string, name: string) =>
    made('record_type', key, { name: en(name), pluralName: en(`${name}s`), storage: 'json' }, id);
  const field = (typeId: string, key: string, name: string, more: object = {}, id = newId()) =>
    made('field', key, { typeId, type: 'text', name: en(name), order: 10, ...more }, id);
  const refersTo = (targetTypeId: string) => ({ type: 'reference', targetTypeId });
  const yes = { allow: true };
  const all = { read: yes, create: yes, update: yes, delete: yes };
  const role = (id: string, key: string, rules: object) =>
    made('role', key, { name: en(key), grants: {}, rules }, id);
  const objects = [
    type(ids.person, 'x_person', 'Person'),
    type(ids.firm, 'x_firm', 'Firm'),
    type(ids.vault, 'x_vault', 'Vault'),
    type(ids.archive, 'x_archive', 'Archive'),
    field(ids.person, 'x_name', 'Name'),
    field(
      ids.person,
      'x_salary',
      'Salary',
      { type: 'choice', options: [{ id: 'opt_grade', label: en('Grade') }] },
      salary,
    ),
    field(ids.person, 'x_firm', 'Firm', refersTo(ids.firm)),
    // The field is seen; what it points to is not.
    field(ids.person, 'x_box', 'Box', refersTo(ids.vault)),
    field(ids.firm, 'x_title', 'Title'),
    field(ids.vault, 'x_code', 'Code'),
    field(ids.archive, 'x_code', 'Code'),
    role(roles.limited, 'x_limited', {
      [ids.person]: { ...all, fields: { [salary]: 'hidden' } },
      [ids.firm]: all,
      [ids.archive]: { read: yes },
    }),
    role(roles.full, 'x_full', {
      [ids.person]: all,
      [ids.firm]: all,
      [ids.vault]: all,
      [ids.archive]: all,
    }),
  ];
  return { doc: { schemaVersion: 1, objects } as unknown as ConfigDoc, personType: ids.person };
}

async function makeWorkspace({ app }: IntakeWorld): Promise<Workspace> {
  const subdomain = `k1g${newId().replaceAll('-', '').slice(-10)}`;
  const emails = {
    limited: `limited.${subdomain}@example.test`,
    full: `full.${subdomain}@example.test`,
  };
  const { tenantId, host, users } = await seedTenant({
    subdomain,
    plan: PLAN,
    users: Object.values(emails),
  });
  const actor = { userId: null, staffId: null, requestId: 'k1-intake-suggest' };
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
    const session = await signInAs(emails[who], host);
    const project = async (names: string[], plan: object): Promise<string> => {
      const { projectId } = await addProject(home, userId);
      await stage(tenantId, projectId, tablesOf(...names));
      const input = { projectId, expectedVersion: 0, plan };
      const as = { host, cookie: session.cookie };
      okOf(await callAs(app, as, 'intake.plan.save', input), `intake.plan.save of ${who}`);
      return projectId;
    };
    const own = who === 'full' ? [papers('x_vault')] : [];
    return {
      session,
      projectId: await project([PEOPLE, FIRMS, VAULT], planOf(people, firms, ...own)),
      otherId: await project([PEOPLE, LONE], planOf(people)),
    };
  };
  return { home, host, limited: await person('limited'), full: await person('full') };
}

// ---------- the cases ----------

export function cases(at: At): void {
  if (!isMounted) {
    it('wait for `intake.plan.suggest` to stand in the contract, and are mounted with it', () => {
      expect(tenantProcedures.map(({ path }) => path)).toContain('intake.plan.save');
      expect(isInContract).toBe(false);
    });
    return;
  }

  let made: Promise<Workspace> | undefined;
  const workspace = () => {
    made ??= makeWorkspace(at());
    return made;
  };
  const suggest = (ws: Workspace, who: Person, input: Input, projectId = who.projectId) =>
    callAs(at().app, { host: ws.host, cookie: who.session.cookie }, PATH, {
      projectId,
      expectedVersion: 1,
      ...input,
    });
  const valid = async (ws: Workspace, who: Person, input: Input, projectId?: string) =>
    JSON.stringify(okOf(await suggest(ws, who, input, projectId), PATH));
  const column = (name: string, to: object, more: Input = {}): Input => ({
    table: PEOPLE,
    column: name,
    to,
    ...more,
  });
  /** `name` is refused as `VALIDATION` with exactly the body a made-up name in its place gets. */
  const asMadeUp = async (
    ws: Workspace,
    name: string,
    code: string,
    input: (name: string) => Input,
  ) => {
    const hidden = await suggest(ws, ws.limited, input(name));
    const unknown = await suggest(ws, ws.limited, input(MADE_UP));
    expect(unknown, `${PATH}, ${name}`).toMatchObject({
      status: 422,
      data: { code: 'VALIDATION', data: { issues: [{ code }] } },
    });
    expect(bodyOf(hidden), `${PATH}, ${name}`).toEqual(bodyOf(unknown));
  };

  it(
    'TIMPSC case 1: a project of another workspace, and a table of one, are answered as unknown ones',
    async () => {
      const s = at();
      await validFirst(s);
      const { a, b } = s.w;
      const before = [await rowsOf(b), await rowsOf(s.c)];
      for (const [what, input] of FORMS) {
        for (const other of [b.ids, s.c]) {
          const [theirs, none] = [input(other), input(unknownIntake(a.ids))];
          await expectAsUnknown(s, s.owner, PATH, theirs, none, `${PATH}, ${what}`);
          // Their table asked for in one's own project.
          const mixed = { ...theirs, projectId: a.ids.intakeProjectId };
          const nowhere = { ...none, projectId: a.ids.intakeProjectId };
          await expectAsUnknown(s, s.owner, PATH, mixed, nowhere, `${PATH}, ${what} of theirs`);
        }
      }
      expect([await rowsOf(b), await rowsOf(s.c)]).toEqual(before);
    },
    TEST_MS,
  );

  it(
    "TIMPSC case 2: a colleague's project is answered as an unknown one, to an administrator too",
    async () => {
      const s = at();
      await validFirst(s);
      const { ids } = s.w.a;
      const before = await rowsOf(s.w.a);
      for (const [what, input] of FORMS) {
        for (const [who, session] of colleagues(s)) {
          const unknown = input(unknownIntake(ids));
          await expectAsUnknown(s, session, PATH, input(ids), unknown, `${PATH}, ${what}, ${who}`);
        }
      }
      expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 3: a type hidden from the person is answered exactly as an unknown one',
    async () => {
      const ws = await workspace();
      await valid(ws, ws.limited, { table: PEOPLE, typeKey: 'x_person' });
      for (const hidden of ['x_vault', 'x_archive']) {
        await valid(ws, ws.full, { table: VAULT, typeKey: hidden });
        await asMadeUp(ws, hidden, 'unknown_type', (typeKey) => ({ table: VAULT, typeKey }));
      }
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 4: a hidden field is answered exactly as an unknown one, and no answer names it',
    async () => {
      const ws = await workspace();
      const table = { table: PEOPLE, typeKey: 'x_person' };
      const mine = await valid(ws, ws.limited, table);
      expect(mine).toContain('x_name');
      expect(mine).not.toMatch(/x_salary|opt_grade/);
      expect(await valid(ws, ws.full, table), 'the control').toContain('x_salary');
      const toField = (fieldKey: string) => column('Salary', { fieldKey });
      await valid(ws, ws.full, toField('x_salary'));
      await asMadeUp(ws, 'x_salary', 'unknown_field', toField);
      // Nor does the key of a new field tell that the field is there.
      const toNew = (key: string) =>
        column('Salary', { newField: { key, type: 'text', label: 'A label' } });
      const [hidden, unknown] = [
        await suggest(ws, ws.limited, toNew('x_salary')),
        await suggest(ws, ws.limited, toNew(MADE_UP)),
      ];
      expect(bodyOf(hidden, 'x_salary')).toEqual(bodyOf(unknown));
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 5: a table the project does not have, and one of another project, are NOT_FOUND',
    async () => {
      const ws = await workspace();
      const forms: ((table: string) => Input)[] = [
        (table) => ({ table, typeKey: 'x_firm' }),
        (table) => ({ table, column: 'Title', to: { fieldKey: 'x_title' } }),
      ];
      for (const form of forms) {
        await valid(ws, ws.limited, form(FIRMS));
        const none = await suggest(ws, ws.limited, form(MADE_UP));
        expect(none, PATH).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
        // `LONE` stands in another project of the same person, and in one of the colleague.
        expect(bodyOf(await suggest(ws, ws.limited, form(LONE))), PATH).toEqual(bodyOf(none));
      }
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 6: a reference neither reads nor names a table of another project',
    async () => {
      const ws = await workspace();
      const { limited } = ws;
      const toFirm = (more?: Input) => column('Firm', { fieldKey: 'x_firm' }, more);
      const by = (table: string) => ({
        answers: { reference: { table, by: { column: 'Title' } } },
      });
      expect(await valid(ws, limited, toFirm(by(FIRMS))), 'the control').toContain(FIRMS);

      // In the other project no table has the names; `FIRMS` stands in the first, and a colleague's.
      const alone = await suggest(ws, limited, toFirm(), limited.otherId);
      expect(alone.status, PATH).toBe(200);
      expect(JSON.stringify(alone.data)).not.toContain(FIRMS);
      const [theirs, none] = [
        await suggest(ws, limited, toFirm(by(FIRMS)), limited.otherId),
        await suggest(ws, limited, toFirm(by(MADE_UP)), limited.otherId),
      ];
      expect(bodyOf(theirs, FIRMS), PATH).toEqual(bodyOf(none));
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 6: a reference neither reads nor names a table of a hidden type',
    async () => {
      const ws = await workspace();
      const { limited, full } = ws;
      const toBox = (more?: Input) => column('Box', { fieldKey: 'x_box' }, more);
      const by = { answers: { reference: { table: VAULT, by: { column: 'Code' } } } };
      expect(await valid(ws, full, toBox(by)), 'the control').toContain(VAULT);

      // A plan from before the right was lost: `VAULT` becomes a type they may not know of.
      const { projectId } = await addProject(
        { ...ws.home, recordId: newId() },
        limited.session.userId,
      );
      await stage(ws.home.tenantId, projectId, tablesOf(PEOPLE, FIRMS, VAULT));
      const answers = async (typeKey: string) => {
        await sqlOf(
          ws.home.tenantId,
          'update tenant.intake_projects set plan = $2::jsonb, version = 1 where id = $1::uuid',
          [projectId, JSON.stringify(planOf(people, firms, papers(typeKey)))],
        );
        return [
          await suggest(ws, limited, toBox(), projectId),
          await suggest(ws, limited, toBox(by), projectId),
        ] as const;
      };
      const hidden = await answers('x_vault');
      const unknown = await answers(MADE_UP);
      expect(hidden.map((one) => bodyOf(one))).toEqual(unknown.map((one) => bodyOf(one)));
      expect(JSON.stringify(hidden)).not.toContain('x_vault');
      expect(JSON.stringify(hidden[0])).not.toContain(VAULT);
      expect(JSON.stringify(hidden[1])).not.toMatch(/"kind":"reference"/);
    },
    TEST_MS,
  );

  it(
    'TIMPSC case 7: a call writes no row, no audit entry and no event, and asks no model',
    async () => {
      const s = at();
      const turns: unknown[] = [];
      setModelTurnListenerForTests((input) => turns.push(input));
      setModelStepListenerForTests((input) => turns.push(input));
      try {
        await validFirst(s);
        const { ids } = s.w.a;
        // Every table of the workspace, those of the audit entries and events among them.
        const before = await rowsOf(s.w.a);
        expect(Object.keys(before)).toEqual(
          expect.arrayContaining(
            ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2'].map((table) => `tenant.${table}`),
          ),
        );
        for (const [what, input] of FORMS) {
          okOf(await call(s, s.owner, PATH, input(ids)), `${PATH}, ${what}`);
          const refused = await call(s, s.owner, PATH, { ...input(ids), expectedVersion: 0 });
          expect(refused, `${PATH}, ${what}`).toMatchObject({ status: 409 });
        }
        expect(changed(before, await rowsOf(s.w.a)), 'what of A changed').toEqual([]);
        expect(turns).toEqual([]);
      } finally {
        setModelTurnListenerForTests(null);
        setModelStepListenerForTests(null);
      }
    },
    TEST_MS,
  );
}
