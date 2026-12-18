// A public procedure (meta `publicApi: true`, callable with an API key under /api/v1) must be one
// a key can safely call. The rule (the same words as the JSDoc of `ProcedureMeta.publicApi`): a
// public procedure fails when `scope !== 'tenant'`, when `grant !== undefined` (an empty list
// too), or when `lockExempt === true`.
// The contract comes from the source through tsx (`tenantContractModule`). A root with a
// `current/` folder (a selftest fixture) gives it as `current/contract.json`, a `ContractJson`.
// The document rules of T09DS02 are added below the rule of the meta.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tenantContractModule } from '../contract/current.mjs';
import { finish, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const errors = [];

let json;
if (existsSync(join(root, 'current'))) {
  json = JSON.parse(readFileSync(join(root, 'current', 'contract.json'), 'utf8'));
} else {
  const mod = await tenantContractModule(root);
  json = mod.contractToJson(mod.contract);
}

const publicProcedures = json.procedures.filter((p) => p.meta?.publicApi === true);
for (const p of publicProcedures) {
  const meta = p.meta;
  if (meta.scope !== 'tenant') {
    errors.push(
      `${p.path}: public procedure has scope ${JSON.stringify(meta.scope ?? null)}; the rule needs scope 'tenant'`,
    );
  }
  if (meta.grant !== undefined) {
    errors.push(
      `${p.path}: public procedure has a grant (${JSON.stringify(meta.grant)}); the rule allows none, an empty list included`,
    );
  }
  if (meta.lockExempt === true) {
    errors.push(`${p.path}: public procedure is lockExempt; the rule allows none`);
  }
}

finish('public-api', errors, `${publicProcedures.length} public procedures`);
