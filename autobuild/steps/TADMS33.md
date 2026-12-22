# TADMS33 · Documents

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1285. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1285`.
- Beside: nothing; it is built alone.

## Outcome

Who opens a platform, meets a doubtful account or transfer, or builds the next track finds what to do written down.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1285, Q41.1273; autobuild/SPEC.md, "Screens for later"
- the lines `Provides:`, `Deviations:`, `Open points:`, `Screens for later:` of the reports (one `grep`)
- docs/ARCHITECTURE.md, the section of this track; docs/HUMAN_TODO.md, the lines `41-`; docs/RUNBOOK.md and autobuild/UI_DEFERRED.md
  (form)

## Owns

- added sections and lines: `docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,DECISIONS,BUILD_REPORT,HUMAN_TODO}.md`,
  `autobuild/UI_DEFERRED.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Every item of Q41.1285 in the document it names; "stop first, then switch off" in `docs/HOWTO.md`.
- What the money rules do and do not protect against, and what both specs accept for a Page (the last paragraph of Q41.1234), in
  plain words in `docs/ARCHITECTURE.md`.
- For the later tracks: names and signatures of Q41.1267; for TADT2 what it registers and the live check before `deposits.on`; for
  TADI and TADA what is connected and what is theirs.
- What other tracks wrote is not rewritten. `docs/HUMAN_TODO.md` gets the lines `41-TADM-1` on, and nothing that is there already.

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
