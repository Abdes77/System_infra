# TADYS16 · Acceptance: licences and all readings

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS16 > .tmp/run-TADYS16.out 2>&1 &   # log: .tmp/tady-TADYS16.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS16.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS16 packages/server/test/advertising/funds/sync.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

**What is there already (29 December).** Every measure and the full verify of this step ran on 25 December and passed; the readings are committed and no source changed since. The step was held up only by its own check of K6, which asked for one number where `kpi.json` holds two; the plan is corrected (docs/DECISIONS.md). **Run no measure and no full verify again.** The last report is `autobuild/handoff/TADY/TADYS16-report-attempt-3.md`: check what it says against the files, write it as `autobuild/reports/TADYS16.md` with `STATUS: DONE` if that holds, and run the proof check.

## Outcome

The track is measured as a whole and the readings are written down: KAD13 (leaks: the full `pnpm verify`), KAD15, KAD16, K1, K2, K4 and K6, each with target, value and verdict. KAD15 and KAD16 are **read, not run again**: the gate of S15
measured the same code, and this step proves that no source changed since. Licences are in order. No code is written.

## Read

- autobuild/SPEC.md: "KPIs of this track", "Frozen clauses changed", "Ready message"
- autobuild/steps/TADY-contract.md section 0 (items 11, 14)
- autobuild/CHAIN.md: "A track is finished when"
- THIRD_PARTY.md (head)
- the KAD15, KAD16, K1, K2, K4, K6 entries of autobuild/kpi.json, and `git show <commit>:autobuild/kpi.json` with `git log --format=%H --grep='^autobuild: plan for erp-final-tady'` for "before the track"

## Owns

- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json (written by the commands)
- docs/DECISIONS.md: `- TADYS16:` lines in the section of the track

## Do not change

Every file under `packages`, `apps`, `tools`, `templates`, `e2e`. A failing suite, or KAD13, KAD15, KAD16, K1 or K2 missed, is `STATUS: BLOCKED` with the output. **K4 and K6 are not**: they depend on the load of the machine, and K6 measures the client app, to which the track adds no code (the staff app has the page of TADYS13c; K6 does not measure it, and `e2e/a11y` and the component tests do). The target stays "not worse than main". Missed, they are run once more alone; missed again, the reading is recorded as missed and the step goes on.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- **First** `git rev-parse --is-shallow-repository` must print `false`: `frozen.mjs --reviewed` needs the whole history (it was complete on 22 December 2026). If it prints `true`: `git fetch --unshallow --refmap= --no-tags origin`.
- **Frozen files.** The branch holds the merged `main`, whose tracks changed files under `docs/contracts` themselves, so this track's changes are what differs from `git merge-base origin/main HEAD`. The gate compares with that and fails when `origin/main` is not there (`git fetch origin main`).
- **The full verify and the limit.** `accept:run --only verify` has a limit of 1,000 s that this container cannot meet; the limit stays. The proof is your own full `pnpm verify` (gate note) and one line in docs/DECISIONS.md:
  `- TADYS16: ... autobuild/CHAIN_C.md differences 5 and 8 ...`. `pnpm test:e2e` is run by the orchestrator at closing.
- The report has one line each: `KAD13:`, `KAD15:`, `KAD16:`, `K1:`, `K2:`, `K4:`, `K6:` (value, target, verdict, before the track), `Frozen:`, `Licences:`, `Deploy:` (the sentence of "Ready message", plus: "one line `startFundsPort();` in the start of the
  client and the staff app, which cannot fail; one call in the deletion of a tenant; one new page `/money` in the staff app; migrations 4105 to 4109, and any of 4172 to 4176 that TADYS15 added"), `Not verified:` (the `Not confirmed:` lines of all reports and contract section 15, "Not settled"), `For the chain session:`.
- Run the measures one after the other in the background with a log and an exit file, never beside `pnpm verify`.

## Done when

- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exits 0; no frozen file was changed by this track
- K1 and K2 run with `--gate` and exit 0; K4 and K6 are run and recorded; docs/KPI_LOG.md has the rows of all six
- autobuild/kpi.json has KAD15 and KAD16 with `pass: true`, and no source file changed since the last `TADYS15` commit
- `pnpm check:licences` exits 0; the only new package is `fast-check` (MIT, development)
- autobuild/FABLE_OWED.md has a line for each step whose review was owed to Fable (TADYS12b among them), and each has its review report; TADYS13c moves no money and changes no permission or isolation, so it has a review report and no such line
- the report has all lines named above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS16 packages/server/test/advertising/funds/sync.test.ts` passes

## Out of scope

Documents (S17); merging `main`, `pnpm test:e2e` and the message to the chain session (the orchestrator).
