// Fails when code of the client's deployments walks the tenants of every region: `sweep_tenants`,
// or `billing_notices_claim` (the notices of every region), in apps/client, apps/worker,
// packages/server or packages/jobs. A deployment works only on the tenants its region serves
// (docs/design/part-31.md 2.19): loops go through `sweepLocalTenants` of @erp/db. The names are
// looked for in code and in strings (SQL), however the function is reached; comments are not code.
// Tests are left out.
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
      errors.push(
        `${rel}:${lineOf(text, token.at + m.index)}: ${m[1]} reaches the tenants of every region (${INSTEAD[m[1]]})`,
      );
    }
  }
}
finish('region-sweeps', errors, `${files.length} files`);
