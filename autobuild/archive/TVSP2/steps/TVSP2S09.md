# TVSP2S09 · Documents: BUILD_REPORT section with the closing instruction, ARCHITECTURE and HOWTO only where the layout changed

## Outcome

What this track found and changed is written where the chain session and the next tracks look
(QVSP2.8 of `autobuild/SPEC.md`), as added sections and lines only (rule 4 of `autobuild/CHAIN.md`,
"Rules that keep parallel tracks from colliding": nothing other tracks wrote is rewritten; the gate
fails on any removed line). This step changes no code: it writes from the step reports
`autobuild/reports/TVSP2S01.md` to `TVSP2S08.md` (and any rescue step's report) and from the TVSP2
rows of `docs/KPI_LOG.md`. `pnpm kpi:k1`'s time was chain A's session's work (pull request 181, in main): QVSP2.11's row says so and gives
TVSP2S08's reading against 240 s, met or missed. It runs one suite: `node tools/checks/report.mjs` (the gate's check)
may fail with "no row for suite views-resolve", so run `pnpm accept:run --only views-resolve
--strict` and give that reading its row inside your own section (below).

**Write:**
- `docs/BUILD_REPORT.md`: a new last section `## Final build, track TVSP2`, modelled on the
  section `## Final build, track TVSP` there: a table `| Requirement | Result | Evidence |` with one
  row per requirement `QVSP2.1` to `QVSP2.11` of `autobuild/plan.json` (rows start `| QVSP2.<n> |`).
  QVSP2.5's row gives the three readings of TVSP2S08 against 850 s and reads **partly**: "on
  GitHub's runner under 1,000 s and not slower than main's last verify job" is read on the pull
  request's jobs `static` and `tests` (three shards) at the closing. Then the KPI readings (KVSP1 to KVSP3, target, reading,
  verdict); a table of the acceptance suite read for this section,
  `| Suite | Result | Seconds |` with the row `| views-resolve | <pass or fail> | <s> |` from
  `docs/acceptance/suites.json`; `Not verified:` (at least GitHub's run of the pull request);
  `For the chain session:` (every `For the chain session:` line of the step reports, merged, one
  bullet each, and the closing instruction: "At the closing, read GitHub's verify job of the pull
  request (the job `static` per phase, and every shard of the job `tests`, the longest and the sum), add its KVSP1 row to the `## Track TVSP2` section of
  docs/KPI_LOG.md and a `- TVSP2 close:` line to docs/DECISIONS.md, and turn the QVSP2.5 row's
  GitHub half from partly into a verdict, or write \"not measured: GitHub started no jobs
  (billing)\"."); and one line `Owed reviews:` naming every file listed in the
  `Changed sensitive files:` lines of the reports TVSP2S03 to TVSP2S07 (rescue steps included) with
  its step, or exactly `Owed reviews: none` (TVSP2S04 already wrote the client entry's
  `autobuild/FABLE_OWED.md` line, TVSP2S06c's report proposes the one of `rpc.ts`; the track session
  copies the rest at the closing).
- Only if the test layout or the verify tooling differs from the merged main (any of
  `vitest.config.ts`, `tools/verify.mjs`, `tools/verify-run.mjs`, `tools/db/global-setup.mjs`,
  `tools/db/lib.mjs`, `tools/db/prune-test-tenants.mjs`, `tools/test/under-load.mjs`, `package.json`, `turbo.json`, `packages/*/src/testing.ts`; list them with
  `git diff --name-only $(node autobuild/checks/base.mjs) -- <those paths>`):
  - `docs/ARCHITECTURE.md`: a new last section
    `## pnpm verify under its limit, second pass (track TVSP2)`: what changed and why, naming each
    changed file of that list, the clean-up of old rows (a grown test
    database is rebuilt by main's `tools/db/rebuild-grown.mjs`, which replaced this track's compaction), the test projects (`node`, `node-fresh`, `node-isolated`, `node-alone`, `browser`,
    `browser-isolated`: what each shares), and the split-mode repairs; say that the section `## pnpm verify under its limit (track TVSP)`
    still describes the rest (do not edit it);
  - `docs/HOWTO.md`: a new section `## Keep pnpm verify under its limit: second pass (track TVSP2)`:
    the 1,000 s limit (never raised) and the 850 s room this track aimed for; measuring on a clean
    database (`node autobuild/checks/clean-db.mjs` was the track's helper; the product command is
    `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`); `count.mjs --compare` after a change;
    `under-load.mjs` (with `--limit-ms` for a test with its own limit); what changed in the layout. And the note
    TVSP2S06's report and review ask for (its item 6; it says TVSP2S08, but it is yours): a new test file
    shares its worker's modules by default; the undo block at the top of a shared file (`afterAll` with what
    it puts back); the block for `node-fresh` (`vi.hoisted(() => vi.resetModules())` first, `vi.resetModules()` and
    `closeConnections` of `@erp/db/testing` in a last hook), copied from a file that has it; what fresh modules
    do not undo (state on `globalThis`); that the detector does not read product code, so a file that
    calls a route or function which sets module state puts it back itself. Say that this replaces the
    line "A node test file shares its worker's modules…" of the older section, which stays unedited.
- If nothing of that list changed: neither section; instead a `- TVSP2S09:` line in
  `docs/DECISIONS.md` that says "test layout unchanged" and why no section was added.
- `docs/DECISIONS.md`: `- TVSP2S09: …` lines at the end (what was written; anything left open).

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

- `autobuild/SPEC.md`; `autobuild/plan.json` (`requirements`, `kpis`); the reports
  `autobuild/reports/TVSP2S0*.md` (not the `.review.md` ones unless a report points to one)
- `docs/KPI_LOG.md` (section `## Track TVSP2`); `docs/BUILD_REPORT.md` (section
  `## Final build, track TVSP`, as the model); `docs/ARCHITECTURE.md` and `docs/HOWTO.md` (the TVSP
  sections, only when the layout changed)
- `autobuild/checks/s09-docs.mjs` (what the gate checks)

## Owns

- `docs/BUILD_REPORT.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (added sections only),
  `docs/DECISIONS.md` (lines at the end), `docs/acceptance/suites.json` (the views-resolve reading
  `accept:run` writes), `autobuild/reports/TVSP2S09.md`

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: all code, `docs/KPI_LOG.md`
(TVSP2S08's readings; the closing adds the GitHub row), `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`,
frozen contracts, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes the reports and readings of TVSP2S01 to TVSP2S08.

## Done when

- Verify is not this step's gate (no code changes); the gate runs `node autobuild/checks/guards.mjs`.
- `node autobuild/checks/s09-docs.mjs` passes (sections, names of changed layout files, QVSP2 rows,
  "partly", the views-resolve row, `Not verified:`, `For the chain session:` with the closing
  instruction, `Owed reviews:`, the `- TVSP2S08:` and `- TVSP2S09:` lines).
- No line was removed from `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md`,
  `docs/BUILD_REPORT.md` or `docs/DECISIONS.md` against the merged main (the gate's `git diff --numstat` check).
- `node tools/checks/report.mjs` and `pnpm check` pass.

## Out of scope

- Any code, test or other reading (TVSP2S08 took them); `autobuild/FINDINGS.md` and
  `autobuild/FABLE_OWED.md` (the chain and the track session write them at the closing).
