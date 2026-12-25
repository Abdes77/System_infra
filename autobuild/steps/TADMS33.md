# TADMS33 · Documents

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1285. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1285`.

## Outcome

Who opens a platform, meets a doubtful account or transfer, or builds the next track finds what to do written down.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6 8`
- with `req`: Q41.1285, Q41.1273
- the lines `Provides:`, `Deviations:`, `Open points:`, `Procedures:` of the reports (one `grep`)
- docs/ARCHITECTURE.md, the section of this track; docs/HUMAN_TODO.md, the lines `41-`; docs/RUNBOOK.md (form)

## Owns

- added sections and lines: `docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,DECISIONS,BUILD_REPORT,HUMAN_TODO}.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Every item of Q41.1285 in the document it names; "stop first, then switch off" in `docs/HOWTO.md`.
- What the money rules do and do not protect against, and what both specs accept for a Page (the last paragraph of Q41.1234), in
  plain words in `docs/ARCHITECTURE.md`.
- For the later tracks: names and signatures of Q41.1267; for TADT2 what it registers and the live check before `deposits.on`; for
  TADI and TADA what is connected and what is theirs.
- **For TADU1 and TADU2** (contract section 6, point 33): every procedure a screen calls, with its schema, feature key and rights,
  and what each need, state and cause means in plain words.
- What the platform's fee and tax are for us and for the customer (points 30, 31), and what to do at the alert
  `ads_invoice_mismatch`.
- **The gate** (point 37), in `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md`: why a customer with an open account and money gets no
  advertising, and that only TADM2 opens it.
- `docs/BUILD_REPORT.md` gets the section of the track without the KPI readings: TADMS32, which comes after this step, adds them.
- In plain words in `docs/RUNBOOK.md` and `docs/ARCHITECTURE.md`: what stops a closed tenant's account at each platform and that at
  Google and Microsoft it is the daily look alone; that a removal is final; that a customer who wants its Google account gets it
  **before** leaving starts; the hours until staff hear of spending or of a failed reading. For TADO: `ads_closed_accounts()` with
  its columns.
- While `defineJob({ account })` is not in `main`: `docs/BUILD_REPORT.md` says for whoever merges next that `advertising.accounts` and
  `advertising.deposits` want `records` (contract section 6, point 39).
- What other tracks wrote is not rewritten. `docs/HUMAN_TODO.md` gets the lines `41-TADM-1` on, and nothing that is there
  already. One of them: how long a top-up takes until TikTok's balance shows it (nobody has measured it; until then a change may
  wait longer than it needs to).

## Done when

- a list in the report says where each item of Q41.1285 stands (`Places:`)
- `clean` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs clean`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS33`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS33` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Places:`

## Out of scope

- Code. The pull request, the archive (the track session, the chain session).

## Review

By an agent that did not see the work, on Opus at high effort. Follow two runbook entries against the code as if you were on duty.
Strike every promise the code does not keep. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS05c, for TADO: an account that spent earlier and that a platform goes on listing comes back into `ads_closed_accounts()` for a short time each day, so the critical alert could repeat daily unless its rule also looks at `new_at`.
- TADMS12a (review): docs/RUNBOOK.md, "Alerts and fleet health", says that the tick evaluates five rules and explains each; add `ads_task_old`, `ads_deposit_unclear` and `ads_account_twice`.
