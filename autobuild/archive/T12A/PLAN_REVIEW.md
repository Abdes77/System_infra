# Plan review of track T12A

Round 1 (8 December 2026): three read-only critics in parallel.
- Completeness and architecture: started on `fable` `high`, stopped at the Fable usage limit
  (resets 15:00 UTC); run again on `opus` `high` (autobuild/CHAIN.md, "When Fable is at its
  usage limit").
- Step design: `opus` `high`.
- Model, effort and cost: `opus` `high`.

They returned 38 findings (12 + 13 + 12, overlapping). 25 grouped findings were sent to the
planning agent; it applied all 25 and rejected none. `node autobuild/ab.mjs validate`: valid,
12 steps, 0 errors. One round was enough; no second round.

Main changes: coverage.test.ts gets `staff.manage` in S04 (else S04 could not pass);
`lockStaffChanges` (advisory lock) and fresh `editorRights` read inside the transaction (no
30 s stale-rights grant); coordinated concurrency test polling `pg_locks`; `staffUsers.add`
inside the locked transaction; full before/after audit detail; disabling ends tenant support
sessions and unused handoffs and clears `ban_expires`; owner command writes an audit row and
takes its environment as a parameter; Fable reviews added on S01, S04, S07 (permissions,
sign-in); S06 cannot touch server code; S08 split into S08 (roles screen) and S12 (users
screen and browser spec); stricter protect lists; scratch databases per file prefix with a
leak check; S10 timeout 7200 and any non-zero exit is BLOCKED.

## Deviations the track session applies while running the plan

- **Fable builds nothing.** `plan.models` must contain `fable` for the Fable reviews, so the
  retry ladder, a `rescue` retry and a replan can print a build on `fable`. The session starts
  any build, retry, rescue retry or replan printed on `fable` on `opus` at `high` instead.
  A Fable reviewer is used only on the steps whose planned review is Fable (S01, S02, S03,
  S04, S05, S07, S09). While Fable is at its usage limit, those reviews run on `opus` `high`
  and are owed in `autobuild/FABLE_OWED.md`.
- **S10 failure.** S10 repairs nothing; on a failure the session chooses rescue → block or
  replan, not a plain retry.

## Validate warnings, accepted

- "no step of kind harden": the spec has none; the Fable reviews and the integrate step S09
  cover design 5.4.
- "the last step should be kind accept": the spec puts the documents step last (kind `docs`);
  the acceptance run is the step before it.

The step outline in SPEC.md predates the review; plan.json and the briefs are the current truth.
