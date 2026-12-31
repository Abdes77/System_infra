# TVSP2S05 · The slowest test files by cause, first batch (at most 8 files)

## Outcome

The test phase bounds `pnpm verify` (TVSP2S01's `Phase test:` lines). This step makes the slowest
test files faster by the cause of their cost, keeping every test, case, assertion and name, so the
same tests take less time (QVSP2.3 of `autobuild/SPEC.md`; KPI KVSP1, target at most 850 s for
the whole of verify). Start from TVSP2S01's `Slowest files:`, `Grown since TVSP:` and `Causes:`
(files marked for TVSP2S05). Take first the files with a test of 3.5 s or more that TVSP2S01's
`Limits:` block lists (near a 5 s limit under load), then the slowest by seconds; skip the three
tests of TVSP2S03 and any file whose cost is in a guarded source (name it under
`For the chain session:` with the numbers). The gate also runs `pnpm test:split` within its 960 s
and `pnpm test:legacy` within 250 s: if `Limits:` shows either near or over its limit, its slowest
files belong to this batch.

**The loop, bounded.** Take the next slowest file. Measure it alone
(`pnpm exec vitest run <file> --reporter=json --outputFile.json=.tmp/tvsp2/s05-file-<name>-before.json`,
after the repair `…-after.json`)
and, where its cost shows only beside the suite, under load (`tools/test/under-load.mjs` works for
one test). Find the cause (timings around its parts, `node --cpu-prof`, `pg_stat_activity`), repair
it, and prove the repair on the file alone: its time before and after, and its tests against its
entry in `tools/test/count-baseline.json` (`node tools/test/count.mjs --compare` on the file's
report lists a missing or renamed test; a single-file report fails only for the other files, so
read its output for that file). At most **8 repaired files**. Run the three vitest shards of this
step's checks and their count compare after the batch (in the background, blocking waits of at
most 4.5 minutes).

**Allowed repairs** (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"; TVSPS05's
repairs in `docs/DECISIONS.md` are worked examples, e.g. `heldConn` of `packages/db/test/held-conn.ts`):
- setup repeated per case that no case changes → once per file, cases kept independent where they
  change it;
- sleeping or polling on a real timer → waiting on the event or condition itself, an injected clock
  or fake timers (builder rule 14 of `autobuild/RULES.md`: vitest's own `vi.waitFor`, `expect.poll`
  and `vi.useFakeTimers` are installed; use them before writing a helper). A `vi.waitFor` or
  `expect.poll` deadline (`timeout`, or the number argument; 1,000 ms when none is given) may be at
  most the deadline of the loop or sleep it replaces, and its `Repaired:` line says so with the
  words `deadline <N> ms <= <M> ms` (`autobuild/checks/loosening.mjs` counts these deadlines and
  accepts a growth only up to what those words list);
- redundant database round trips: a fresh connection per statement → one held connection per file
  or describe; many statements → one; a walk over every tenant of the shared database → the
  file's own tenants;
- a server, `tsx` process or scratch database started again by several cases that could share it →
  once per file (or the scratch template of `createFromScratchTemplate` in `packages/db/src/testing.ts`),
  so it is started fewer times in all.

**Moving a case's work into a hook (`beforeAll`, `beforeEach`) to get the case under its limit is
not a repair**: when the same work still runs once per case, or one case's work simply moves out of
the case, the limit no longer covers it and nothing is saved.

Product source not on the sensitive list may change only when behaviour-identical (for example an
injectable interval with the same default), listed in `Changed product files:`; the sensitive
sources (the `protect` list) never. Test helpers inside src (`packages/*/src/testing.ts`) are test
code. Prefer repairing a file to splitting it: the gate's compare has no `--moves`.

