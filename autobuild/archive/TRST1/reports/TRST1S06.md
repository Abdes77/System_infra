STATUS: DONE

# TRST1S06 · Engine: stage, swap, outbox set-aside, counters, config republish, replay hooks, pointers

## Done when

- `pnpm verify` exits 0. Ran `(time pnpm verify)` in full: `verify: ok`, `Test Files 669 passed | 15 skipped (684)`, `Tests 25372 passed | 24 skipped`, exit 0, total time `real 8m46.907s` (vitest part 437 s).
- `pnpm test packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts`: `Test Files 3 passed (3)`, `Tests 41 passed (41)`, 17.65 s. `swap.test.ts` alone: 11 tests passed, file 11.05 s (whole run 13.2 s), well within 60 s.
- `pnpm test:split packages/server-admin/test/restore/swap.test.ts`: `Test Files 1 passed (1)`, `Tests 11 passed (11)`, 12.19 s.
- `grep -n 'JSON.parse' packages/server-admin/src/restore/stage.ts packages/server-admin/src/restore/swap.ts` finds nothing. `config.republish` exists: the constant `CONFIG_REPUBLISH` in `replay.ts` (the name is reserved) and `republishConfig` in `swap.ts`. The applied-row check exists: `appliedDetail` and `AlreadyApplied` in `swap.ts`, the first step of the swap's `apply`.
- `docs/DECISIONS.md` has `- TRST1S06: configuration version numbers, which caches key on ... never go back after a restore: the swap republishes the restored published configuration as a new version ... above the greatest live version ...`, plus two more TRST1S06 lines (how swap failures end, and staging details).
- No `erp_rstcap_...` or `erp_rstrun_...` database is left: `psql -lqt | grep -E 'erp_rst(cap|run)_' | wc -l` gives `0`. The test's `afterAll` also checks `kit.leftovers()` is `[]`.

Fable owed:
| TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, applied-row check, config republish, outbox set-aside, replay hooks, pointers) (done on Opus at high) | git log --oneline --grep '^TRST1S06' |

## What was built

- `packages/server-admin/src/restore/stage.ts`, phase `staging`:
  - On its first step it clears this run's pages and the stages of the tenant's ended real runs.
  - It then pages through every `restore`, `guard` and `counter` table that exists live, in name order. Pages hold `pageRows` rows (500 by default, `files` 20) in snapshot primary-key order. Each page is the database's `coalesce(jsonb_agg(to_jsonb(p) order by <key>), '[]'::jsonb)::text` and is passed to `restoreStagePut` with the snapshot's column list. Page `seq 0` is always written.
  - The cursor `{ table, after, seq }` is saved after every page, which renews the lease. The phase answers `again` when the time budget is spent.
- `packages/server-admin/src/restore/swap.ts`, phase `swapping`, and also the phase of `needs_command`. It is one `commitChange` on `getTenantDb(tenantId, 'admin')`, with the requester as actor, action `tenant.restore.applied` and the run as object. Its `apply` does these steps in order:
  1. Takes a per-run advisory lock, then checks for an existing applied row.
  2. Reads the greatest live config version and draft revision.
  3. Runs `RESTORE_SWAP_SQL` with `p_replace` set to the restore and guard tables and `p_merge_max` set to each counter table with its columns.
  4. Runs `config.republish`: a new `config_versions` row copied from the restored published version, numbered above both the live and the restored versions. In the per-object form it adds revs rows if needed. The state row points to the new version, a draft based on the restored version is rebased onto it, and `draft_rev` is set to max(live, restored) + 1. The configuration store's `config.published` event is written too.
  5. Sets aside outbox events with `created_at > at` that are not `job.staff.*`: `setAside`, `byTopic`, up to 10,000 `ids`.
  6. Runs the registered replay hooks.
  7. Writes the audit detail: per-table counts, set-aside totals, `undoAt`, `swappedAt`, `ms`, the config versions, and replay names.

  Afterwards the run row gets `swapped_at`, `report.swap = { ms, tables }`, `report.undoAt` and `report.outbox`. When the swap committed before a stop, these come from the applied entry instead, with the set-aside ids found again.
