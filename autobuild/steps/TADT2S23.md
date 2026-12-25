# TADT2S23 · Proofs, documents, acceptance

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1514, Q41.1518, Q41.1580, Q41.1581, Q41.1584, Q41.1585. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1514
  Q41.1518 Q41.1580 Q41.1581 Q41.1584 Q41.1585`.

## Outcome

The track is accepted on the code that is delivered: every number is measured on it, somebody who was not here can read in what order requests go to
TikTok, what protects the money, what is not confirmed and what staff do when TikTok refuses, and the chain session gets a message it can act on.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 4 5.15 7` (the contract file: short names, gate, rules, what the plan settled)
- "A3. KPIs", "Screens for later", "Not verified", "Lines of `docs/HUMAN_TODO.md`" and "Deploy:" in `autobuild/SPEC.md`; `autobuild/CHAIN_C.md`
  differences 8 and 9
- the reports `autobuild/reports/TADT2S*.md`: `Provides:`, `Readings:`, `Not confirmed:`, `Capacity:`; `autobuild/reports/proof/*.json`; the readings
  at the start: `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`; `packages/server/src/advertising/platforms/tiktok/`
- how TADR and the wire tracks wrote their parts: `grep -n 'Wire: TikTok\|Binding' docs/ARCHITECTURE.md docs/RUNBOOK.md docs/BUILD_REPORT.md
  docs/THREAT_MODEL.md`

## Owns

- `docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,BUILD_REPORT,HUMAN_TODO,KPI_LOG}.md`, `docs/DECISIONS.md`, `docs/acceptance/suites.json`
- `packages/server/src/advertising/capacity/defaults.ts` and `packages/server/test/advertising/capacity/`: **only when TADT2S21r was taken out** (its
  brief is gone)

## Do not change

- Every other file of code. A proof that fails is reported with its output, and mended by a step of its own, not here
- What other tracks wrote; the lines TADT-1 to TADT-5, TADT2-5, TADT2-7 and TADT2-8 of `docs/HUMAN_TODO.md` (they stand)
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **First, only without TADT2S21r:** `C proof KAD30`, then TikTok's row in `capacity/defaults.ts`: the measured number, rounded down, never above
  5,000.
- **Then the proofs**, one at a time. A record on exactly the same code counts, whichever step made it; what has none runs now. `pnpm check:licences`;
  `C cases --all`, `kinds`, `contract`, `clean`; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. K4 and K6 against
  the start.
