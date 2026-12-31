Verify: exit 0 in 2257.0 s

One problem found and fixed. No frozen contract file was changed by the step or by this review.

## Found and changed

1. **Medium: generated tables could go uncompared in silence.** A registry database without `tenant.record_type_placements` was passed over without a line or an item unless a move was pending there.
   With a migrator credential that names an empty database (each role has its own credential, so the tenants can still be served from the right one), the tables of moves already made were never compared with the records table, and the hourly job stayed green.
   - `packages/db/src/generated/apply.ts`: when a tenant of that database has any row in `platform.record_type_moves`, the run now has a failed item `database_not_reached` with the database's id. Without such a row it is still passed over, as `all.slow.test.ts` expects.
   - `packages/db/test/generated/registry.slow.test.ts`: the case on a database without the migrations also covers this. It fails without the change (run to confirm).
   - `docs/DECISIONS.md`: one line, `TS6BS09b (review)`.

## Commands run after the change

- `pnpm verify`: one full run to its end, 72586 tests passed, 50 skipped (`.tmp/ts6bs09b-review-verify.log`).
- `ts6b-checks.mjs tests` with the seven files of the brief: ok, 92 tests passed, none skipped.
- `ts6b-checks.mjs hourly`: ok. `pnpm test tools/checks/test/ci-workflow`: 83 tests passed.

## Checked, no change needed

- **A table in another tenant's database:** in a registry database the own id is compared before anything is made. For the environment's databases the variables decide, as before.
- **Unnoticed moves:** a pending row in an unknown, `preparing`, unsealable or wrong database is a failed item and stays pending. A refused connection ends the run with a fixed sentence.
- **Workflow check:** read against its previous version, it refuses everything it refused before. The keys are required in the step that runs the phase and refused in the gate, the installation, the job, the top level and other steps.
- **Secrets:** errors for registry databases carry an id and an error code, without a cause. `db:typemoves status` no longer prints driver text.
- **Copied files:** none, so no `THIRD_PARTY.md` row is needed.

## Left as it is

- A database of the environment without the placements table is still only a log line, because the brief keeps the environment's behaviour unchanged.
- For track TS6D: the phase reads each tenant's `database_id` once, at its start. If a tenant is moved to another database during a run, the old database holds no placement and the phase clears `ddl_pending`, unless the row's `updated_at` changed. I found no code that moves a tenant between databases today; TS6D should touch that row or keep the phase out during a move.