**Never** (the gate's loosening, count and guard checks catch most, the review the rest): fewer
rounds, cases, rows, users, `numRuns` or loop bounds; a removed or weaker assertion; a skip,
`only`, `todo`, `skipIf`, `fails`, retry or timeout (argument, `vi.setConfig`, hook limit); a file
renamed to `*.slow.test.ts` or moved out of the vitest projects or into `tools/contract-pending.json`;
shared setup that lets one case see another's changes.

## On the merged tree (22 December 2026; for the reviewer, it wins over the older text)

The step was built on 18 December; its review gate was cut off, and `origin/main` (6befe96f) is
merged since. The suite is now about 1,520 files and 57,600 tests. Check:
- **The repairs of TVSP2S03 to TVSP2S05 still hold on today's main**: the seven files above;
  `implies.test.ts`, `ready-route.test.ts` and `request-path.test.ts`. The cause named in
  `docs/DECISIONS.md` (`- TVSP2S03:`, `- TVSP2S05:`) is still the cause, the repaired place still
  runs, and no case main added since falls outside it (for example a new sleep past an expiry
  beside `scratch.age`, or a new worker started without `scheduleEveryMs`).
- **A test main repaired itself keeps main's version.** `tools/tenant-restore/test/cli.test.ts` is
  main's (`captureCli`); the scratch copy of TVSP2S03 is gone. If you find another file where both
  repaired one cause, main's stays and you take the track's out.
- **`implies`**: main runs the file alone after the rest (`ALONE_FILES`), TVSP2S03 removed the cost
  (each rule's Zod check remembered: 2.5 s to 0.8 s). Of the two the remembered check stays,
  because it repairs the cause; the `ALONE_FILES` line goes, in TVSP2S06, which owns
  `vitest.config.ts`. Change neither here.
- **`apps/client/server/index.ts` goes back to main's version**, unless it already is
  (`git diff $(node autobuild/checks/base.mjs) -- apps/client/server/index.ts` is empty): `git checkout
  <that commit> -- apps/client/server/index.ts`. TVSP2S03 made it load `@erp/server` with `await import`
  so that "the server entry refuses to start" ends sooner. Main has repaired that test itself (it
  waits as long as its child, 70 s), and since main's server now loads `packages/db/src/migrate.ts`
  (through `dated-parts.ts`), which awaits at its top level, the dynamic import makes the built hosted client function
  hang at its start: the check `deploy-build` (part of `pnpm check`) fails with "unsettled top-level
  await" and passes with main's file. Name the file in your report's `Changed product files:` and
  `Changed sensitive files:` lines, and add to the TVSP2S04 row of `autobuild/FABLE_OWED.md`: "withdrawn
  22 December 2026: the file is main's version again".
- `autobuild/checks/reworded.txt` holds two assertions this track wrote differently from main's
  version. Confirm in your report that each checks the same thing.

The gate now runs guards, loosening, scripts, the report check, typecheck, lint and check
(`node tools/verify.mjs --only …`), these eleven files in the ordinary and in the split mode
(`node autobuild/checks/step-files.mjs TVSP2S05 [--split] <files>`: every test passes, and none of
main's titles or assertions and none of the baseline's names is gone), K1/K2, clean-db. The
shards, `test:legacy` and `test:split` are not this gate's any more: they are red or over their
limit on main itself, and TVSP2S05e, TVSP2S06, TVSP2S07 and TVSP2S08 run them. "Plan commit" in this brief now means the merged
main (`node autobuild/checks/base.mjs`). A single-file `count.mjs --compare` reads the baseline of
18 December: a name main has renamed since is not a loss.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `autobuild/reports/TVSP2S01.md` (`Slowest files:`, `Slowest tests:`, `Grown since TVSP:`,
  `Causes:`, `Limits:`), `autobuild/reports/TVSP2S03.md` (what it changed)
- `docs/HOWTO.md` (the section above); the `- TVSPS05:` lines of `docs/DECISIONS.md`
- then only the files you repair and their helpers

## Owns

- the test files you repair and their test helpers (`packages/*/test/**`, `apps/*/test/**`,
  `tools/**/test/**`, `tools/db/*.test.ts`), `packages/*/src/testing.ts`
- non-sensitive product source only as allowed above
- `docs/DECISIONS.md`: `- TVSP2S05: …` lines at the end (one per repaired file: cause, repair,
  seconds before and after)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: the sensitive product sources,
`vitest.config.ts` and `tools/test/vitest-projects.test.ts`, the verify runner, `tools/db/*.mjs`,
the harness, the count tool and its baseline, `package.json`, `.env.test*`, frozen contract files
(`packages/*/test/contract/**`), `tools/accept/`, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes: the baseline (TVSP2S01), `under-load.mjs` (TVSP2S02). Provides faster files;
  TVSP2S06 re-measures the whole run on them.

## Done when

- Verify is not this step's gate: the gate runs guards, loosening, the report check, typecheck,
  lint, check, the three vitest shards and `count.mjs --compare` on them, K1/K2 when a sensitive
  file changed (`node autobuild/checks/sensitive-k.mjs`, which also refuses a drop of K1/K2
  coverage), `pnpm test:legacy` (250 s), `pnpm test:split` (960 s) and last
  `node autobuild/checks/clean-db.mjs`. Run the long ones yourself in the background.
- `node autobuild/checks/report-lines.mjs TVSP2S05 --repaired 8 'Slowest after:' 'For the chain session:'`
  passes. The report has one `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s` line per file
  (alone; at most 8), or `Repaired: none: <why>` with the five slowest files and their cause;
  `Slowest after:` the ten slowest files of the shard reports (`count.mjs --slowest 10 .tmp/tvsp2/s05-[123].json`);
  `Changed product files:`; `Changed sensitive files:` (each file, or `none`); `For the chain session:`.
- `docs/DECISIONS.md` ends with your `- TVSP2S05:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): compare every changed test file and helper with its version at the
merged main (`node autobuild/checks/base.mjs`): each assertion, case, round, row and table entry is
still there and checks the same thing; no case's work moved into a hook to get under its limit;
each `vi.waitFor`/`expect.poll` deadline is at most what it replaced and listed; shared setup does
not let one case see another's changes; every product change is behaviour-identical, outside the
protected paths and listed. Look hardest at changes to the tenant isolation and permission suites
and their helpers (`packages/server/test/isolation/`, `packages/server/test/permissions/`,
`packages/permissions/test/`, `packages/records/test/`, `packages/db/test/`): every case still
reaches the same rows and tenants. Run each changed test file alone with `--reporter=json
--outputFile.json=.tmp/tvsp2/s05-review-<name>.json` and `node tools/test/count.mjs --compare
tools/test/count-baseline.json` on that report (read the lines for that file). Do not run pnpm
verify, the shards, test:split, the selftest or the harness; the gate runs them after you. Run
`node autobuild/checks/clean-db.mjs` last.

## Out of scope

- The three tests of TVSP2S03; workers, order, isolation sets and the global setup (TVSP2S06: if a
  file's cost is there, name it for TVSP2S06 in your report); documents (TVSP2S08, TVSP2S09).
