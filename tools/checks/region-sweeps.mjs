// Fails when code of the client's deployments walks the tenants or the databases of every region:
// `sweep_tenants`, `billing_notices_claim` (the notices of every region), or one of the lists of
// databases that know no region (`tenantDatabaseIds`, `configuredDatabaseIds`,
// `dispatchDatabaseIds`), in apps/client, apps/worker, packages/server or packages/jobs. A
// deployment works only on what its region serves (docs/design/part-31.md 2.19): loops go through
// `sweepLocalTenants` and `localDatabaseIds` of @erp/db and `localDispatchIds` of @erp/db/queue. The
// names are looked for in code and in strings (SQL), however the function is reached; comments are
// not code. Tests are left out, and one file for one name (EXCEPT).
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
};
/** The names above that list databases; the others reach tenants. */
const DATABASES = /DatabaseIds$/;
/**
 * The one file that may use one of the names: the job harness of the tests (`@erp/jobs/testing`),
 * which is under src because the tests of other packages import it. It opens a scratch queue in
 * every database of the test run and touches only the tenants a test gives it.
 */
const EXCEPT = { 'packages/jobs/src/testing.ts': 'dispatchDatabaseIds' };
const NAME = new RegExp(`\\b(${Object.keys(INSTEAD).join('|')})\\b`, 'g');

const errors = [];
const files = sourceFiles(root, { extensions: codeExtensions }).filter(
  (rel) => FOLDERS.some((f) => rel.startsWith(f)) && !isTestPath(rel) && !TESTS.test(rel),
);
for (const rel of files) {
  const text = read(root, rel);
  for (const token of tokens(text)) {
    for (const m of token.text.matchAll(NAME)) {
      if (EXCEPT[rel] === m[1]) continue;
      const what = DATABASES.test(m[1]) ? 'databases' : 'tenants';
      errors.push(
        `${rel}:${lineOf(text, token.at + m.index)}: ${m[1]} reaches the ${what} of every region (${INSTEAD[m[1]]})`,
      );
    }
  }
}
finish('region-sweeps', errors, `${files.length} files`);
