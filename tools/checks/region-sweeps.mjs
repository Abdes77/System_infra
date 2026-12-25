// Fails when code of the client's deployments walks the tenants or the databases of every region:
// `sweep_tenants`, `billing_notices_claim` (the notices of every region), or one of the lists of
// databases that know no region (`tenantDatabaseIds`, `configuredDatabaseIds`,
// `dispatchDatabaseIds`), in apps/client, apps/worker, packages/server or packages/jobs; or names
// databases itself, which are then served in any region: `namedQueueDatabases`, `namedDatabases`,
// and the option `databaseIds` of `startWorker` and `drainOnce`, a seam for tests alone. A
// deployment works only on what its region serves (docs/design/part-31.md 2.19): loops go through
// `sweepLocalTenants` and `localDatabaseIds` of @erp/db and `localDispatchIds` or `queueDatabases` of
// @erp/db/queue. The
// names are looked for in code and in strings (SQL), however the function is reached; comments are
// not code. Tests are left out, and the files of EXCEPT for the names beside them.
import {
  codeExtensions,
  finish,
  isTestPath,
  lineOf,
  read,
  rootFromArgs,
  sourceFiles,
  tokens,
} from './lib.mjs';

const root = rootFromArgs();
const FOLDERS = ['apps/client/', 'apps/worker/', 'packages/server/', 'packages/jobs/'];
const TESTS = /\.test\.[cm]?[jt]sx?$/;
const INSTEAD = {
  sweep_tenants: 'use sweepLocalTenants of @erp/db',
  billing_notices_claim:
    'use billing_notices_claim_region with appRegion(); a loop over tenants uses sweepLocalTenants of @erp/db',
  tenantDatabaseIds: 'use localDatabaseIds of @erp/db',
  configuredDatabaseIds: 'use localDatabaseIds of @erp/db',
  dispatchDatabaseIds: 'use localDispatchIds of @erp/db/queue',
  namedQueueDatabases: 'use queueDatabases of @erp/db/queue',
  namedDatabases: 'use queueDatabases of @erp/db/queue',
  databaseIds: 'leave it out: the default is queueDatabases of @erp/db/queue',
};
/** The names above that list databases; the others reach tenants. */
const DATABASES = /database(Ids|s)$/i;
/**
 * The files that may use some of the names. The job harness of the tests (`@erp/jobs/testing`) is
 * under src because the tests of other packages import it: it opens a scratch queue in every
 * database of the test run and touches only the tenants a test gives it. lane.ts, worker.ts and
 * drain.ts are the test seam `databaseIds` itself. The option of that name in expire-job.ts is a
 * seam too, and what it names still meets the region guard of `expireFeed`.
 */
const EXCEPT = {
  'packages/jobs/src/testing.ts': ['dispatchDatabaseIds'],
  'packages/jobs/src/lane.ts': ['namedQueueDatabases', 'namedDatabases'],
  'packages/jobs/src/worker.ts': ['namedDatabases', 'databaseIds'],
  'packages/jobs/src/drain.ts': ['namedDatabases', 'databaseIds'],
  'packages/server/src/feed/expire-job.ts': ['databaseIds'],
};
const NAME = new RegExp(`\\b(${Object.keys(INSTEAD).join('|')})\\b`, 'g');

const errors = [];
const files = sourceFiles(root, { extensions: codeExtensions }).filter(
  (rel) => FOLDERS.some((f) => rel.startsWith(f)) && !isTestPath(rel) && !TESTS.test(rel),
);
for (const rel of files) {
  const text = read(root, rel);
  for (const token of tokens(text)) {
    for (const m of token.text.matchAll(NAME)) {
      if (EXCEPT[rel]?.includes(m[1])) continue;
      const what = DATABASES.test(m[1]) ? 'databases' : 'tenants';
      errors.push(
        `${rel}:${lineOf(text, token.at + m.index)}: ${m[1]} reaches the ${what} of every region (${INSTEAD[m[1]]})`,
      );
    }
  }
}
finish('region-sweeps', errors, `${files.length} files`);
