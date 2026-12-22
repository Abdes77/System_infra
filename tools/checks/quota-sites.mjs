// Every procedure that grows a quota carries it (docs/design/part-06.md 4.2 and 10.1): each
// procedure listed under a key of `QUOTA_SITES` (packages/api-contract/src/quota.ts) that exists in
// the tenant contract must have `meta.quota` set to that key, so the request path refuses it with
// `402 QUOTA_EXCEEDED` once the quota is used up. A listed procedure that does not exist yet passes
// (its track adds the meta with the procedure). The contract and `QUOTA_SITES` are loaded from
// `packages/api-contract/src/index.ts` (through tsx), as `feature-keys.mjs` loads the contracts.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { finish, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const errors = [];
const REL = 'packages/api-contract/src/index.ts';

const isProcedure = (x) =>
  (typeof x === 'object' || typeof x === 'function') &&
  x !== null &&
  typeof x['~orpc'] === 'object' &&
  x['~orpc'] !== null &&
  'meta' in x['~orpc'];

/** The procedure at a `group.name` path of the contract, or undefined. */
function procedureAt(contract, path) {
  let node = contract;
  for (const part of path.split('.')) {
    if (typeof node !== 'object' && typeof node !== 'function') return undefined;
    if (node === null || !Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return isProcedure(node) ? node : undefined;
}

let checked = 0;
let missing = 0;
const file = join(root, REL);
if (!existsSync(file)) errors.push(`${REL} is missing`);
else {
  let mod = null;
  try {
    mod = await tsImport(pathToFileURL(file).href, import.meta.url);
  } catch (e) {
    errors.push(`${REL} does not load: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (mod) {
    const { contract, QUOTA_SITES: sites } = mod;
    if (typeof contract !== 'object' || contract === null)
      errors.push(`${REL} exports no contract`);
    else if (typeof sites !== 'object' || sites === null || Array.isArray(sites)) {
      errors.push(`${REL} exports no QUOTA_SITES object`);
    } else {
      for (const key of Object.keys(sites).sort()) {
        const list = sites[key];
        if (!Array.isArray(list)) {
          errors.push(`QUOTA_SITES['${key}'] is not a list of procedures`);
          continue;
        }
        for (const path of list) {
          const p = typeof path === 'string' ? procedureAt(contract, path) : undefined;
          if (!p) {
            missing++;
            continue;
          }
          checked++;
          const quota = p['~orpc'].meta?.quota;
          if (quota === undefined) {
            errors.push(`procedure ${path} is a site of quota ${key} but has no meta.quota`);
          } else if (quota !== key) {
            errors.push(
              `procedure ${path} is a site of quota ${key} but its meta.quota is ${JSON.stringify(quota)}`,
            );
          }
        }
      }
    }
  }
}

finish(
  'quota-sites',
  errors,
  `${checked} quota sites carry their meta.quota (${missing} listed procedures not in the contract yet)`,
);