- **Then the documents**, simple words, added lines only. Nothing is called proven that ran only against the speaker: say "against a simulated
  TikTok". `docs/ARCHITECTURE.md`, "Binding: TikTok": the table of contract section 6 as built, what is unconfirmed, what protects the money (checks
  before a start and the pause after a failed one, the fixed budget asked before each change, the bound, end days, the balance, the second lock), the
  door's one opening. `docs/THREAT_MODEL.md`: a GMV Max campaign shows in no figure and is seen by nobody; our Business Center's list names every
  tenant's TikTok account and stays shut at every tenant's door. `docs/RUNBOOK.md`: TikTok refuses (40118: staff ask TikTok, the change waits; pauses
  may stop too: how to stop a campaign in TikTok's own pages); more tenants than the pace carries, with the **measured** numbers of KAD30 and the
  number of lead forms from which the notification is needed; the needs `budget_unknown` and `unseen_spending`; `budget_raises_itself`; the version
  ends; a transfer whose file is open. `docs/HUMAN_TODO.md`: TADT2-1 to TADT2-4 and TADT2-6, word for word from the spec, under the TikTok lines.
  `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`: the readings with seed and date. `docs/HOWTO.md` only what TADR's section lacks for TikTok.
  The report's `For the screens:` gathers what the reports of this track say there and the row of "Screens for later" in the spec: something spends in
  the TikTok account that is in no list; the budget of a campaign cannot be read; readiness; the live checks that are owed.
- **Last the full `pnpm verify`** by `save`, on the finished documents (it stands for `--only verify`, which stops at 1,000 s).
- The report holds the message for the chain session: `Deploy:` "migration `tenant/4198` runs; no variable; nothing new is active, because `live.json`
  says `everPassed: false`, no transfer is possible, and the feature key is off"; `Deleted files:` the output of `git diff --name-status
  --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (nothing); the line of Q41.1513 (`Leads and results:`); `Places:` (each document with
  its section); `Fable owed:`; `Not verified:`; `For the chain session:`.
- **For the orchestrator at closing** (order 13 of the owner): `git mv` the run into `autobuild/archive/TADT2/` with the final `SPEC.md`; **no
  `failed/` patches are archived** (`git rm -r` them); `git rm -r autobuild/specs/TADT2`; repoint what `git grep 'specs/TADT2'` finds; then `node
  autobuild/archive/TADT2/steps/tadt2-checks.mjs archived`. After each merge of `main`: `… kinds` again. Then the list of deleted files names our own
  spec folder and nothing else.

- **When TADT2S16 closed with `leads: waits for TADI`** (chain session, 24 December 2026): the line stands in the report for the "ready" message, and
  `docs/HUMAN_TODO.md` says under what is open before TikTok is switched on for any customer: leads of a TikTok account are not read until TADI has the
  state of the lead file, and the attack cases of TADT2S16 run then.

## Done when

- every command above ended with exit 0, its reading in the report and in `autobuild/kpi.json`; K4 and K6 not worse than at the start
- the row in `capacity/defaults.ts`, KAD30's record, `docs/RUNBOOK.md` and the line TADT2-4 (when below 5,000) say the same number
- each place above has its lines; every command named in the documents was run once with `--help` or without `--send`
- the report has the lines named above
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `pnpm check:licences`, `node autobuild/steps/tadt2-checks.mjs
  contract`, `node autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok packages/server/test/advertising/capacity`, `node autobuild/steps/tadt2-checks.mjs proof KAD22`,
  `node autobuild/steps/tadt2-checks.mjs proof KAD22-planted`, `node autobuild/steps/tadt2-checks.mjs proof KAD26`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD26-planted`, `node autobuild/steps/tadt2-checks.mjs proof KAD27`, `node autobuild/steps/tadt2-checks.mjs
  proof KAD28`, `node autobuild/steps/tadt2-checks.mjs proof KAD28-planted`, `node autobuild/steps/tadt2-checks.mjs proof KAD29`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD30`, `node autobuild/steps/tadt2-checks.mjs proof KAD31`, `node autobuild/steps/tadt2-checks.mjs proof
  KAD43`, `node autobuild/steps/tadt2-checks.mjs proof KAD2`, `node autobuild/steps/tadt2-checks.mjs proof KAD3`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD17`, `node autobuild/steps/tadt2-checks.mjs proof K1`, `node autobuild/steps/tadt2-checks.mjs proof K2`,
  `node autobuild/steps/tadt2-checks.mjs proof K4`, `node autobuild/steps/tadt2-checks.mjs proof K6`, `node autobuild/steps/tadt2-checks.mjs cases
  --all`, `node autobuild/steps/tadt2-checks.mjs kinds`, `node autobuild/steps/tadt2-checks.mjs clean`, `pnpm accept:run --only
  check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S23` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S23` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Deploy:`, `Deleted files:`, `Places:`, `Leads and results:`, `Fable owed:`, `Not verified:`, `For the chain session:`

## Out of scope

- Repairs; opening TikTok for anybody.

## Review

By an agent that did not see the work, on Opus at high effort. Compare every number in the report and the documents with its record in
`autobuild/reports/proof/`. Follow the runbook as staff who know nothing of this track. Strike every sentence the code does not keep. Is anything
called met that is not? A reviewer does not run the full `pnpm verify` (contract section 1).
