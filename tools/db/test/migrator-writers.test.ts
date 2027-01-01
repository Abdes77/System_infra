// Whoever writes a tenant's rows as the migrator must keep off a tenant that is being moved
// (`packages/db/src/move-guard.ts`, TS6DS14): `hosting.enter` lets the migrator pass, so nothing else
// stops such a write in the read-only window, and one that comes after the comparison is lost at the
// switch. This test reads the sources of `tools`, `packages` and `apps` and counts, per file, the places
// that open a tenant's database as the migrator. Each file stands below with that count: it asks the
// guard, or the reason says why it need not. A new file, and a new place in one that is listed, fails
// until somebody has looked at it. It finds the calls by their text: the role `'migrator'` in the call, a
// role in a variable where the file has that word, the address by `tenantUrlOf` or by the name of its
// variable, and a process that takes the role for all its calls. It does not see an address or a role
// that another file hands over, nor whether each write of a guarded file is inside the guard.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** They run against databases of their own on one machine, where no tenant of a customer is. */
const LOCAL_ONLY =
  /^(tools\/(kpi|perf|seed|rehearse|isolation|e2e)\/|packages\/[a-z-]+\/src\/testing\.ts$)/;
/** Not looked into: tests, and what others wrote or a build made. */
const SKIPPED_FOLDER = /^(test|node_modules|dist|migrations|\..*)$/;
const SOURCE_FILE = /(?<!\.test|\.d)\.(ts|tsx|mts|js|mjs|cjs)$/;

/**
 * Why a file is listed. `guarded`: it must call `withToolLocks`. `online`: a step of `pnpm db:online`,
 * which starts none while a move is under way and keeps moves out while one runs. `reads`: no write.
 */
type Why = string;
const WHOLE_DATABASE = 'the partitions of the whole database, no row of one tenant';
const KNOWN: Readonly<Record<string, readonly [places: number, why: Why]>> = {
  'packages/db/src/archive-drop.ts': [
    3,
    'drops a month only when no tenant of it moves (`archive-moves.ts`)',
  ],
  'packages/db/src/change-feed.ts': [
    2,
    'the write of `pnpm feed:reset`, whose guard is in tools/db/feed-reset.mjs; the names of databases',
  ],
  'packages/db/src/copy/move.ts': [2, 'the move itself'],
  'packages/db/src/copy/open.ts': [1, 'the move itself'],
  'packages/db/src/create.ts': [
    2,
    'compares the servers of the addresses, and the address of the platform; no tenant lives in what it makes or drops',
  ],
  'packages/db/src/dated-parts.ts': [1, WHOLE_DATABASE],
  'packages/db/src/generated/apply.ts': [
    2,
    'asks the moves itself, under the lock of the migrations; the other place tells the databases apart',
  ],
  'packages/db/src/generated/replay.ts': [1, 'the move itself, on its target'],
  'packages/db/src/isolation-probe.ts': [1, 'reads'],
  'packages/db/src/logs-switch.ts': [6, 'guarded'],
  'packages/db/src/migrate-targets.ts': [
    3,
    'the addresses only, for migrations, partitions and looks; the ids, for commands that are counted',
  ],
  'packages/db/src/migrate.ts': [
    2,
    'migrations change the tables of every tenant alike; a window keeps them out',
  ],
  'packages/db/src/online.ts': [1, 'online'],
  'packages/db/src/records-split.ts': [
    4,
    'online, and `revertTenantRecords`, whose guard is in tools/db/storage.mjs',
  ],
  'packages/db/src/registry-write.ts': [
    1,
    'the address whose database is asked for its own id and its roles; writes the registry only',
  ],
  'packages/db/src/storage.ts': [
    3,
    '`setRecordStorage` has no command, only tools/perf/writes.ts; the default is of the whole database',
  ],
  'packages/db/src/tenant-db.ts': [2, 'opens for the role of its caller, who is counted'],
  'tools/checks/ci-workflow.mjs': [1, 'the name of a secret in the text of the workflow'],
  'tools/checks/deploy-build.mjs': [1, 'migrates a scratch database of its own'],
  'tools/config/hidden-reads.ts': [1, 'reads'],
  'tools/config/online.ts': [2, 'online'],
  'tools/config/storage.ts': [3, 'guarded'],
  'tools/db/move.mjs': [1, 'asks whether the addresses of `client` and `admin` are there'],
  'tools/db/parts.mjs': [1, WHOLE_DATABASE],
  'tools/db/regions-target.mjs': [3, 'makes the local target `regions`'],
  'tools/documents/typed-check.mjs': [1, 'reads'],
  'tools/money/default-entities.ts': [2, 'guarded'],
  'tools/portal/end-links.mjs': [5, 'guarded'],
  'tools/records/backfill-links.ts': [1, 'online'],
  'tools/records/backfill-versions.ts': [1, 'online'],
  'tools/records/index-fill.ts': [1, 'online'],
  'tools/search/backfill.ts': [1, 'online'],
  'tools/standby/config.mjs': [3, 'the addresses only, those of the standby for its own migration'],
  'tools/standby/hosting.mjs': [1, 'reads the names only'],
  'tools/standby/migrate.mjs': [1, 'the names only: which databases have no standby'],
};
/** The commands whose write is in a file of `packages/db/src`: there the guard is theirs. */
const GUARDED_COMMANDS = ['tools/db/feed-reset.mjs', 'tools/db/storage.mjs'];

