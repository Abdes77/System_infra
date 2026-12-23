# TADT2S23 · Licences and acceptance

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1514, Q41.1518. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1514 Q41.1518`.

## Outcome

The track is accepted on its final code: every number is measured again, the capacity of TikTok is the measured one, and the chain session gets a
message it can act on.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 4 5.15 7` (the contract file: short names, gate, rules, what the plan settled)
- "A3. KPIs" and the end of `autobuild/SPEC.md` ("Deploy:"); `packages/server/src/advertising/capacity/defaults.ts`; `autobuild/CHAIN_C.md`
  differences 8 and 9; the readings at the start: `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`

## Owns

- `packages/server/src/advertising/capacity/defaults.ts` (TikTok's row), its test's expectation in `packages/server/test/advertising/capacity/`
- `docs/{BUILD_REPORT,KPI_LOG,RUNBOOK,HUMAN_TODO}.md`, `docs/DECISIONS.md`, `docs/acceptance/suites.json`, `tools/accept/suites.json`

## Do not change

- Everything else. A failure is reported with its output, and mended by a step of its own, not here
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- First TikTok's row in `capacity/defaults.ts`: the number KAD30 measured on this code in place of the estimate 3,370; never above it, also when the
  measurement gives more than 5,000 (then 5,000). Then every proof, on that code.
- In this order, one at a time: `pnpm check:licences`; the proofs `KAD22`, `KAD22-planted`, `KAD26`, `KAD26-planted`, `KAD27`, `KAD28`,
  `KAD28-planted`, `KAD29`, `KAD30`, `KAD31`, `KAD43`, `KAD2`, `KAD3`, `KAD17` (`C proof <name> TADT2S23`: only runs of this step count); K1, K2, K4,
  K6 against the start; `C cases --all`, `kinds`, `contract`, `clean`; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed
  --strict`; last the full `pnpm verify` by `save` (it stands for `--only verify`, which stops at 1,000 s).
- The report holds the message for the chain session: `Deploy:` "migration `tenant/4198` runs; no variable; nothing new is active, because `live.json`
  says `everPassed: false`, no transfer is possible, and the feature key is off"; `Deleted files:` the output of `git diff --name-status
  --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (empty); the line of Q41.1513 (`leads: …`, `results: …`); `Fable owed:`; `Not
  verified:`; `For the chain session:`.
- **For the orchestrator at closing** (order 13 of the owner): `git mv` the run into `autobuild/archive/TADT2/` with the final `SPEC.md`; **no
  `failed/` patches are archived** (`git rm -r` them); `git rm -r autobuild/specs/TADT2`; repoint what `git grep 'specs/TADT2'` finds; then `node
  autobuild/archive/TADT2/steps/tadt2-checks.mjs archived`. After each merge of `main`: `… kinds` again. Then the list of deleted files names our own
  spec folder and nothing else.

## Done when

- every command above ended with exit 0, its reading in the report and in `autobuild/kpi.json`; K4 and K6 not worse than at the start
- the row in `capacity/defaults.ts` equals the measured number; below 5,000 the line TADT2-4 stands in `docs/HUMAN_TODO.md`, and `docs/RUNBOOK.md` has
  the same number
- the report has the lines named above
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `pnpm check:licences`, `node autobuild/steps/tadt2-checks.mjs
  contract`, `node autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok packages/server/test/advertising/capacity`, `node autobuild/steps/tadt2-checks.mjs proof KAD22
  TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD22-planted TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD26 TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD26-planted TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD27 TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD28 TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD28-planted TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD29 TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD30 TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD31 TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD43 TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD2 TADT2S23`, `node autobuild/steps/tadt2-checks.mjs proof KAD3 TADT2S23`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD17 TADT2S23`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`,
  `node autobuild/steps/tadt2-checks.mjs cases --all`, `node autobuild/steps/tadt2-checks.mjs kinds`, `node autobuild/steps/tadt2-checks.mjs clean`,
  `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S23` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S23` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Deploy:`, `Deleted files:`, `Leads and results:`, `Fable owed:`, `Not verified:`, `For the chain session:`

## Out of scope

- Repairs; opening TikTok for anybody.

## Review

By an agent that did not see the work, on Opus at high effort. Compare every number in the report with its record in `autobuild/reports/proof/`. Is
anything called met that is not? A reviewer does not run the full `pnpm verify` (contract section 1).