- How a stop or failure in the swap ends:
  - An end by the transaction limit (`TransactionTimeoutError` or `57014`) with no applied entry sends the run to `needs_command`. The stage is kept, the lease is released and `advanceRun` stops there.
  - Any other throw with no applied entry ends the run `failed`.
  - When it cannot be told whether the swap committed, `SwapUnsettled` keeps the run in its phase.
- Wiring in `engine.ts`:
  - The phase table now has `staging`, `swapping` and `needs_command`.
  - A failure is only failable in `swapping`/`needs_command` when it is not `SwapUnsettled`.
  - A real run's `finishing` runs `rebuildPointers` for `client` and `admin` (cursor `pointers: true`, answering `again` when out of time), then closes the source, clears the stage, writes the staff row, and sets `done`.
  - `RUN_OBJECT` now lives in `swap.ts` and `engine.ts` re-exports it, to avoid an import cycle.
- `replay.ts`: `CONFIG_REPUBLISH` is reserved, so it cannot be registered, and the `replay_missing` guard counts it as present.
- Tests are in `packages/server-admin/test/restore/swap.test.ts` (one capture), with helpers in the new `swap-support.ts`. They cover:
  - KR2: every restore table of A matches the capture row for row (md5 by primary key, read through the snapshot handle). `config_versions` is compared without the new version, and `config_state` without `published_version`, `draft_base_version` and `draft_rev`. Kept rows are unchanged. Every row of B in every tenant table keeps its key, `xmin` and md5. Every tenant gets a factory row in every restore and kept table before and after the capture.
  - Configuration: loader warm at v2, restore serves v3 with the restored document, the draft is rebased, publish gives v4 and v4 is served.
  - Counters: 7 vs 5 keeps 7, 3 vs 9 takes 9, a newer counter is kept.
  - Replay hooks: a hook that sees the restored rows; a hook that throws leaves A unchanged, and the run is `failed`, not swapped and has no stage.
  - Mail: the event after `at` is set aside and its handler never runs; the earlier pending event is delivered by `runJobsUntilIdle`; a staff event is not set aside.
  - A 300 ms limit with a slow hook ends in `needs_command` with nothing changed and the stage kept. A resume with `TENANT_TX_LIMIT_MS=0` finishes the run.
  - A run stopped after every step, including a simulated stop after the swap's commit before the run row was written, gives the same result with one applied row and A never empty.
  - The stage is empty after done, failed and cancelled.
  - Q38.16 on a real run.

## Deviations

- "Resume after `auth`": the `auth` phase does not exist yet (TRST1S07). The test stops a run at the start of `finishing` (cursor empty), which is where `auth` will end. `AFTER_SWAP` in `swap.ts` is the one place TRST1S07 changes to `auth`.
- The brief says "a throw rolls everything back and the run stays before the swap". I read that as "nothing live changed", so such a throw ends the run `failed` like any other failure before the commit. Only a limit end waits in `needs_command`. The reason is in `docs/DECISIONS.md`.
- The swap transaction sets `statement_timeout` to 0 for itself only. Without this, the 10 s statement timeout would cut a long `restore_swap` statement even in the command, which has no transaction limit. The transaction limit of the process still bounds the swap; this is recorded in DECISIONS.
- `config.republish` writes the version through the store's row pattern inside the swap transaction, as in `writePatches`, not through `commitVersion`, because that opens its own `commitChange`. The new version uses source `rollback` and note `tenant restore`. The draft's `draft_rev` is also moved forward.
- The audit detail also holds `swappedAt` (with microseconds), `ms`, `config` and `replays`, so a resumed run can rebuild exactly the same report from it.

## Skipped

- None. No live check belongs to this step.

## Existing code (rule 14)

- I did no search: this step is platform-specific (record store, swap, outbox), not a generic standard. Nothing was copied.

## UI deferred

- None. No screen belongs to this step.
