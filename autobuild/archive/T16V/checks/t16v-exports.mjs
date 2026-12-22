// T16V: the runtime names of packages/stock/src/index.ts after a step, and no star export in src.
// `node autobuild/checks/t16v-exports.mjs <numbers|state|plan>`
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bad, code, finish, ok, pkg, stock } from './t16v-lib.mjs';

const numbers = ['QTY_LIMIT', 'QTY_SCALE', 'RATE_SCALE', 'StockMathError', 'formatQty', 'formatRate', 'parseQty', 'parseRate', 'qtyToNumber', 'rateFromUnit', 'rateOf', 'roundDiv', 'valueAtRate', 'valueOf'];
const stages = {
  numbers,
  state: [...numbers, 'stockKey'],
  plan: [...numbers, 'stockKey', 'planMove', 'planReversal'],
};
const stage = process.argv[2];
const want = stages[stage];
if (!want) {
  console.error(`usage: t16v-exports.mjs <${Object.keys(stages).join('|')}>`);
  process.exit(2);
}
const m = await stock();
const got = Object.keys(m).sort();
ok(JSON.stringify(got) === JSON.stringify([...want].sort()), `src/index.ts exports ${got.join(', ')}; want ${[...want].sort().join(', ')}`);
// Types leave no runtime name, so they are read from the text: each must be named in an
// `export type { ... }` of src/index.ts.
const typeStages = { numbers: [], state: ['StockState'], plan: ['StockState', 'MoveKind', 'PlanLine', 'PlanInput', 'PlanEntry', 'PlanIssue', 'PlanResult'] };
const indexText = code((await import('node:fs')).readFileSync(join(pkg, 'src', 'index.ts'), 'utf8'));
const typeNames = new Set([...indexText.matchAll(/export\s+type\s*\{([^}]*)\}/g)].flatMap((x) => x[1].split(',').map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean)));
for (const t of typeStages[stage]) ok(typeNames.has(t), `src/index.ts names no type ${t} in an \`export type { ... }\``);
const files = readdirSync(join(pkg, 'src'), { recursive: true }).filter((f) => String(f).endsWith('.ts'));
for (const f of files) {
  const text = (await import('node:fs')).readFileSync(join(pkg, 'src', String(f)), 'utf8');
  ok(!text.includes('export *'), `src/${f} contains the text "export *"`);
  ok(!/\bnode:|\bIntl\b|Date\.now|Math\.random|\beval\s*\(|new Function/.test(code(text)), `src/${f} uses node:, Intl, the clock, Math.random, eval or new Function`);
}
finish(`exports ok (${got.length} values)`);