/** The places in a source that open a tenant's database as the migrator, comments left out. */
export function placesIn(source: string): number {
  if (!/['"]migrator['"]|MIGRATOR_TENANT_DATABASE_URL/.test(source)) return 0;
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');
  const count = (form: RegExp): number => code.match(form)?.length ?? 0;
  const tenantUrls = /\btenantUrls\b/.test(code);
  let places =
    count(
      /\b(tenantDbFor|getTenantDb|snapshotTenantDb|openTenantPool|tenantPool|databaseUrl)\([^;]*?,\s*['"]migrator['"]/g,
    ) +
    count(/\bwithConn\(\s*['"]migrator['"],(?!\s*['"]platform['"])/g) +
    count(/\b(tenantUrlOf|setDbRole)\(\s*['"]migrator['"]/g) +
    count(/\bMIGRATOR_TENANT_DATABASE_URL/g);
  if (tenantUrls) places += count(/\bloadDbEnv\(\s*['"]migrator['"]/g);
  if (!/['"]migrator['"]/.test(code)) return places;
  // The role in a variable, which may be the migrator's here: the second argument, or the first.
  places +=
    count(
      /\b(tenantDbFor|getTenantDb|openTenantPool|tenantPool|databaseUrl)\((?:[^,;()]|\([^()]*\))*,\s*(?!undefined\b)[A-Za-z_$][\w$.]*\s*[,)]/g,
    ) +
    count(/\bwithConn\(\s*[A-Za-z_$][\w$.]*\s*,(?!\s*['"]platform['"])/g) +
    count(/\b(tenantUrlOf|setDbRole)\(\s*[A-Za-z_$][\w$.]*\s*[,)]/g);
  if (tenantUrls) places += count(/\bloadDbEnv\(\s*[A-Za-z_$][\w$.]*\s*[,)]/g);
  return places;
}

const isGuarded = (source: string): boolean => /\bwithToolLocks\(/.test(source);

/** What is wrong with the list for these sources, one line each. */
export function problemsOf(
  sources: ReadonlyMap<string, string>,
  known: typeof KNOWN = KNOWN,
): string[] {
  const problems: string[] = [];
  for (const [file, source] of sources) {
    const places = placesIn(source);
    const [expected, why] = known[file] ?? [0, ''];
    if (places !== expected) {
      problems.push(
        `${file}: ${places} place(s) open a tenant as the migrator, ${expected} listed: write under withToolLocks, or list it with its reason`,
      );
    }
    if (why === 'guarded' && !isGuarded(source)) {
      problems.push(`${file}: listed as guarded, and does not call withToolLocks`);
    }
  }
  for (const file of Object.keys(known)) {
    if (!sources.has(file)) problems.push(`${file}: listed, and not there`);
  }
  return problems.sort();
}

function sourcesOf(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of readdirSync(`${ROOT}${folder}`, { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDER.test(entry.name)) walk(path);
      } else if (SOURCE_FILE.test(entry.name) && !LOCAL_ONLY.test(path)) {
        out.set(path, readFileSync(`${ROOT}${path}`, 'utf8'));
      }
    }
  };
  for (const top of ['tools', 'packages', 'apps']) walk(top);
  return out;
}

describe('who opens a tenant’s database as the migrator', () => {
  it('asks the guard, or is listed with its reason', () => {
    const sources = sourcesOf();
    expect(sources.size).toBeGreaterThan(1_000);
    expect(problemsOf(sources)).toEqual([]);
    for (const file of GUARDED_COMMANDS) {
      expect(isGuarded(sources.get(file) ?? ''), file).toBe(true);
    }
  });

  it('a planted file, a new place in a listed one and a lost guard each fail', () => {
    const open = "const db = tenantDbFor(id, 'migrator', env);\n";
    const known = { 'tools/x/known.ts': [1, 'guarded'] } as const;
    const listed = (source: string) => new Map([['tools/x/known.ts', source]]);
    const guard = 'await withToolLocks(env, {}, run);\n';
    expect(problemsOf(listed(open + guard), known)).toEqual([]);
    expect(problemsOf(listed(open + open + guard), known)).toHaveLength(1);
    expect(problemsOf(listed(open), known)).toEqual([
      'tools/x/known.ts: listed as guarded, and does not call withToolLocks',
    ]);
    const planted = new Map([...listed(open + guard), ['tools/x/new.mjs', open]]);
    expect(problemsOf(planted, known)).toEqual([expect.stringMatching(/^tools\/x\/new\.mjs: 1 /)]);
    expect(problemsOf(new Map(), known)).toEqual(['tools/x/known.ts: listed, and not there']);
  });

  it.each([
    ["getTenantDb(\n  tenantId,\n  'migrator',\n)", 1],
    ["await openTenantPool(databaseId, 'migrator', env)", 1],
    ["withConn('migrator', target, fn)", 1],
    ["const { tenantUrls } = loadDbEnv('migrator', env);", 1],
    ["connect(tenantUrlOf('migrator', databaseId, env))", 1],
    ["setDbRole('migrator');\nawait commitChange(getTenantDb(tenantId), change);", 1],
    ["connect(process.env.MIGRATOR_TENANT_DATABASE_URL_B ?? '')", 1],
    ["const ROLE = 'migrator';\nconst db = tenantDbFor(tenantId, ROLE, env);", 1],
    ["const ROLE = 'migrator';\nconst db = tenantDbFor(idOf(row), ROLE);", 1],
    ["const ROLE = 'migrator';\nwithConn(ROLE, target, fn);", 1],
    ["const ROLE = 'migrator';\nconst { tenantUrls } = loadDbEnv(ROLE, env);", 1],
    // The platform database, another role, and a comment.
    ["const ROLE = 'migrator';\nwithConn(ROLE, 'platform', fn);", 0],
    ["const ROLE = 'admin';\nconst db = tenantDbFor(tenantId, ROLE, env);", 0],
    ["// connect(process.env.MIGRATOR_TENANT_DATABASE_URL ?? '')", 0],
    ["withConn('migrator', 'platform', fn)", 0],
    ["loadDbEnv('migrator', env).platformUrl", 0],
    ["tenantDbFor(id, 'admin', env); platformApi('migrator', env)", 0],
    ["// tenantDbFor(tenantId, 'migrator', env)", 0],
    ["/* tenantDbFor(tenantId, 'migrator', env) */", 0],
  ])('%j has %i', (source, places) => {
    expect(placesIn(source)).toBe(places);
  });
});
