// Fails when a database driver is imported, or a name ending in _DATABASE_URL appears, anywhere
// in apps/** or packages/** outside packages/db (R30). Every other package gets connections
// from @erp/db.
import { codeExtensions, finish, lineOf, read, rootFromArgs, sourceFiles } from './lib.mjs';

const root = rootFromArgs();
const driverNames = [
  'pg',
  'pg-boss',
  'postgres',
  '@neondatabase/serverless',
  'pg-native',
  'pg-pool',
  '@electric-sql/pglite',
  '@vercel/postgres',
];
// drizzle-orm entries that open a connection (every dialect, and the generic `connect`);
// pg-core, sql, etc. only describe schemas.
const drizzleDrivers = [
  'connect',
  'prisma',
  'node-postgres',
  'postgres-js',
  'neon-http',
  'neon-serverless',
  'neon-websocket',
  'pglite',
  'vercel-postgres',
  'aws-data-api',
  'xata-http',
  'pg-proxy',
  'bun-sql',
  'postgres-proxy',
  'gel',
  'mysql2',
  'mysql-proxy',
  'planetscale-serverless',
  'tidb-serverless',
  'singlestore',
  'libsql',
  'better-sqlite3',
  'bun-sqlite',
  'd1',
  'durable-sqlite',
  'expo-sqlite',
  'op-sqlite',
  'sql-js',
  'sqlite-proxy',
];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const driver = new RegExp(
  `^(${driverNames.map(escapeRe).join('|')})(/.*)?$|^drizzle-orm/(${drizzleDrivers.map(escapeRe).join('|')})(/.*)?$`,
);
const specifier =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"`])([^'"`\n]+)\1/g;
const urlName = /[A-Za-z0-9_]*_DATABASE_URL\b/g;

const errors = [];
const files = sourceFiles(root, { skip: (rel) => rel.startsWith('packages/db/') });
for (const rel of files) {
  const text = read(root, rel);
  const isCode = codeExtensions.some((x) => rel.endsWith(x));
  if (isCode) {
    for (const m of text.matchAll(specifier)) {
      if (driver.test(m[2])) errors.push(`${rel}:${lineOf(text, m.index)}: imports ${m[2]}`);
    }
  }
  if (rel.endsWith('package.json')) {
    const pkg = JSON.parse(text);
    for (const f of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ]) {
      for (const name of Object.keys(pkg[f] ?? {})) {
        if (driver.test(name)) errors.push(`${rel}: depends on ${name}`);
      }
    }
  }
  for (const m of text.matchAll(urlName)) {
    errors.push(`${rel}:${lineOf(text, m.index)}: names ${m[0]}`);
  }
}
finish('db-access', errors, `${files.length} files outside packages/db`);
