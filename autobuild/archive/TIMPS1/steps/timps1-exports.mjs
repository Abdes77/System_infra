// Written by the orchestrator for TIMPS1S12a: packages/server/package.json is no longer protected as a
// whole, so this holds that the step adds exactly two lines of `exports` to it and changes nothing else.
import { spawnSync } from 'node:child_process';

const FILE = 'packages/server/package.json';
const r = spawnSync('git', ['diff', '-U0', '556afb7fa', '--', FILE], { encoding: 'utf8' });
const changed = r.stdout.split('\n').filter((l) => /^[+-](?![+-]{2} )/.test(l)).map((l) => l[0] + l.slice(1).trim()).sort();
const want = [
  '+"./intake/settings": "./src/intake/settings.ts",',
  '+"./settings-module/preset": "./src/settings-module/preset.ts",',
];
if (r.status !== 0 || JSON.stringify(changed) !== JSON.stringify(want)) {
  console.error(`${FILE}: only the two agreed lines of exports may change, found:\n${changed.join('\n')}`);
  process.exit(1);
}
console.log('timps1-exports: ok');
