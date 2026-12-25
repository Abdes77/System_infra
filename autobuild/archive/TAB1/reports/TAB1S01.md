STATUS: DONE

The package `packages/experiments` (`@erp/experiments`) is built: `checkTest`, `drawArm`, `nextState` and the types, with the names of the brief.

Done when:

- `pnpm test packages/experiments`: 7 files, 226 tests passed. `check`, `draw` and `state` each run under happy-dom and in node (one `-run.ts` body each). It covers the eight points (through `drawArm` with a border at the point and one beside it, and through `drawPoint`), borders of the shares in the order a to d, every rule of `checkTest` with a case that holds and one that breaks only it, 1,000 generated broken inputs without a throw, and all 35 pairs of `nextState`.
- A program of my own in Python, sharing no code with the package, gave the same eight points: `[9801, 118, 9950, 3383, 4819, 3789, 773, 8326]`.
- `ERP_SLOW_TESTS=1 pnpm test packages/experiments/test/split.slow`: 1 test passed in 175 s (2,000 tests of 20,000 units each; at most 10 failing splits and at most 10 failing stage pairs asserted). The ordinary sample (40 tests of 2,000 units) is in `draw-run.ts`; the whole package run takes about 1 s.
- `test/imports.test.ts`: `src` has only relative imports inside `src`, and no `Buffer`, `process`, `require`, dynamic import or reference directive.
- `pnpm check:imports`: `imports ok: 3778 files, 18208 imports`. `node tools/checks/layout.mjs`: `layout ok: 4 apps, 38 packages`. The diff of `.dependency-cruiser.cjs`, `tools/checks/layout.mjs` and `pnpm-lock.yaml` is added lines only.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. Full `pnpm verify` below.

Verify: exit 0 in 1355 s

Flaky: tools/db/prune-test-tenants.test.ts, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)": failed once in the full run before the last one (`expected 2 to be +0` for `second.failed`; 62,476 other tests passed), passed alone (40 of 40), passed in the last full run. It is not a test of this step. One earlier full run was cut off by a restart of the machine and has no result.

Rule 14: searched the repository for FNV-1a and MurmurHash (`packages/knowledge/src/text.ts` and `packages/config/test/gen.ts` hold FNV-1a over UTF-16 units, not UTF-8 and without the finaliser; the package may have no dependency) and the installed packages (none fits). The draw is about ten lines of the public-domain algorithms, written here. No npm registry search, no copied file. Tests reuse `packages/ads-signals/test/source-tokens.ts` and `test/random.ts` by relative import instead of copying them.

Settled details:

- Text lengths count code points. `key` may be empty. A goal key is non-empty with no upper length.
- `-0` is refused in shares and in every number of a goal and of the days, not inside `content`.
- The four money fields of a goal that is no `amount` must be present: null or a finite number (currency: any text). For `amount`, no rule on the sign or wholeness of the caps beyond the brief.
- "No challenger above `a`" applies for `state` `running` (the default, also for an unreadable or unknown state) and `watchedBy` not `kind`; not for `draft`, `waits` or `ended`, as the brief words it.
- `content` must be plain JSON: no `undefined`, class instances, holes, `toJSON`, non-finite numbers or cycles. The bytes are those `JSON.stringify` would write.
- Unknown fields of the input are ignored. Codes: required, type, unreadable, length, count, duplicate, unknown, number, whole, range, sum, min, above_a, winner, delivery, versions, currency, below_cap, json, cycle, size.
- `drawArm` also throws a `RangeError` for a test with no stage, and when the shares of a stage do not reach the unit's point.

For later steps: names and signatures are those of the brief. `drawPoint(testId, stage, unit)` exists in `src/draw.ts` and is not exported by the package. `checkTest` of a draft must be given `state: 'running'` (or no `state`) to get the strict share rule.

Deviations: besides the files the brief names, `test/split-check.ts` holds the body shared by the slow check and its sample. Decision line added under `## Final build, track TAB1` in `docs/DECISIONS.md`.

Skipped: none.
