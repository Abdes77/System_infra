// T16V (Q16.1): the package files and the import rules. `node autobuild/checks/t16v-package.mjs`
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { bad, finish, ok, pkg, read, root, stock } from './t16v-lib.mjs';

const require = createRequire(import.meta.url);
const p = JSON.parse(read('packages/stock/package.json'));
ok(p.name === '@erp/stock', 'package.json: name must be @erp/stock');
ok(p.private === true && p.type === 'module', 'package.json: private, type module');
ok(p.sideEffects === false, 'package.json: "sideEffects": false');
ok(JSON.stringify(p.exports) === JSON.stringify({ '.': './src/index.ts' }), 'package.json: exports must be exactly { ".": "./src/index.ts" }');
ok(!p.dependencies || Object.keys(p.dependencies).length === 0, 'package.json: no dependencies');
ok(!p.peerDependencies || Object.keys(p.peerDependencies).length === 0, 'package.json: no peerDependencies');
for (const [n, v] of Object.entries(p.devDependencies ?? {})) {
  ok(!n.startsWith('@erp/'), `package.json: devDependency ${n} is a workspace package`);
  ok(v === 'catalog:', `package.json: devDependency ${n} must be "catalog:"`);
}
ok(p.scripts?.typecheck === 'tsc --noEmit', 'package.json: script typecheck "tsc --noEmit"');
const ts = JSON.parse(read('packages/stock/tsconfig.json'));
ok(ts.extends === '../../tsconfig.base.json' && JSON.stringify(ts.include) === '["src"]', 'tsconfig.json: extends ../../tsconfig.base.json, include ["src"]');
ok(!existsSync(join(pkg, 'test', 'contract')), 'packages/stock/test/contract must not exist');
ok(read('tools/checks/layout.mjs').includes("'stock'"), "tools/checks/layout.mjs lists 'stock'");

const c = require(join(root, '.dependency-cruiser.cjs'));
const names = new Set(c.forbidden.map((r) => r.name));
ok(c.folders.includes('packages/stock'), '.dependency-cruiser.cjs: packages/stock not in folders');
const importers = ['apps/client', 'apps/admin'];
for (const f of c.folders) {
  const s = f.split('/')[1];
  if (s === 'stock') continue;
  ok(names.has(`not-allowed:stock->${s}`), `stock may import ${f}`);
  const refused = !importers.includes(f);
  ok(names.has(`not-allowed:${s}->stock`) === refused, `${f} -> stock is ${refused ? 'allowed' : 'refused'}`);
  ok(!names.has(`subpath:${s}->stock`), `${f} -> stock is limited to subpaths`);
}

const m = await stock();
ok(typeof m === 'object', 'src/index.ts does not load with plain node');
finish(bad.length ? '' : 'package and import rules ok');
