# Track TS10A: Fable reviews owed

The spec (`autobuild/SPEC.md`, step outline) and `autobuild/CHAIN.md` (track session, step 4) ask
for these on `fable` at `high`. Until the owner says the Fable pass may run, each ran or runs on
`opus` at `high` by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait
for the owner"). One line per review; TS10AS11 fills in the commits; at closing this file moves to
`autobuild/archive/TS10A/FABLE_OWED.md` and its lines go to the trunk's `autobuild/FABLE_OWED.md`.

- Plan review, round 1 (completeness and architecture critic): Fable was to look for missing requirements, wrong contracts and architecture gaps in the plan and briefs; it ran on Opus at high; findings and what was done: `autobuild/PLAN_REVIEW.md`. Commits: (filled at closing)
- TS10AS02 (platform tables and functions, migration 3300): Fable was to review the grants, the two `platform_api` functions the client role can call (no write of a request or confirmation column, no row of another tenant in `record_type_moves_for`, `tablesInDatabase` per database, `INVALID_BATCH`) and the K1 entries. Commits: (filled at closing)
- TS10AS03 (tenant tables and the transition trigger, migration 3301): Fable was to review the three new tenant tables (`protect`, grants, factories, restore kinds) and the trigger that decides which role may make which transition, insert and delete, and set `table_name`, `added`, `ready`. Commits: (filled at closing)
- TS10AS05 (the renderer): Fable was to review that no path from a plan's data or a catalog column to SQL text exists but validated ids, the enumerated kind and fixed maps, the final statement check and the identifier patterns. Commits: (filled at closing)
- TS10AS06 (applying generated migrations): Fable was to review DDL as the migrator per tenant: which connection and role, which tenant is set before the placement is read, the table name from the transaction's tenant, the lock and the deadlock rule, the three restart points and the exit rule. Commits: (filled at closing) TS10AS09 fix: `apply.ts` copies a placement's `last_error` (any json, written by the app roles) to the platform row only in the shape `record_type_move_report` takes; another value was refused by the platform table and stopped the phase for every later tenant, or carried free text to staff.
- TS10AS12 (parity and replay): Fable was to review parity (tenant and type only from the placement, never from a table name) and replay (only the requested tenant's ledger rows; checksum, statement check and names verified before any row runs). Commits: (filled at closing)
- TS10AS15 (config.resolved pages, permissions repair asked by the chain session on 18 December 2026): Fable was to review that the pages part of config.resolved names no field the caller may not read, with the same effective policy as the rest of config.resolved. Commits: (filled at closing)
- TS10AS16 (tenant-scoped drain of jobs, isolation check asked by the chain session on 18 December 2026): Fable was to review that no drain or dispatch scoped to one tenant claims, runs or changes another tenant's job. Commits: (filled at closing)
