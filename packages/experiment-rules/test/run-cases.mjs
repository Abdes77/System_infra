// Holds the frozen cases against `src` in plain Node: node test/run-cases.mjs [--self] <group …>
// `--self` checks the cases themselves and needs no function. Exits 1 when anything disagrees.
import * as functions from '../src/index.ts';
import { GROUPS, runCases, selfCheck } from './cases-run.ts';

const args = process.argv.slice(2);
const isSelf = args.includes('--self');
const groups = args.filter((arg) => arg !== '--self');
const unknown = groups.filter((group) => !Object.hasOwn(GROUPS, group));

if (groups.length === 0 || unknown.length > 0) {
  for (const group of unknown) console.error(`no group "${group}"`);
  console.error(
    `usage: run-cases.mjs [--self] <group …>, groups: ${Object.keys(GROUPS).join(' ')}`,
  );
  process.exit(1);
}

for (const group of groups) {
  const { total, agreed, disagreements, disputed } = isSelf
    ? selfCheck(group)
    : runCases(group, functions);
  console.log(`${group}: ${agreed} of ${total}`);
  for (const line of disputed) console.log(`  disputed: ${line}`);
  for (const line of disagreements) console.error(`  ${line}`);
  if (disagreements.length > 0) process.exitCode = 1;
}
