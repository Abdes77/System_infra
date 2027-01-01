// Import rules of ARCHITECTURE section 2 with dependency-cruiser (rules in
// .dependency-cruiser.cjs). Scans apps/**, packages/** and tools/**.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { cruise } from 'dependency-cruiser';
import { finish, rootFromArgs, workspaceFolders } from './lib.mjs';

const root = rootFromArgs();
const require = createRequire(import.meta.url);
const config = require('../../.dependency-cruiser.cjs');
const errors = [];

// A folder that is not in the rule list would escape every rule.
const listed = new Set(config.folders);
for (const f of workspaceFolders(root)) {
  if (!listed.has(f)) errors.push(`${f} is not in the folder list of .dependency-cruiser.cjs`);
}

process.chdir(root);
const dirs = ['apps', 'packages', 'tools'].filter((d) => existsSync(join(root, d)));
const result = await cruise(
  dirs,
  {
    ruleSet: { forbidden: config.forbidden, options: config.options },
    validate: true,
    outputType: 'json',
    parser: 'swc',
  },
  { extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'] },
);
const summary = JSON.parse(result.output).summary;
for (const v of summary.violations) {
  // The rule of a folder covers all folders it may not import: name the one it reached.
  const target = v.rule.name.startsWith('not-allowed:') ? config.folderOf(v.to) : undefined;
  const rule = target ? `${v.rule.name}->${target.split('/')[1]}` : v.rule.name;
  errors.push(`${v.from} -> ${v.to}: ${rule}`);
}
finish(
  'imports',
  errors,
  `${summary.totalCruised} files, ${summary.totalDependenciesCruised} imports`,
);
