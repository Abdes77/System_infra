// assistant-actions.mjs [root] [--only-groups=a,b]: every procedure of the client API has one row
// that says how the assistant may use it (docs/design/part-46.md D2 and D4; docs/HOWTO.md, "Tell
// the assistant about a new procedure"). The contract is loaded from
// `packages/api-contract/src/index.ts` and the rows from
// `packages/server/src/assistant/rules/index.ts` (through tsx, as `quota-sites.mjs` does), so a
// group file the index does not import counts for nothing. It fails for:
//   1. a procedure without a row, and a row without a procedure;
//   2. class `read` on a procedure whose effect is not `read` (a missing effect is `change`);
//   3. a class below `always` for a procedure whose name starts with one of ASKING_NAMES, that has
//      a grant and an effect other than `read`, or whose effect is `spend`;
//   4. a `never` row without `why`;
//   5. any class but `never` for a procedure that is not of scope `tenant` or loads access lazily;
//   6. a `write` row that is not in WRITE_ROWS;
//   7. `covers` on a row other than those of COVERS_ROWS.
// `--only-groups` looks at the procedures and rows of the named contract groups only.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { finish, repoRoot } from './lib.mjs';

/** The rows of class `write`: they can be saved without a question, so the list is closed. */
const WRITE_ROWS = [
  'records.create',
  'records.update',
  'print.render',
  'print.outputAttach',
  'reports.export',
  'notifications.archive',
  'notifications.markRead',
  'notifications.prefsSet',
  'inbox.leads.markRead',
];
/** The rows a permit can cover. */
const COVERS_ROWS = ['records.create', 'records.update'];
/** What the last part of a path starts with when the action is asked every time. */
const ASKING_NAMES = ['remove', 'delete', 'send', 'publish', 'rollback', 'invite', 'pay', 'post'];

const CONTRACT = 'packages/api-contract/src/index.ts';
const RULES = 'packages/server/src/assistant/rules';
const HOWTO = 'docs/HOWTO.md "Tell the assistant about a new procedure"';

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--')) ?? repoRoot;
const only = args
  .find((a) => a.startsWith('--only-groups='))
  ?.slice('--only-groups='.length)
  .split(',')
  .map((g) => g.trim())
  .filter((g) => g !== '');
const errors = [];
if (only?.length === 0) errors.push('--only-groups names no group');

const groupOf = (path) => path.split('.')[0];
const wanted = (path) => only === undefined || only.includes(groupOf(path));

const isProcedure = (x) =>
  (typeof x === 'object' || typeof x === 'function') &&
  x !== null &&
  typeof x['~orpc'] === 'object' &&
  x['~orpc'] !== null &&
  'meta' in x['~orpc'];

/** Path to meta of every procedure below `node`. */
function procedures(node, path = [], out = new Map()) {
  if (isProcedure(node)) out.set(path.join('.'), node['~orpc'].meta ?? {});
  else if (typeof node === 'object' && node !== null) {
    for (const key of Object.keys(node)) procedures(node[key], [...path, key], out);
  } else errors.push(`${CONTRACT}: ${path.join('.')} is neither a procedure nor a router`);
  return out;
}

async function load(rel) {
  try {
    return await tsImport(pathToFileURL(join(root, rel)).href, import.meta.url);
  } catch (e) {
    errors.push(`${rel} does not load: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** The findings of one row against the meta of its procedure. */
function judge(path, rule, meta) {
  const effect = meta.effect ?? 'change';
  const shown =
    meta.effect === undefined ? 'no effect, which counts as change' : `effect ${effect}`;
  const at = `in ${RULES}/${groupOf(path)}.ts`;
  const say = (text) => errors.push(`${path}: ${text}`);

  if (rule.class === 'read' && effect !== 'read') {
    say(`class read ${at}, but the procedure has ${shown}`);
  }
  if (rule.class === 'read' || rule.class === 'write') {
    const last = path.slice(path.lastIndexOf('.') + 1);
    const prefix = ASKING_NAMES.find((name) => last.startsWith(name));
    const reasons = [];
    if (prefix !== undefined) reasons.push(`its name starts with "${prefix}"`);
    if (meta.grant !== undefined && effect !== 'read') reasons.push(`it has a grant and ${shown}`);
    if (effect === 'spend') reasons.push('it spends money');
    if (reasons.length > 0) {
      say(`class ${rule.class} ${at}, but ${reasons.join(' and ')}: always or never`);
    }
  }
  if (rule.class === 'never' && (typeof rule.why !== 'string' || rule.why.trim() === '')) {
    say(`class never ${at} without why`);
  }
  if (rule.class !== 'never') {
    if (meta.scope !== 'tenant') {
      say(`class ${rule.class} ${at}, but the procedure is of scope ${meta.scope}: only never`);
    }
    if (meta.access === 'lazy') {
      say(`class ${rule.class} ${at}, but the procedure has access lazy: only never`);
    }
  }
  if (rule.class === 'write' && !WRITE_ROWS.includes(path)) {
    say(
      `class write ${at}, but it is not in WRITE_ROWS of tools/checks/assistant-actions.mjs: a new one is added there with an independent review, because it can be saved without a question`,
    );
  }
  if (rule.covers !== undefined && !COVERS_ROWS.includes(path)) {
    say(`covers ${at}: only ${COVERS_ROWS.join(' and ')} can be covered by a permit`);
  }
}

let checked = 0;
const missing = [CONTRACT, `${RULES}/index.ts`].filter((rel) => !existsSync(join(root, rel)));
for (const rel of missing) errors.push(`${rel} is missing`);
if (missing.length === 0) {
  const api = await load(CONTRACT);
  const own = await load(`${RULES}/index.ts`);
  if (api && (typeof api.contract !== 'object' || api.contract === null)) {
    errors.push(`${CONTRACT} exports no contract`);
  } else if (own && typeof own.allRules !== 'function') {
    errors.push(`${RULES}/index.ts exports no allRules`);
  } else if (api && own) {
    const all = procedures(api.contract);
    const rules = own.allRules();
    const groups = new Set([...all.keys(), ...rules.keys()].map(groupOf));
    for (const group of only ?? []) {
      if (!groups.has(group)) errors.push(`--only-groups: there is no contract group ${group}`);
    }
    for (const [path, meta] of all) {
      if (!wanted(path)) continue;
      checked++;
      const rule = rules.get(path);
      if (rule) judge(path, rule, meta);
      else {
        errors.push(
          `${path}: the procedure has no row: add it in ${RULES}/${groupOf(path)}.ts, imported by index.ts there (${HOWTO})`,
        );
      }
    }
    for (const path of rules.keys()) {
      if (wanted(path) && !all.has(path)) {
        errors.push(
          `${path}: the row in ${RULES}/${groupOf(path)}.ts has no procedure in the contract: remove or rename it`,
        );
      }
    }
  }
}

finish(
  'assistant-actions',
  errors.sort(),
  `${checked} procedures have a row${only === undefined ? '' : ` (groups ${only.join(', ')})`}`,
);
