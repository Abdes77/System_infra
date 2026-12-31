STATUS: DONE

# TINB4S01: qualification fields, lead map, tenant 3630 and 3631

First gate (attempt 1): refused for "changed files it must not touch" before any check ran. No file it
names was edited by this step: `git status` before that gate and `git diff HEAD` after it list none of
them, and no protected file has a write time after the green run began. The files differ from the
guard's old base 196b224c through commits already on the branch (the merge of main, the corrected plan).

Attempt 2 changed no code: this report was written again. All work of attempt 1 is in the tree.

## Baseline (untouched branch, commit 2fcbb331d, before any change)

- Full `pnpm verify`: `exit 0 in 1654 s` (1497 test files passed, 26 skipped; 57572 tests passed, 48 skipped).
- `packages/server/test/isolation/inbox.test.ts`: 24.3 s (23 tests).
  `packages/permissions/test/matrix/part-36.test.ts`: 3.9 s (152 tests). TINB4S09 compares with these.
- `node tools/test/count.mjs --slowest 15 .tmp/verify` (1523 files, summed file time 3037.9 s: node 2797.1 s, browser 240.8 s):

| # | file | project | seconds | tests | share |
| --- | --- | --- | --- | --- | --- |
| 1 | packages/server/test/isolation/procedures.test.ts | node | 65.7 | 823 | 2.2% |
| 2 | packages/records/test/index-plan.test.ts | node | 55.5 | 91 | 1.8% |
| 3 | packages/permissions/test/matrix/scopes.test.ts | node | 43.2 | 3604 | 1.4% |
| 4 | packages/server/test/contract/preview-rights.test.ts | node | 41.2 | 20 | 1.4% |
| 5 | packages/server/test/permissions/builder-grants.test.ts | node | 38.4 | 27 | 1.3% |
| 6 | packages/server/test/isolation/jobs.test.ts | node | 35.3 | 52 | 1.2% |
| 7 | packages/jobs/test/tenant-drain.test.ts | node | 32.9 | 1 | 1.1% |
| 8 | packages/server/test/inbox/ai/takeover.test.ts | node | 31.1 | 13 | 1.0% |
| 9 | packages/server-admin/test/restore/swap.test.ts | node | 29.7 | 15 | 1.0% |
| 10 | packages/jobs/test/worker.test.ts | node | 29.0 | 7 | 1.0% |
| 11 | packages/server/test/workflows/permissions.test.ts | node | 28.7 | 30 | 0.9% |
| 12 | tools/db/prune-test-tenants.test.ts | node | 28.2 | 40 | 0.9% |
| 13 | packages/db/test/records-split.test.ts | node | 25.2 | 18 | 0.8% |
| 14 | packages/server/test/inbox/ingest.test.ts | node | 25.0 | 16 | 0.8% |
| 15 | packages/server/test/isolation/inbox.test.ts | node | 24.3 | 23 | 0.8% |

## Done when

- Full `pnpm verify` (own run, to its end; 1499 files and 57634 tests passed, 26 files and 48 tests
  skipped, as many skips as the baseline). An earlier run of this step ended `exit 1 in 1714 s`: three
  test files my change broke (repaired, see Deviations) and one clock-dependent test outside the track
  (F-TINB4-S01-1). In the green run, the new files, together 1.0 s (limit 20 s):
  - `packages/db/test/inbox-leads-tables.test.ts`: 48 of 48 passed, 0.9 s
  - `packages/config/test/templates/crm-leads-upgrade.test.ts`: 6 of 6 passed, 0.1 s
- In the same run, the existing tests of the brief:
  - `packages/config/test/templates/crm-inbox-upgrade.test.ts`: 5 of 5 passed, 0.1 s
  - `packages/server/test/inbox/ingest.test.ts`: 16 of 16 passed, 22.8 s
  - `packages/server/test/crm-template.test.ts`: 6 of 6 passed, 3.1 s
  - `packages/server/test/crm-template-reach.test.ts`: 5 of 5 passed, 1.9 s
  - `packages/server-admin/test/crm-upgrade.test.ts`: 3 of 3 passed, 0.2 s
  - `tools/seed/crm-seed.test.ts`: 6 of 6 passed, 0.0 s
  - `packages/db/test/tenant-tables.test.ts`: 8 of 8 passed, 0.0 s
  - `packages/db/test/inbox-tables.test.ts`: 37 of 37 passed, 1.6 s
  - `packages/server/test/isolation/inbox.test.ts`: 23 of 23 passed, 21.1 s
  - `packages/permissions/test/matrix/part-36.test.ts`: 152 of 152 passed, 3.8 s
