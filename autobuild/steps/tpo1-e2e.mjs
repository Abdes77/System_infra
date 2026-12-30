// The whole browser suite of track TPO1 in the parts GitHub uses, and its count:
// `node autobuild/steps/tpo1-e2e.mjs <TPO1Sxx> [--commit] [--again "<why>"]`. The gate of TPO1S20.
// Each part is `node tools/e2e/shard.mjs <n>/<count>`, on a database and servers of its own; every spec file stands in
// exactly one (tools/test/e2e-shards.test.ts). The rules are in tpo1-parts.mjs. Green: every part ended with 0 within the
// limit of GitHub's job, nothing failed, flaky, skipped or not run, and all parts together passed at least the tests the
// suite had before this track plus those of the track's own files, each of which ran.
import { argumentsOf, runParts, shardsOf } from './tpo1-parts.mjs';

// For `main` 44bf6a0d12 (25 December 2026): the 221 of a6d7bb39b, two that came with chain F's bundles 2 and 3
// (a11y/client, a11y/shell), and eleven with its repairs 23 (a11y/calendar 1, a11y/data-in 1, a11y/scan 6,
// data-from-outside 3), confirmed by Playwright. For `main` 4117a9995 (29 December 2026): 235 by the same list (a11y/shared-screens came), which
// held no file of this track and does not show e2e/second-factor. For `main` 287ac68c80 (30 December 2026): 250 by the same
// list in the merged tree, again without a file of this track. For `main` 5656e4d24a (30 December 2026): 262, the 250 and
// twelve new, by the same list, again without a file of this track. After every merge of `main`, read it
// again before this gate runs: `E2E_RESET_DONE=1 npx playwright test --list`, its total less this track's own files
// (OWN, and what the track added to a11y/admin.spec.ts). Too low a number hides tests that vanished.
const BEFORE = 262;
const OWN = ['posts-channels.spec.ts', 'admin/posts.spec.ts', 'a11y/posts.spec.ts'];
/** `timeout-minutes: 30` of the job `browser` in .github/workflows/ci.yml, which has to prepare itself in it too. */
const PART_LIMIT_S = 1_800;
/** `test:e2e` in tools/accept/suites.json, for the suite in one piece. */
const WHOLE_LIMIT_S = 2_400;

const { step, again, byCommit } = argumentsOf(process.argv.slice(2), 'tpo1-e2e.mjs');
const shards = shardsOf(/shard\.mjs \$\{\{ matrix\.shard \}\}\/(\d+)$/m);
const all = (done, i) => done.reduce((n, t) => n + t.own[i], 0);

await runParts({
  suite: 'e2e',
  step,
  again,
  byCommit,
  parts: Array.from({ length: shards }, (_, i) => ({
    id: `browser-${i + 1}`,
    first: false,
    command: process.execPath,
    args: ['tools/e2e/shard.mjs', `${i + 1}/${shards}`],
  })),
  failure: /^\s*(✘|x)\s+\d+ |^\s*\d+ (failed|flaky)\b/m,
  judge(_id, text, seconds) {
    const count = (word) => Number(text.match(new RegExp(`^\\s*(\\d+) ${word}\\b`, 'm'))?.[1] ?? 0);
    const problems = ['failed', 'flaky', 'skipped', 'did not run', 'interrupted'].filter((w) => count(w) > 0).map((w) => `${count(w)} ${w}`);
    const passed = count('passed');
    if (passed === 0) problems.push('no passed test');
    if (seconds > PART_LIMIT_S) problems.push(`over the limit of a part, ${PART_LIMIT_S} s`);
    const lines = text.split('\n').filter((l) => /^\s*(✓|ok)\s/.test(l));
    const own = OWN.map((file) => lines.filter((l) => l.includes(`e2e/${file}`) || l.includes(` ${file}`)).length);
    return { passed, own, problems };
  },
  whole(done) {
    const problems = OWN.filter((_, i) => all(done, i) === 0).map((file) => `no passed test of e2e/${file}`);
    const least = BEFORE + OWN.reduce((n, _, i) => n + all(done, i), 0);
    const passed = done.reduce((n, t) => n + t.passed, 0);
    if (passed < least) problems.push(`${passed} passed, at least ${least} expected`);
    return problems;
  },
  line: (run, sum) =>
    `Browser suite: exit 0, in parts (${shards} shards, run ${run.run}, ${byCommit ? `commit ${run.commit}, clean tree` : `files ${run.files}`}, packages ${run.packages}), ${sum('passed')} tests passed; seconds ${run.tries.filter((t) => t.state === 'green').map((t) => t.seconds).join(' + ')} of ${PART_LIMIT_S} each, ${sum('seconds')} together (one piece: ${WHOLE_LIMIT_S})`,
});
