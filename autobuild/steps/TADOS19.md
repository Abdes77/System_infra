Mark: **after TADH, TADS, TADM**. Needs everything before it. Merged code wins over the names here and in the spec (contract section
3).

# TADOS19 · Licences, acceptance, documents

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1952`
- KPIs: "KPIs of this track" (`sed -n '/^## KPIs of this track/,/^## Out of scope/p' autobuild/SPEC.md`)
- After: TADOS18

## Outcome

Every proof of the track has run once more on the final code, and staff and later builders find in the documents what now exists and
what to do with it.

## Read

- `autobuild/steps/TADO-contract.md`
- `autobuild/SPEC.md`: Q41.1952, "KPIs of this track", "What changes for people using the app", "Screens for later"
- of the reports `autobuild/reports/TADOS*.md` the lines `Provides:`, `Hand-over:`, `For the chain session:`
- the last section another track of part 41 wrote in each of the documents below (their form)

## Owns

- added sections or lines: `docs/{ARCHITECTURE,RUNBOOK,HOWTO,THREAT_MODEL,DECISIONS,BUILD_REPORT,KPI_LOG,HUMAN_TODO}.md`,
  `autobuild/UI_DEFERRED.md`, `THIRD_PARTY.md` if a file was copied
- `autobuild/kpi.json`, `docs/acceptance/suites.json`: written by the tools

## Do not change

- What other tracks wrote; code: a proof that is red for a fault in the code is `STATUS: BLOCKED` with the output.
- `autobuild/archive`, `autobuild/specs`: archiving, deleting the spec's folder and repointing links is the session's closing, not
  this step.

## Interfaces and what is settled

- The row "Manager accounts" is in `autobuild/UI_DEFERRED.md` since 24 December 2026 (order 93 of the board): add the other three and
  complete that one with what this track built; do not write it twice.
- The runbook names both limits of a stop that are said openly: what a person switches on at the platform after the confirmation (seen
  within 150 minutes), and what a person switches on for a tenant that was closed (not seen by the
  stop). The second by kind of account: connected, the customer's own money; managed, our money, so what TADM's closing does at the
  platform, where staff see an account that still spends, and what they do then.
- The documents and what each must say: Q41.1952, word for word. The four lines of "Screens for later" go to
  `autobuild/UI_DEFERRED.md`. `41-TADO-1` points to the existing line on the exposure ceiling.
- `docs/BUILD_REPORT.md`: a section for the track with each KPI (target, reading, verdict, against the start), what is not verified,
  and one hand-over line per optional source that is not in `main` (file and member).

## Done when

- `pnpm check:licences` and `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exit 0
- every KPI command of the plan with `--gate` exits 0, one at a time, through `once` as the plan writes it; K1, K2, K4, K6 are not
  worse than at the start
- the documents hold what Q41.1952 names
- the report has `Deploy:` with the sentence of the spec, `Deleted files:` (`git diff --name-only --diff-filter=D origin/main...HEAD
  -- . ':!autobuild'` prints nothing), `Hand-over:` and `For the chain session:`
- you do **not** run the full `pnpm verify` and not `save`: the gate runs it once, on the final code; write `Verify: run by the
  gate`

## Out of scope

- Closing the track; opening a pull request.

## Review

By an agent that did not see the work, on Opus at high. Only the texts people act on: the sections of `docs/RUNBOOK.md`,
`docs/THREAT_MODEL.md` and `docs/HUMAN_TODO.md` this track added, against the code they describe. Would somebody at night stop the
right thing, read `notRead` rightly, and know what a stop does not reach? Run no command.
