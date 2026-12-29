// Track T13D: the step gate runs typecheck, lint and check but not the full `pnpm verify`, which
// takes longer than the 1,000 s gate limit on the track containers (owner rule of 18 December
// 2026, the way chain B's T15J plans its gates). In its place the agent of the current phase must
// have run the full `pnpm verify` to its end and written its result in its report:
//   Verify: exit 0 in <seconds> s
// Usage: node autobuild/checks/t13d-verifyline.mjs <step id>
import { readFileSync } from 'node:fs';

const id = process.argv[2];
if (!id) {
  console.error('usage: t13d-verifyline.mjs <step id>');
  process.exit(2);
}
let phase = 'build';
try {
  const s = JSON.parse(readFileSync('autobuild/state.json', 'utf8'));
  if (s.current && s.current.id === id && s.current.phase === 'review') phase = 'review';
} catch {
  /* no state: build */
}
const file = `autobuild/reports/${id}${phase === 'review' ? '.review' : ''}.md`;
let text = '';
try {
  text = readFileSync(file, 'utf8');
} catch {
  console.error(`t13d verify line failed: ${file} is missing`);
  process.exit(1);
}
const m = text.match(/^Verify: exit 0 in (\d+(?:\.\d+)?) s\b/m);
if (!m) {
  console.error(`t13d verify line failed: ${file} has no line "Verify: exit 0 in <seconds> s" from a full pnpm verify run to its end`);
  process.exit(1);
}
console.log(`t13d verify line ok: ${file}, full pnpm verify exit 0 in ${m[1]} s`);
