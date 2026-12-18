STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 690.7 s").
- `grep -q '^## Book from code' docs/HOWTO.md && grep -q '^## Final build, track TSCH' docs/BUILD_REPORT.md`: succeeds.
- `grep -q 'schedule.calendly.connect' docs/ARCHITECTURE.md && grep -q 'test:live schedule-calendly' docs/HUMAN_TODO.md`: succeeds.
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report`, `pnpm check:licences`: all exit 0.
- `git diff --numstat HEAD -- <five docs>`: deleted column 0 for ARCHITECTURE (69), BUILD_REPORT (28), HOWTO (20), HUMAN_TODO (1), RUNBOOK (21).

Added: ARCHITECTURE "Scheduling (track TSCH)"; HOWTO "Book from code" and a `pnpm test:live schedule-calendly` row; RUNBOOK two Scheduling sections; BUILD_REPORT "Final build, track TSCH"; HUMAN_TODO sub-line under 12.TSCHS06-1 (the line was complete; it now says the vendor shapes were not checked against Calendly's documentation, as TSCHS06 reports); one DECISIONS line at the end.
THIRD_PARTY.md: compared the 13 ported files (packages/scheduling src and tests, schedule/holds, slots, book, calendly-events, calendly-fixtures) with rows 89 to 102; all present, `pnpm check:licences` passes, so no change was needed.

For the chain session: TINB2's `3612`, TINT's and T09F's re-creations of `connector_calls_source_check` must carry the eight-value union (`test`, `workflow`, `datasource`, `import`, `script`, `inbox`, `integrations`, `schedule`); `tools/checks/connector-call-sources.mjs` enforces it on every branch that merges `main`.

Deviations: none. The BUILD_REPORT cites the Fable list at `autobuild/archive/TSCH/FABLE_OWED.md` (where the trunk's table points).
Skipped: live Calendly (docs/HUMAN_TODO.md 12.TSCHS06-1, `pnpm test:live schedule-calendly`). Rule 14: no search (documents only).
