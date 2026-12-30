# Plan notes, track TSI1

For the orchestrator. Design: `docs/design/part-44.md`. The decisions P1 to P26 are in `autobuild/steps/TSI1-decisions.md`. No builder or reviewer needs this file.

## Actions you must take

1. **Reviews on Fable** are S08's, S10's and S12a's (the check before a version acts), and S11's when it repaired product code (action 3); nothing else. Before each: the account's Fable usage of the week. Under 70 % (13 % on 23 December 2026): start it as printed. At 70 % or more: start it on `opus`, `high`, with a line in `autobuild/FABLE_OWED.md` (track, step, commits).
2. **Models that `ab.mjs` prints wrongly.** It raises tiers by its own ladder; section 13 of COORDINATION wins. Change only `model` and `effort` of the printed agent:
   - A **build** never runs on `fable`: the third attempt of an Opus step, the fourth of any step and every `retry` print it. Start them on `opus`, `high`.
   - The **second attempt** of a Sonnet step (S02, S09, S10a, S10b, S10c, S13, S14) is printed on `sonnet`. Start it on `opus`, `high` ("one that failed once"). Exception: the first attempt failed only on time or on the environment (a check that timed out, a server that did not start), not on the work: then as printed.
   - The **third review try** of any step is printed on `fable`. Start it on a fresh agent on `opus`, `high`. Exception: S08 and S10 (and S11 under action 3), whose review is Fable's anyway.
3. **S11.** When its build gate has passed, read the line `Repaired:` of `autobuild/reports/TSI1S11.md`. It names product code (anything under `packages/*/src` or a migration): start the printed review on `fable`, `high` (action 1 for the 70 %). `Repaired: none`: as printed, on Opus.
4. **Merge `main` once, before S13.** The gate of S10c's review would issue S13 at once, and a merge after that is taken for tampering. So: while S10c's reviewer works, or before you run its last gate, `node autobuild/ab.mjs pause "merge main before the acceptance"`. Run the gate. Then `git fetch origin main && git merge --no-edit origin/main` by the rules of CHAIN.md (`pnpm install`, `pnpm contract:record` when a contract changed, count
   `packages/db/test/tenant-tables.test.ts` again, a TWS5 that came first: keep both sides in `knowledge/extract.ts`), push, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`. A conflict that is more than text: one builder on Opus, high, before `resume`.
   For that merge, from the board (24 and 25 December 2026): `git fetch --unshallow origin main` first (`frozen --reviewed` needs it) and `pnpm install --frozen-lockfile` before `pnpm check`; `prune-test-tenants` fails with "platform.ads_alarms does not exist" until one test run has migrated `erp_test`; fast-check in main's version and every `fc.assert` awaited (118); in `autobuild/tracks/part-*.json` our side with main's priority values (384); a tenant-naming table is in
   the fingerprint of `whole.ts`, never an untrue exemption (433, 441); every `postgres(` call uses the shared JSON types (432); `switch` of S10 calls main's `lockTenant` (477); main's lines in `apps/client/src/views/shell.tsx` and `api.ts` stay; nobody but the keeper touches packages/records/src/store (450). Red outside the track: `inbox/ai/kpi.test.ts` line 166 "missing outcomes": that one file from 66ed8d51b (453); `rollup/store-answer.test.ts` and
   `owner/stored-totals.test.ts` of packages/records: those two files from 9bd16328a (516); each with a DECISIONS line, unless main has it by then.
5. **Closing without running everything twice.** S13's readings are those of the closing (CHAIN.md, step 6 c) when `main` has not moved since action 4 and only documents changed after S13. If `main` moved, step 6 b and c apply as written.
6. **A gate that says "made with other code than this"** (`verified`): the builder changed code after its full run. If its report shows that all its own checks were green, run `node autobuild/steps/tsi1-checks.mjs full <step>` yourself in the background, put the printed line into the report and run the gate again; else it is an ordinary failed attempt. The same when a full run was red twice only on tests outside the track: look into the two logs, write the tests into
   `autobuild/FINDINGS.md`, run `full` once yourself with nothing else on the machine. Never write a stamp by hand.
7. **A step that is not met.** S13 ends with `Not met: <ids>`: the track is not finished. Plan one repair of the measured part (S12 stands early so that this is rare); if it is still missed, say so plainly in the pull request (CHAIN.md, step 7).
8. **When you change `autobuild/steps/tsi1-checks.mjs`** (a replan), the hash in the first check of every step in `plan.json` has to change with it: `sha256sum autobuild/steps/tsi1-checks.mjs`.

## How the run goes

- S01 is done: `autobuild/steps/FACTS.md`. The page parts of TUI08 and TUI19 (442d25f13) are merged.
- **Order**: S02, S03, S04, S05, S06, S08, S07, S09, S10, S11, S12, S12a, S10a, S10b, S10c, S13, S14. S08 before S07: Review F of the engine comes while little rests on it, and S07 needs a real `results`. S11 and S12 before the pages: a hole or a number that misses its target is found while S03 and S06 can still be repaired.
- **Gates** (`autobuild/CHAIN_C.md`, difference 8): every step has `skip_verify`. The first check pins `tsi1-checks.mjs` by its hash, because `protect` holds for builders only; `fixtures` compares the recorded requests with the last commit of S02, also after reviews. `static` runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, the last beside the first two (93 s). `verified` asks for the stamp of one full `pnpm verify`
  on exactly this code: in S03 to S08, S10, S11, S10a, S10b, S13, and in S10c when product code changed. After a review the builder's stamp stands for the commit it built; what the reviewer changed is covered by the step's checks (S08's gate runs the tests of S03 to S05 as well) and by S13's full run.
- **Deviations from the house rules, on purpose**: no full run in S02 (tests only), S09 (the check, its list and its test run in its own gate; S10 follows with a full run), S12 (tools only) and S14 (documents). S13's gate does not run `pnpm verify` again, because `ab.mjs` would stop it at 1,000 s; it asks for S13's own direct run of the same code. K1 likewise (240 s).
- The gates of S10 and S11 run `static` beside `pnpm kpi:k2` (no shared database, both exit codes count); two test runs never run side by side, because each closes the stale test tenants of the other.
- Slow suites (K1, K2, whole packages, the accessibility suite) are run by the gates and marked **(gate)** in the briefs; builder and reviewer do not run them.
- `Deploy:` migrations 4400 to 4402 run; no variable, no start-up check; nothing behaves differently.
- At closing, `steps/` goes into the archive with FACTS.md, the three TSI1 texts and the checks.

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": the spec's outline puts the documents last; S14 changes only documents and runs `check` itself.
- "milestone M3 has 5 steps but no integrate step": S11 attacks the parts of M1 to M3 together through the real job, procedures and databases, S12 runs them together under kills, S13 runs everything.
