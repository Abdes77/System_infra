// Fails when a file outside the sign-in folders imports the Drizzle definitions of schema `auth`
// or `staff`, or contains SQL that names an `auth.` or `staff.` table (docs/contracts/tenancy.md
// §1.3 and §7). The sign-in folders: packages/db/src/schema/, packages/server/src/auth/,
// packages/server/src/billing/ and packages/server-admin/src/auth/. Other code calls the
// functions those folders export. Tests (a `test/` or `e2e/` folder, `*.test.*`, `*.spec.*`)
// and tools/** are exempt; migrations are SQL files, not code, and are not scanned.
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();

const ALLOWED = [
  'packages/db/src/schema/',
  'packages/server/src/auth/',
  'packages/server/src/billing/',
  'packages/server-admin/src/auth/',
];
const isTest = (rel) =>
  /(^|\/)(test|tests|e2e|__tests__)\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);

// An import of the table definitions: `.../schema/auth(.ts)`, `@erp/db/schema/staff`, and so on.
const specifier =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;
const schemaModule = /(^|\/)schema\/(auth|staff)(\.[cm]?[jt]sx?)?$/;
// SQL that names a table of the two schemas, quoted or not: `from auth.session`,
// `insert into "staff"."user"`, `update auth."user"`, `grant select on auth.member`.
const sqlTable =
  /\b(from|join|into|update|table|references|truncate|on)\s+(only\s+)?"?(auth|staff)"?\s*\.\s*"?[a-z_][a-z0-9_]*"?/gi;

const errors = [];
const files = sourceFiles(root, {
  extensions: codeExtensions,
  skip: (rel) => isTest(rel) || ALLOWED.some((a) => rel.startsWith(a)),
});
for (const rel of files) {
  const text = read(root, rel);
  for (const m of text.matchAll(specifier)) {
    if (schemaModule.test(m[2])) {
      errors.push(`${rel}:${lineOf(text, m.index)}: imports the table definitions ${m[2]}`);
    }
  }
  for (const m of text.matchAll(sqlTable)) {
    errors.push(`${rel}:${lineOf(text, m.index)}: SQL names a sign-in table: ${m[0]}`);
  }
}
finish('auth-imports', errors, `${files.length} files outside the sign-in folders`);
