// Fails when code outside packages/server/src/notifications/notify.ts inserts into
// `tenant.notifications` (docs/design/part-07.md sections 2.3 and 9): SQL `insert into
// tenant.notifications` in any case and spacing, quoted names included, or a Drizzle
// `.insert(notifications)`. `notify()` is the one function that creates notifications; other code
// calls it. Tests (a `test/` or `e2e/` folder, `*.test.*`, `*.spec.*`) and tools/** are exempt;
// migrations are SQL files, not code, and are not scanned.
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();

const ALLOWED = new Set(['packages/server/src/notifications/notify.ts']);
const isTest = (rel) =>
  /(^|\/)(test|tests|e2e|__tests__)\//.test(rel) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(rel);

// `insert into tenant.notifications`, `INSERT  INTO "tenant" . "notifications"`, across lines.
const sqlInsert =
  /\binsert\s+into\s+(?:only\s+)?"?tenant"?\s*\.\s*"?notifications"?(?![a-z0-9_"])/gi;
// `db.insert(notifications)`, `tx.insert(schema.notifications)`, `insert(tenant.notifications)`.
const drizzleInsert = /\.\s*insert\s*\(\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)*notifications\s*\)/g;

const errors = [];
const files = sourceFiles(root, {
  extensions: codeExtensions,
  skip: (rel) => isTest(rel) || ALLOWED.has(rel),
});
for (const rel of files) {
  const text = read(root, rel);
  for (const m of text.matchAll(sqlInsert)) {
    errors.push(
      `${rel}:${lineOf(text, m.index)}: SQL inserts into tenant.notifications outside notify(): ${m[0].replace(/\s+/g, ' ')}`,
    );
  }
  for (const m of text.matchAll(drizzleInsert)) {
    errors.push(
      `${rel}:${lineOf(text, m.index)}: a Drizzle insert into notifications outside notify(): ${m[0].replace(/\s+/g, ' ')}`,
    );
  }
}
finish('notify-only', errors, `${files.length} files; only notify() inserts notifications`);
