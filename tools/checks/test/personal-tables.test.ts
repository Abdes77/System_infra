// The personal-tables check: the wall between two users of one tenant is code, and this check holds
// it. Every rule is shown red and green on small trees, with the places that are allowed.
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the cases are source text for the check to read
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'personal-tables.mjs');
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'personal-tables');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const run = (at = root) => spawnSync('node', [script, at], { encoding: 'utf8' });
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());
/** The places of the failures, as `file:line`, sorted and each once. */
const places = () => {
  const r = run();
  expect(r.status, r.stderr).toBe(1);
  return [...new Set(errorLines(r.stderr).map((l) => l.split(':').slice(0, 2).join(':')))].sort();
};
const passes = () => {
  const r = run();
  expect(r.stderr).toBe('');
  expect(r.stdout).toMatch(/^personal-tables ok: \d+ files/);
  expect(r.status).toBe(0);
};
/** One file a case, so that no case can stand in for another. */
const each = (cases: Record<string, string>) => {
  for (const [rel, text] of Object.entries(cases)) put(rel, text);
  return Object.keys(cases).sort();
};
const files = () => places().map((p) => p.split(':')[0]);

const TABLES = [
  ['personal_users', 'personalUsers'],
  ['personal_layouts', 'personalLayouts'],
  ['personal_fields', 'personalFields'],
  ['personal_values', 'personalValues'],
  ['personal_pages', 'personalPages'],
  ['personal_page_shares', 'personalPageShares'],
] as const;

/** A function of the server's personal folder around `body`. */
const own = (body: string) =>
  `export async function f(tx: any, who: any, other: any) {\n${body}\n}\n`;
const FOLDER = 'packages/server/src/personal';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'personal-tables-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('personal tables check: names', () => {
  it('personal tables: each of the six fails by its SQL name, with and without the schema', () => {
    const cases: Record<string, string> = {};
    for (const [sql] of TABLES) {
      cases[`packages/server/src/a_${sql}.ts`] = `export const q = 'select 1 from ${sql}';\n`;
      cases[`apps/web/src/b_${sql}.ts`] = `export const q = \`delete from tenant.${sql}\`;\n`;
    }
    cases['templates/x/c.mjs'] = 'export const q = \'select 1 from "tenant"."PERSONAL_USERS"\';\n';
    cases['tools/seed/d.ts'] = 'const a = 1;\nexport const q = `x ${a ? `personal_pages` : ``}`;\n';
    const made = each(cases);
    expect(files()).toEqual(made);
  });

  it('personal tables: each of the six fails by its Drizzle name, in every place it can stand', () => {
    const cases: Record<string, string> = {};
    for (const [, drizzle] of TABLES) {
      cases[`packages/server/src/a_${drizzle}.ts`] = `export const t = schema.${drizzle};\n`;
    }
    cases['packages/server/src/hole.ts'] =
      'export const q = sql`select * from ${personalValues}`;\n';
    cases['packages/server/src/computed.ts'] = "export const t = schema['personalPages'];\n";
    cases['apps/web/src/view.tsx'] =
      'export const A = () => <p title="x">{db.personalUsers}</p>;\n';
    const made = each(cases);
    expect(files()).toEqual(made);
  });

  it('personal tables: an sql file outside the migrations fails, its comments aside', () => {
    put(
      'packages/server/src/q.sql',
      '-- personal_users\n/* personal_pages\n */\nselect * from tenant.personal_values;\n',
    );
    expect(places()).toEqual(['packages/server/src/q.sql:4']);
  });

  it('personal tables: a longer word, a feature key, a label, a text and a comment are no hit', () => {
    put(
      'packages/server/src/s.ts',
      [
        '// select * from tenant.personal_users, personalUsers',
        '/* personal_values personalValues */',
        "export const a = 'personal_users_idx';",
        "export const b = 'old_personal_users';",
        'export const personalFieldsLabel = 1;',
        "export const c = ['personal.fields', 'shell:personal.pages', 'personal_switch'];",
        "export const d = 'Your personal fields';",
        "export const e = 'personalFields';",
        'export const f = /personal_users|[\'"`]/.test(a);',
        '',
      ].join('\n'),
    );
    put('packages/server/src/t.sql', 'create index personal_users_idx on x (a);\n');
    passes();
  });

  it('personal tables: a division and an escape hide no name', () => {
    const cases = each({
      'packages/server/src/divide.ts':
        "export const n = 100 / size; export const q = 'delete from tenant.personal_users'; // a/b\n",
      'packages/server/src/divide2.ts': 'export const n = 1 / personalPages.length / 2;\n',
      'packages/server/src/newline.ts': "export const q = 'select 1 from\\npersonal_users';\n",
      'packages/server/src/tab.ts': 'export const q = `select 1 from\\tpersonal_users`;\n',
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: the files that may name a table, by their full path', () => {
    const q = "export const q = 'select 1 from tenant.personal_users', t = personalUsers;\n";
    // The lists and definitions name a table and hold no statement on one (TUP5S09: the case
    // "a file that may name the tables holds no statement that goes by nobody" shows it red).
    const n = "export const n = ['personal_users', 'tenant.personal_users'], t = personalUsers;\n";
    each({
      'packages/db/src/tenant-tables.ts': n,
      'packages/db/src/schema/tenant.ts': n,
      'packages/db/src/copy/policies.ts': n,
      'packages/db/migrations/tenant/1.sql': 'create table tenant.personal_pages (id text);\n',
      'tools/kpi/personal/read.ts': q,
      'tools/checks/fixtures/x/a.ts': q,
      'packages/db/test/a.ts': q,
      'apps/web/e2e/a.ts': q,
      'tools/kpi/test/a.test.ts': q,
    });
    passes();
  });

  it('personal tables: a place that only looks like an allowed one fails', () => {
    const q = "export const q = 'select 1 from tenant.personal_users';\n";
    const cases = [
      'packages/db/src/tenant-tables2.ts',
      'packages/db/src/schema/platform.ts',
      'packages/db/src/copy/other.ts',
      'packages/db/src/logs.ts',
      'tools/kpi/personal.mjs',
      'packages/server/src/test/helper.ts',
      'packages/server/src/a.test.ts',
      'packages/server/src/personal.ts',
      'packages/records/src/store/personal/a.ts',
    ];
    for (const rel of cases) put(rel, q);
    expect(files()).toEqual(cases.sort());
  });
});

