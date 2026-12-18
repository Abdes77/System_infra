// pnpm contract:export: writes the API contracts of this checkout to
//   contracts/<YYYY-MM-DD>-<buildId>.json         the tenant contract (`contractToJson`)
//   contracts/<YYYY-MM-DD>-<buildId>-admin.json   the staff contract
//   contracts/<YYYY-MM-DD>-<buildId>-public.json  the public procedures only (`publicApi`)
//   contracts/<YYYY-MM-DD>-<buildId>-portal.json  the portal contract
// `pnpm check:contract` compares the current contracts with every export of the last 30 days
// (docs/ARCHITECTURE.md section 10), and with every `-public` export of the last 365 days
// (docs/design/part-09.md 2.6). `BUILD_ID` sets the build id (tools/build/build-id.mjs).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildId } from '../build/build-id.mjs';
import { currentContracts } from './current.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const id = buildId();
const date = new Date().toISOString().slice(0, 10);
const { tenant, admin, public: publicJson, portal } = await currentContracts(root);
const dir = join(root, 'contracts');
mkdirSync(dir, { recursive: true });
for (const [suffix, json] of [
  ['', tenant],
  ['-admin', admin],
  ['-public', publicJson],
  ['-portal', portal],
]) {
  const file = join(dir, `${date}-${id}${suffix}.json`);
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`);
  console.log(`contract:export wrote contracts/${date}-${id}${suffix}.json`);
}
