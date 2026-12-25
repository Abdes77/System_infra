// The full verify of track TPO1 in parts: `node autobuild/steps/tpo1-verify.mjs <TPO1Sxx> [--commit] [--again "<why>"]`.
// The gate GitHub runs: typecheck, lint, check, and the tests in the shards of its workflow, in which every test file
// stands exactly once (tools/test/shards.test.ts). In parts because the whole can take longer than a background command
// may last (7,200 s). The rules are in tpo1-parts.mjs. It ends with 0 only when every part of one run was green, and its
// last line is the one for the report. `--commit`: for the acceptance, one commit with a clean tree.
import { readFileSync } from 'node:fs';
import { argumentsOf, runParts, shardsOf } from './tpo1-parts.mjs';

const { step, again, byCommit } = argumentsOf(process.argv.slice(2), 'tpo1-verify.mjs');
const shards = shardsOf(/--only test --shard \$\{\{ matrix\.shard \}\}\/(\d+)$/m);
const part = (id, first, ...args) => ({ id, first, command: process.execPath, args: ['tools/verify.mjs', '--only', ...args] });

await runParts({
  suite: 'verify',
  step,
  again,
  byCommit,
  // A red one of the first three ends the run before the long tests. The tests run to their end, to name every failure.
  parts: [
    ...['typecheck', 'lint', 'check'].map((id) => part(id, true, id)),
    ...Array.from({ length: shards }, (_, i) => part(`test-${i + 1}`, false, 'test', '--shard', `${i + 1}/${shards}`)),
  ],
  failure: /^verify: FAILED at |^ FAIL |^ +× |^ ❯ .*\| \d+ failed/m,
  judge(id) {
    if (!id.startsWith('test-')) return { problems: [] };
    // verify empties .tmp/verify when it starts, so the file is this shard's own.
    let r = null;
    try {
      r = JSON.parse(readFileSync('.tmp/verify/vitest.json', 'utf8'));
    } catch {
      // Told below.
    }
    const passed = r?.numPassedTests ?? 0;
    return { passed, skipped: (r?.numPendingTests ?? 0) + (r?.numTodoTests ?? 0), problems: passed > 0 && r.numFailedTests === 0 ? [] : ['no passed test in its report, or a failed one'] };
  },
  line: (run, sum) =>
    `Verify: exit 0, in parts (3 and ${shards} shards, run ${run.run}, ${byCommit ? `commit ${run.commit}, clean tree` : `files ${run.files}`}, packages ${run.packages}), ${sum('seconds')} s, ${sum('passed')} tests passed, ${sum('skipped')} skipped`,
});
