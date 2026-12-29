# Independent reading of the merge of main 44bf6a0d1 (796893e25)

25 December 2026, on Opus at high, by an agent that did not see the work; read only, nothing run. **Not safe to merge as it stands: three MUST. No isolation or permission leak, no content lost.** kpi.json and suites.json are main's.

- MUST 1: `tools/tenant-restore/test/cli.test.ts` expects the one hook `knowledge.audience`; the command now has `intake.stop` before it.
- MUST 2: `intakeLimitsOf` (`packages/config/src/intake-limits.ts`) reads a stored 0 as "not set", against main's rule J-2 (0 allows none).
- MUST 3: in the stages `restricted` and `shut` the sweep leaves an active run alone, and staging of a project with an active run is never cleared, so the customer's rows and files stay as long as the account is unpaid, against the 30 days (`docs/DECISIONS.md`, retention by date goes on). Settling is skipped as well.
- SHOULD 1: `waits` for `intake.collect` and `intake.propose` keeps an event open in the outbox of every tenant; `drops` fits, because the sweep asks for a queued run again. The test of the list does not see accounts named at the job.
- SHOULD 2: `sweepRuns` and `intake-run.ts` ask only the stage; `accountOpen` also asks the status.
- SHOULD 3: `scanSource` does not ask `cannotBeScanned`: a file the scanner can never judge waits 24 hours.

Restore hooks, their order, `REMOVALS`, the export's columns (no secret, no staff id), the deletion of a workspace, targets, audit counts: looked at, no finding.
Not read: `plan.ts`, `propose.ts`, the intake procedures in full, the isolation cases, main's Notion and monday sources.