describe('personal tables check: statements of the personal folders', () => {
  it('personal tables: a statement takes its condition or columns from ownRows or ownColumns', () => {
    each({
      [`${FOLDER}/a.ts`]: own(
        "const own = ownRows('personal_users', who);\n" +
          'await tx.query(`select 1 from tenant.personal_users where ${own.text}`, [...own.params]);',
      ),
      [`${FOLDER}/b.ts`]: own(
        "const mine = ownColumns('personal_values', who);\n" +
          'const apply = async () => tx.query(`insert into tenant.personal_values (${mine.columns}) values (${mine.values})`);',
      ),
      [`${FOLDER}/c.ts`]: own(
        "await tx.query(`delete from tenant.personal_pages where ${ownRows('personal_pages', who).text}`);",
      ),
      [`${FOLDER}/d.ts`]: own(
        "const { text: where, params } = ownRows('personal_fields', who, 'f');\n" +
          "if (other) { await tx.query(`select 1 from tenant.personal_fields f where ${where} and f.id = ${'$3'}`, params); }",
      ),
      'packages/records/src/personal/values.ts': own(
        "const own = ownRows('personal_values', who);\nreturn `select 1 from tenant.personal_values where ${own.text}`;",
      ),
    });
    passes();
  });

  it('personal tables: a plain string and a template without the two fail', () => {
    const cases = each({
      [`${FOLDER}/plain.ts`]: own(
        "const own = ownRows('personal_users', who);\n" +
          "await tx.query('select 1 from tenant.personal_users where ' + own.text);",
      ),
      [`${FOLDER}/bare.ts`]: own('await tx.query(`select 1 from tenant.personal_users`);'),
      [`${FOLDER}/input.ts`]: own(
        'await tx.query(`select 1 from tenant.personal_users where user_id = ${other}`);',
      ),
      [`${FOLDER}/params.ts`]: own(
        "const own = ownRows('personal_users', who);\n" +
          'await tx.query(`select ${own.params} from tenant.personal_users`);',
      ),
      [`${FOLDER}/drizzle.ts`]: own('await tx.select().from(personalUsers);'),
      'packages/records/src/personal/bare.ts': own(
        'return `select 1 from tenant.personal_values`;',
      ),
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: the name counts only when it is from the two, in this function', () => {
    const q = 'await tx.query(`select 1 from tenant.personal_users where ${own.text}`);';
    const cases = each({
      [`${FOLDER}/elsewhere.ts`]:
        own("const own = ownRows('personal_users', who);") + own(q).replace('f(', 'g('),
      [`${FOLDER}/block.ts`]: own(
        `if (other) { const own = ownRows('personal_users', who); }\n${q}`,
      ),
      [`${FOLDER}/later.ts`]: own(`${q}\nconst own = ownRows('personal_users', who);`),
      [`${FOLDER}/again.ts`]: own(
        `let own = ownRows('personal_users', who);\nown = { text: 'true' };\n${q}`,
      ),
      [`${FOLDER}/shadow.ts`]: own(
        `const own = ownRows('personal_users', who);\nif (other) { const own = other; ${q} }`,
      ),
      [`${FOLDER}/module.ts`]: `const own = ownRows('personal_users', who);\n${own(q)}`,
      [`${FOLDER}/member.ts`]: own(
        "const own = ownRows('personal_users', who);\n" +
          'await tx.query(`select 1 from tenant.personal_users where ${other.own}`);',
      ),
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: a name that is hidden or set anew, and the parameters, do not count', () => {
    const own1 = "ownRows('personal_users', who)";
    const q = 'await tx.query(`select 1 from tenant.personal_users where ${own.text}`);';
    const cases = each({
      [`${FOLDER}/branch.ts`]: own(
        `let own = ${own1};\nif (other) { own = { text: 'true' }; }\n${q}`,
      ),
      [`${FOLDER}/loop.ts`]: own(`let own = ${own1};\nfor (;;) { ${q} own = other; }`),
      [`${FOLDER}/typed.ts`]: own(
        `const own = ${own1};\nif (other) { const own: any = other; ${q} }`,
      ),
      [`${FOLDER}/each.ts`]: own(`const own = ${own1};\nfor (const own of other) { ${q} }`),
      [`${FOLDER}/property.ts`]: own(`const own = other;\nother.own = ${own1};\n${q}`),
      [`${FOLDER}/count.ts`]: own(
        `const { params } = ${own1};\n` +
          'await tx.query(`select 1 from tenant.personal_users limit $${params.length}`);',
      ),
      [`${FOLDER}/renamed.ts`]: own(
        `const { params: p } = ${own1};\n` +
          'await tx.query(`select 1 from tenant.personal_users limit $${p.length}`);',
      ),
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: a name of its own in another block spoils no statement', () => {
    put(
      `${FOLDER}/a.ts`,
      own(
        "let own;\nown = ownRows('personal_users', who);\n" +
          "if (other) { const own = 'x'; await other(own); }\n" +
          'await tx.query(`select 1 from tenant.personal_users where ${own.text}`);',
      ) + own("let own = 'y';\nown = 'z';\nreturn own;").replace('f(', 'g('),
    );
    passes();
  });

  it('personal tables: the condition and the columns are those of the table the statement names', () => {
    const cases = each({
      // The shares have a column `user_id` too: the person a page is shown to.
      [`${FOLDER}/a.ts`]: own(
        "const mine = ownRows('personal_users', who);\n  await tx.query(`delete from tenant.personal_page_shares where ${mine.text}`, [...mine.params]);",
      ),
      [`${FOLDER}/b.ts`]: own(
        "await tx.query(`select 1 from tenant.personal_values where ${ownRows('personal_fields', who).text}`, []);",
      ),
      [`${FOLDER}/c.ts`]: own(
        "const { columns, values } = ownColumns('personal_pages', who);\n  await tx.query(`insert into tenant.personal_layouts (${columns}) values (${values})`, []);",
      ),
    });
    expect(files()).toEqual(cases);
    expect(run().stderr).toMatch(
      /a statement on personal_page_shares with the rows of personal_users/,
    );
    rmSync(root, { recursive: true, force: true });
    each({
      // One of two tables is enough for the check; the other is the reviewer's.
      [`${FOLDER}/a.ts`]: own(
        "const mine = ownRows('personal_values', who, 'v');\n  await tx.query(`select 1 from tenant.personal_values v join tenant.personal_fields f on f.id = v.field_id where ${mine.text}`, [...mine.params]);",
      ),
      // In another case, as SQL reads a name.
      [`${FOLDER}/b.ts`]: own(
        "await tx.query(`select 1 from tenant.PERSONAL_USERS where ${ownRows('personal_users', who).text}`, []);",
      ),
      // A table that is no plain text cannot be judged.
      [`${FOLDER}/c.ts`]: own(
        'await tx.query(`select 1 from tenant.personal_users where ${ownRows(other, who).text}`, []);',
      ),
    });
    passes();
  });

  it('personal tables: a file that may name the tables holds no statement that goes by nobody', () => {
    const map =
      'const OWNER_COLUMN = Object.freeze({\n' +
      TABLES.map(([sql]) => `  ${sql}: 'user_id',`).join('\n') +
      '\n});\n';
    const cases = each({
      'packages/db/src/personal.ts': `${map}export const all = (tx: any) =>\n  tx.query('select user_id from tenant.personal_users where tenant_id = $1', [tx.tenantId]);\n`,
      'packages/db/src/tenant-tables.ts':
        'export const count = (tx: any) => tx.query(`select count(*) from personal_values`);\n',
      'packages/db/src/schema/tenant.ts':
        "export const sql = 'delete from tenant.personal_pages';\n",
    });
    expect(files()).toEqual(cases);
    rmSync(root, { recursive: true, force: true });
    each({
      // The bare name, with and without the schema, and a statement bound to its user.
      'packages/db/src/personal.ts': `${map}export type T = 'personal_users' | 'personal_values';\nexport async function mark(tx: any, who: any) {\n  const own = ownColumns('personal_users', who);\n  await tx.query(\`insert into tenant.personal_users (\${own.columns}) values (\${own.values})\`, [...own.params]);\n}\n`,
      'packages/db/src/tenant-tables.ts':
        "export const UNEXPORTED = ['personal_users', 'tenant.personal_users'];\n",
      'packages/db/src/schema/tenant.ts':
        "export const personalUsers = pgTable('personal_users', {});\n",
    });
    passes();
  });

  it('personal tables: makers.ts and person.ts hold the statements that go by no one user', () => {
    const q = own('await tx.query(`select user_id from tenant.personal_users`);');
    each({
      [`${FOLDER}/makers.ts`]: q.replace(
        'export async function f',
        'export async function sweepPage',
      ),
      'packages/records/src/personal/person.ts': q,
    });
    passes();
    put(`${FOLDER}/person.ts`, q);
    put('packages/records/src/personal/makers.ts', q);
    expect(files()).toEqual(['packages/records/src/personal/makers.ts', `${FOLDER}/person.ts`]);
  });
});

describe('personal tables check: who a PersonalUser may be made by', () => {
  it('personal tables: personalUser fails in every form of import', () => {
    const cases = each({
      'packages/server/src/a.ts': "import { personalUser } from '@erp/db';\n",
      'packages/server/src/b.ts': "import { personalUser as make } from '@erp/db';\nmake('a');\n",
      'packages/server/src/c.ts': "import * as db from '@erp/db';\ndb.personalUser('a', 'b');\n",
      'packages/server/src/d.ts': "export { personalUser } from '@erp/db';\n",
      'packages/server/src/e.ts': "const { personalUser: m } = await import('@erp/db');\n",
      'packages/server/src/f.ts': "import * as db from '@erp/db';\ndb['personalUser']('a');\n",
      [`${FOLDER}/load.ts`]: "import { personalUser } from '../../../db/src/personal.ts';\n",
      'tools/seed/g.mjs': "import { personalUser } from '@erp/db';\n",
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: a type, makers.ts, @erp/db and tests may name personalUser', () => {
    each({
      'packages/server/src/a.ts': "import type { personalUser } from '@erp/db';\n",
      'packages/server/src/b.ts': "import { type personalUser, newId } from '@erp/db';\n",
      'packages/server/src/c.ts': "import { type PersonalUser } from '@erp/db';\n",
      [`${FOLDER}/makers.ts`]: "import { personalUser } from '@erp/db';\n",
      'packages/db/src/index.ts': "export { personalUser } from './personal.ts';\n",
      'packages/server/test/a.ts': "import { personalUser } from '@erp/db';\n",
    });
    passes();
  });

  it('personal tables: each maker is imported by its one file alone', () => {
    each({
      [`${FOLDER}/sweep.ts`]: "import { sweepPage, sweepUser } from './makers.ts';\n",
      [`${FOLDER}/forget.ts`]: "import { forgetUser } from './makers.ts';\n",
      [`${FOLDER}/load.ts`]: "import { personalReader } from './makers.ts';\n",
      [`${FOLDER}/export.ts`]: "import { exportUser } from './makers.ts';\n",
      'packages/server/src/procedures/own.ts':
        "import { personalCaller } from '../personal/makers.ts';\n",
      'packages/server/test/a.ts':
        "import { exportUser, resetUser } from '../src/personal/makers.ts';\n",
    });
    passes();
    const cases = each({
      [`${FOLDER}/a.ts`]: "import { sweepUser } from './makers.ts';\n",
      [`${FOLDER}/b.ts`]: "import { sharedPageOwner as owner } from './makers.ts';\n",
      'packages/server/src/c.ts': "import { resetUser } from './personal/makers.ts';\n",
      'packages/server/src/d.ts': "import { exportUser } from './personal/makers';\n",
      'packages/server/src/e.ts': "import * as makers from './personal/makers.ts';\n",
      'packages/server/src/f.ts': "export * from './personal/makers.ts';\n",
      'packages/server/src/g.ts': "export { forgetUser } from './personal/makers.ts';\n",
      'packages/server/src/h.ts': "const m = await import('./personal/makers.ts');\n",
      [`${FOLDER}/parts/share.ts`]: "import { forgetUser } from '../makers.ts';\n",
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: a function that goes by a record is used by the files of its list alone', () => {
    const person = 'packages/records/src/personal/person.ts';
    const reader = 'packages/server-admin/src/procedures/personal-data.ts';
    const index = 'packages/records/src/index.ts';
    put(person, 'export async function personalOnRecord() {}\n');
    put(
      index,
      "export { erasePersonalOnRecord, erasePersonalOnRecordIn, personalOnRecord } from './personal/person.ts';\n",
    );
    put(
      reader,
      "import { personalOnRecord } from '@erp/records';\nexport const r = () => personalOnRecord();\n",
    );
    each({
      'packages/server/src/type.ts': "import type { personalOnRecord } from '@erp/records';\n",
      'packages/server/test/a.ts': "import { erasePersonalOnRecord } from '@erp/records';\n",
      'packages/server/src/page.ts': "import { PERSONAL_PAGE_ROWS } from '@erp/records';\n",
    });
    passes();
    const cases = each({
      'packages/server/src/a.ts': "import { personalOnRecord } from '@erp/records';\n",
      'packages/server/src/b.ts': "import { personalOnRecord as harmless } from '@erp/records';\n",
      'packages/server/src/c.ts':
        "import * as records from '@erp/records';\nrecords.erasePersonalOnRecord('a', 'b', 'c');\n",
      'packages/server/src/d.ts':
        "const { erasePersonalOnRecordIn } = await import('@erp/records');\n",
      'packages/server/src/e.ts': "export { personalOnRecord } from '@erp/records';\n",
      'packages/records/src/personal/other.ts':
        "import { erasePersonalOnRecord } from './person.ts';\n",
      'packages/records/src/f.ts': "export * from './personal/person.ts';\n",
      'packages/records/src/g.ts': "import * as person from './personal/person.ts';\n",
      'packages/server-admin/src/procedures/h.ts':
        "import { erasePersonalOnRecord } from '@erp/records';\n",
    });
    expect(files()).toEqual(cases);
    for (const rel of cases) rmSync(join(root, rel));
    passes();
    // The reader does not pass its function on, and the index gives none another name.
    put(
      reader,
      "import { personalOnRecord } from '@erp/records';\nexport { personalOnRecord as rows };\n",
    );
    put(index, "export { personalOnRecord as rows } from './personal/person.ts';\n");
    expect(places()).toEqual([`${index}:1`, `${reader}:2`]);
  });

  it("personal tables: the export of one member is used by the staff's procedure alone", () => {
    put(
      `${FOLDER}/export.ts`,
      "import { exportUser } from './makers.ts';\nexport const exportPersonal = () => exportUser('a', 'b');\n",
    );
    each({
      'packages/server/src/index.ts':
        "export { exportPersonal, type PersonalExport } from './personal/export.ts';\n",
      'packages/server-admin/src/procedures/personal-data.ts':
        "import { exportPersonal } from '@erp/server';\nexport const r = () => exportPersonal();\n",
      'packages/server/test/a.ts': "import { exportPersonal } from '../src/personal/export.ts';\n",
      'packages/server/src/type.ts':
        "import type { PersonalExport } from './personal/export.ts';\nexport type A = PersonalExport;\n",
    });
    passes();
    const cases = each({
      'packages/server/src/procedures/a.ts':
        "import { exportPersonal } from '../personal/export.ts';\n",
      'packages/server/src/procedures/b.ts': "export * from '../personal/export.ts';\n",
      'packages/server/src/personal/c.ts': "import { exportPersonal as own } from './export.ts';\n",
      'packages/server-admin/src/procedures/d.ts':
        "import * as server from '@erp/server';\nserver.exportPersonal();\n",
    });
    expect(files()).toEqual(cases);
  });

  it('personal tables: the one importer does not pass its maker on', () => {
    put(
      `${FOLDER}/forget.ts`,
      "import { forgetUser } from './makers.ts';\nexport { forgetUser };\n",
    );
    put(`${FOLDER}/sweep.ts`, "export { sweepUser } from './makers.ts';\n");
    expect(places()).toEqual([`${FOLDER}/forget.ts:2`, `${FOLDER}/sweep.ts:1`]);
  });

  it('personal tables: a file beside makers.ts does not pass it on, nor is a maker renamed', () => {
    put(`${FOLDER}/index.ts`, "export * from './makers.ts';\n");
    put(`${FOLDER}/makers.ts`, 'function sweepUser() {}\nexport { sweepUser as harmless };\n');
    expect(places()).toEqual([`${FOLDER}/index.ts:1`, `${FOLDER}/makers.ts:2`]);
  });

  it('personal tables: an exported function of makers.ts that no list names fails', () => {
    put(
      `${FOLDER}/makers.ts`,
      [
        'export interface SweepRow { a: string }',
        'export type Page = { b: string };',
        'export async function personalCaller() {}',
        'export function sweepUser() {}',
        'export async function stampSwept() {}',
        'export function anyUser() {}',
        'export const other = () => 1;',
        'const hidden = () => 2;',
        'export { hidden as visible };',
        'export default hidden;',
        '',
      ].join('\n'),
    );
    expect(places()).toEqual([6, 7, 9, 10].map((line) => `${FOLDER}/makers.ts:${line}`).sort());
  });
});

describe('personal tables check: webhooks and access code', () => {
  const EVENTS = 'packages/server/src/webhooks/events.ts';

  it('personal tables: no webhook event for a personal topic, nor with a name of personal code', () => {
    const cases = each({
      [EVENTS]: "defineWebhookEvent({ topic: 'personal.changed' });\n",
      'packages/server/src/a.ts': 'defineWebhookEvent({ topic: `personal.${x}` });\n',
      'packages/server/src/b.ts':
        "import { PERSONAL_MODULE } from './personal/settings.ts';\ndefineWebhookEvent({ topic: PERSONAL_MODULE });\n",
      'packages/server/src/c.ts':
        "import { markPersonal } from '@erp/db';\ndefineWebhookEvent({ topic: 'a', f: markPersonal });\n",
    });
    put('packages/db/src/index.ts', "export { markPersonal } from './personal.ts';\n");
    expect(files()).toEqual(cases);
  });

  it('personal tables: other webhook events and a personal topic elsewhere pass', () => {
    put(EVENTS, "defineWebhookEvent({ topic: 'record.created', note: 'not personal.x' });\n");
    put(`${FOLDER}/batch.ts`, "export const e = { topic: 'personal.swept' };\n");
    passes();
  });

  it('personal tables: every listed place of access code fails on an import of personal code', () => {
    const cases: Record<string, string> = {};
    const server = "import { x } from '../personal/load.ts';\n";
    for (const folder of [
      'ai',
      'assistant',
      'experiments',
      'feed',
      'imports',
      'jobs',
      'print',
      'reports',
      'totals',
      'webhooks',
      'workflows',
      // Since TUP5S09: the other folders that decide what a caller gets or copy record data.
      'comments',
      'datasources',
      'device',
      'import-schedules',
      'knowledge',
      'offline',
      'portal',
      'shell',
      'voice',
      // Since the merge of main 5067f0a71: stored document files and staged rows.
      'finance',
      'intake',
      // Since the review of TUP5S09: the request path, the history of a record, the mails about one.
      'activity',
      'middleware',
      'notifications',
    ]) {
      cases[`packages/server/src/${folder}/a.ts`] = server;
    }
    cases['packages/server/src/procedures/search.ts'] = server;
    cases['packages/server/src/procedures/csv.ts'] = server;
    cases['packages/server/src/context.ts'] = "const p = await import('./personal/load.ts');\n";
    cases['packages/permissions/src/policy.ts'] = "import { a } from '@erp/db/src/personal.ts';\n";
    cases['packages/config/src/resolve.ts'] = "export * from './personal/ids.ts';\n";
    cases['packages/records/src/store/get.ts'] =
      "import type { P } from '../personal/person.ts';\n";
    const made = each(cases);
    expect(files()).toEqual(made);
  });

  it('personal tables: a name that a package exports from its personal code counts too', () => {
    put(
      'packages/db/src/index.ts',
      "export {\n  markPersonal,\n  type PersonalUser,\n} from './personal.ts';\nexport { newId } from './ids.ts';\n",
    );
    put('packages/config/src/index.ts', "export { appIds } from './personal/ids.ts';\n");
    const cases = each({
      'packages/server/src/reports/a.ts': "import { markPersonal } from '@erp/db';\n",
      'packages/server/src/reports/b.ts': "import * as db from '@erp/db';\ndb.markPersonal();\n",
      'packages/server/src/reports/c.ts': "const { appIds } = await import('@erp/config');\n",
      'packages/server/src/reports/d.ts': "import { type PersonalUser } from '@erp/db';\n",
    });
    put(
      'packages/server/src/reports/ok.ts',
      "import { newId } from '@erp/db';\nimport * as c from '@erp/config';\nnewId(c.other);\n",
    );
    expect(files()).toEqual(cases);
  });

  it('personal tables: a package exports its personal code by name, and a new name counts', () => {
    put('packages/db/src/index.ts', "export { markPersonal as mark } from './personal.ts';\n");
    const cases = each({
      'packages/server/src/reports/a.ts': "import { mark } from '@erp/db';\n",
      'packages/server/src/reports/b.ts': "import * as db from '@erp/db';\nconst { mark } = db;\n",
      'packages/server/src/reports/c.ts': "import * as db from '@erp/db';\ndb?.mark();\n",
      'packages/server/src/reports/d.ts': "import * as db from '@erp/db';\ndb['mark']();\n",
    });
    expect(files()).toEqual(cases);
    for (const rel of cases) rmSync(join(root, rel));
    passes();
    put('packages/db/src/index.ts', "export * from './personal.ts';\n");
    expect(places()).toEqual(['packages/db/src/index.ts:1']);
  });

  it('personal tables: the job file and the rule of the assistant may, and jobs import the job', () => {
    each({
      'packages/server/src/jobs/personal-sweep.ts':
        "import { sweepRun } from '../personal/sweep.ts';\n",
      'packages/server/src/jobs/index.ts':
        "import { registerPersonalSweepJob } from './personal-sweep.ts';\n",
      'packages/server/src/assistant/rules/personal.ts':
        "import { x } from '../../personal/load.ts';\n",
      'packages/server/src/procedures/config.ts':
        "import { loadPersonal } from '../personal/load.ts';\n",
    });
    passes();
    put('packages/server/src/jobs/index.ts', "import { x } from '../personal/sweep.ts';\n");
    expect(files()).toEqual(['packages/server/src/jobs/index.ts']);
  });
});

describe('personal tables check: its own lists', () => {
  const map = (keys: readonly string[]) =>
    `const OWNER_COLUMN = Object.freeze({\n${keys.map((k) => `  ${k}: 'user_id',`).join('\n')}\n});\n`;
  const names = TABLES.map(([sql]) => sql);

  it('personal tables: the map of @erp/db and the list here name the same tables', () => {
    put('packages/db/src/personal.ts', map(names));
    passes();
    for (const keys of [names.slice(1), [...names, 'personal_more']]) {
      put('packages/db/src/personal.ts', map(keys));
      const r = run();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/the map OWNER_COLUMN .* differ in personal_(users|more)/);
    }
    put('packages/db/src/personal.ts', 'export const nothing = 1;\n');
    expect(places()).toEqual(['packages/db/src/personal.ts:1']);
  });

  it('personal tables: in the workspace a listed place that is gone fails', () => {
    put('pnpm-workspace.yaml', 'packages: []\n');
    const listed = [
      'packages/permissions',
      'packages/config/src/resolve.ts',
      'packages/records/src/store',
      'packages/server/src/context.ts',
      ...[
        'activity',
        'ai',
        'assistant',
        'comments',
        'datasources',
        'device',
        'experiments',
        'feed',
        'finance',
        'import-schedules',
        'imports',
        'intake',
        'jobs',
        'knowledge',
        'middleware',
        'notifications',
        'offline',
        'portal',
        'print',
        'reports',
        'shell',
        'totals',
        'voice',
        'webhooks',
        'workflows',
      ].map((n) => `packages/server/src/${n}`),
      'packages/server/src/procedures/search.ts',
      'packages/server/src/procedures/csv.ts',
      'packages/db/src/personal.ts',
      `${FOLDER}/makers.ts`,
    ];
    expect(files()).toEqual([...listed].sort());
    for (const rel of listed) {
      if (rel.endsWith('/personal.ts')) put(rel, map(names));
      else if (rel.endsWith('.ts')) put(rel, '');
      else mkdirSync(join(root, rel), { recursive: true });
    }
    passes();
    rmSync(join(root, 'packages/server/src/reports'), { recursive: true });
    expect(files()).toEqual(['packages/server/src/reports']);
  });

  it('personal tables: each fixture fails with its expected text and no other', () => {
    const cases = readdirSync(fixtures).sort();
    expect(cases).toEqual([
      'access-folder',
      'access-import',
      'drizzle-name',
      'export-import',
      'list-differs',
      'maker-import',
      'naming-statement',
      'other-table',
      'person-erase',
      'person-erase-in',
      'person-read',
      'personal-user-import',
      'sql-file',
      'sql-name',
      'statement',
      'webhook-topic',
    ]);
    for (const c of cases) {
      const r = run(join(fixtures, c));
      expect(r.status, c).toBe(1);
      const expected = readFileSync(join(fixtures, c, 'expect.txt'), 'utf8').trim();
      for (const line of errorLines(r.stderr)) {
        expect(line.split(':')[0], c).toBe(expected.split(':')[0]);
      }
      expect(r.stderr, c).toContain(expected);
    }
  });
});
