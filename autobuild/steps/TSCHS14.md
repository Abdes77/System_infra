# TSCHS14 · Documents: what the schedule is and how to run it

## Outcome

The documents describe what TSCH built, as added sections and lines only (what other tracks
wrote is not rewritten; `autobuild/CHAIN.md` rule 4); `autobuild/SPEC.md` Q37.40:

- `docs/ARCHITECTURE.md`: a section "## Scheduling (track TSCH)": the package `@erp/scheduling`
  (pure, on `@erp/formula/dates`) and its interface (`freeSlots`, `findSlot`, slot ids); the
  booking record type and the binding by keys (`packages/server/src/binding/by-keys.ts`, shared
  with the inbox); the tables (tenant 3720, 3721 with its exclusion constraint, 3723; platform
  3722) and their restore kinds; the booking flow (re-check, hold, record, release); the system
  store in `schedule/records.ts`; the Calendly connector, `schedule.calendly.connect`, the route
  `POST /api/schedule/hooks/calendly/<key>` and its signature; the two jobs; the nine procedures in
  one table (feature, grant, effect, input → output); what TSCH2 relies on.
- `docs/HOWTO.md`: "## Book from code": how server code (a job, TSCH2's AI tools) books and
  cancels through `bookSlot` and `cancelBooking` with the caller's store or `scheduleRecords`,
  with ids first and a `commandId`, and what each refusal code means. Add one row for
  `pnpm test:live schedule-calendly` where `docs/HOWTO.md` lists commands.
- `docs/RUNBOOK.md`: "## Scheduling: Calendly not delivering" (read `calendly_error_code` and
  `calendly_synced_at`, the sync job, disconnect and connect again; a route key held by another
  tenant) and "## Scheduling: a slot stays taken" (the hold and its record, the sweep).
- `docs/HUMAN_TODO.md`: check that TSCHS06's line (Calendly account, personal access token in
  `CALENDLY_LIVE_TOKEN`, `pnpm test:live schedule-calendly`) is there and complete, and that it
  says the vendor details were not checked against Calendly's documentation if TSCHS06's report
  says so; add nothing else.
- `docs/BUILD_REPORT.md`: "## Final build, track TSCH": what was built, what was reused instead of
  ported (the `TSCH…: reuse existing` lines of `docs/DECISIONS.md`), the KPI readings of TSCHS13,
  what is not verified (live Calendly), the reviews done on Opus with Fable owed.
- `THIRD_PARTY.md`: complete; one row per ported file (compare with the files whose header or
  report says "ported"), no empty cell.

## Reuse before port

Owner rule of 15 December 2026 (builder rule 15, `autobuild/CHAIN.md` "Reuse before port"):
before writing anything, look on main (this branch) for what already does it and reuse or extend
it; port from the source only what is missing; never write a second copy. A piece you drop or
shrink because main has it gets a line at the end of `docs/DECISIONS.md`:
`TSCHS14: reuse existing <thing> instead of port` (short reason). Reviewers treat a duplicate of
existing code as a MUST finding.

## Read

- `autobuild/SPEC.md` Q37.40; `docs/DECISIONS.md` lines starting `- TSCH`
- `autobuild/reports/TSCHS*.md` (their `Deviations:` and `Skipped:`), `autobuild/reports/TSCHS13.md` (readings)
- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`: their headings
  (`grep -n '^## '`) and the TINB sections as the model (`## Unified inbox (track TINB)`, `## Final build, track TINB`)

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`

## Do not change

- Code, tests, tools (`packages/**`, `apps/**`, `tools/**`, `templates/**`, `e2e/**`); every frozen file.

## Done when

- `pnpm verify` exits 0
- `grep -q '^## Book from code' docs/HOWTO.md && grep -q '^## Final build, track TSCH' docs/BUILD_REPORT.md` succeeds
- `grep -q 'schedule.calendly.connect' docs/ARCHITECTURE.md && grep -q 'test:live schedule-calendly' docs/HUMAN_TODO.md` succeeds
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md` shows 0 deleted lines

## Out of scope

- Any code; `autobuild/UI_DEFERRED.md` (TSCHS10); the track's pull request (the closing of the track session).

## For the reviewer

Compare each statement with the code: names, numbers, procedures, codes and the reuse list must
be what the branch holds. Nothing other tracks wrote may have been changed.

A duplicate of existing code is a MUST finding: replace it with the existing code.