- `pnpm db:migrate && pnpm db:migrate`: "ok, 2 file(s) applied", then "ok, 0 file(s) applied"; the same
  with `--target test`. `pnpm check:migrations`: "migrations ok: 148 migration files".
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
  `pnpm check:no-crm-code`: "no-crm-code ok: 1422 files".
- `pnpm kpi:k1 --gate`: exit 0, "0 leaks (2518 cases, 0 failed; tenant tables covered 98 of 98; tenant
  procedures covered 225 of 225; tenant jobs covered 49 of 49)".
- `K4_STEP=TINB4S01 pnpm kpi:k4 --gate`: exit 0, "0 failed of 5106 requests ... migrations held to step 4
  and applied under load: tenant/3630_inbox_leads_ai.sql, tenant/3631_inbox_identity_keys_source.sql
  (release before: main at 6befe96fab74); target met".
- K1 and K4 ran before the first full run; after them only the three repaired test files changed.
- The green run (22:20:03 to 22:47 UTC, attempt 1) still counts for attempt 2: HEAD is the same commit and
  every file of this step was last written before it began. Only `autobuild/state.json` and
  `autobuild/logs/guard.json` (the orchestrator's) and this report are newer.
- The baseline time and slowest files: above.

## What was built

- `templates/crm/objects/lead.json`: eleven fields `...036309` to `...036319`. `status` is required,
  indexed, default `"new"`. Roles unchanged. `templates/crm/inbox/lead-map.json`: the map of the
  brief, outside `objects/`.
- `3630_inbox_leads_ai.sql`, `3631_inbox_identity_keys_source.sql`, their Drizzle descriptions,
  row factories, client-role lines and restore kinds (both new tables `restore`; 53 became 55).
- Tests: `packages/db/test/inbox-leads-tables.test.ts`,
  `packages/config/test/templates/crm-leads-upgrade.test.ts` (both new).

Search (rule 14): not applicable, as the brief says. Reuse (rule 15): two lines in `docs/DECISIONS.md`.

## Deviations

- Four existing test files outside "Owns" changed, none loosened, none of them frozen:
  - `packages/server/test/inbox/ingest.test.ts`: one assertion added, a lead the ingest creates has
    `status` `new`. No existing test proved this item.
  - `packages/permissions/test/matrix/part-36.test.ts`: it builds its schema from `lead.json` by hand
    and dropped `defaultValue`, so with the required `status` its `beforeAll` failed. It now passes
    `defaultValue` on, as a real tenant's schema does. Cases and expectations are unchanged.
  - `packages/db/test/inbox-tables.test.ts`: the exact list of `inbox_%` tables gains the two new ones,
    which its key, foreign key and isolation cases now also cover.
  - `packages/config/test/format/field-options.test.ts`: the exact list of delete rules set on purpose
    gains `merged_into: clear`.
- `docs/KPI_LOG.md` and `autobuild/kpi.json` were written by the two KPI commands.
- `pending_values` may be null while `writing_seq` is set: the brief ties only `command_id` and
  `pending_base_version` to it.

## Findings

- FINDINGS: F-TINB4-S01-1: packages/server/test/isolation/schedule.test.ts, "TSCH attack 10", red in 1
  of 3 full runs, passes alone. Cause read from the code and the times: the world books the first
  free slot, which starts at the next slot boundary, and the case expects it in
  `schedule.bookings.upcoming`, which lists bookings from now on. The file ran from 21:59:56 to
  22:00:05 UTC, so the booking had most likely started. Not reproduced on purpose. The next full run
  was started at 22:20 so that this file would not run across a full or half hour. A later slot in
  `seedSchedule` (`packages/server/test/isolation/world.ts`) would remove the cause.
- FINDINGS: F-TINB4-S01-2: the CRM role `viewer` reads the new money field `budget` of a lead, while
  the same role has `amount` of a deal hidden. The brief says the roles are unchanged and
  `crm-inbox-upgrade.test.ts` asserts the lead rule has no `fields`, so it was left as is, with a line
  in `docs/DECISIONS.md`. Hiding it needs a `fields` rule on the lead in `roles.json` and that test.

Skipped: none.

Verify: exit 0 in 1622 s
