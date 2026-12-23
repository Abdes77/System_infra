# TS10BmergemainA: merge of origin/main (7e4746361) into claude/final-build-ts10b

The 18 conflicts are resolved and staged; nothing is committed. One conflict git did not see was found and repaired: every tenant restore would have failed (migration 3813, below).

## The conflicted files

| File | How it was resolved |
|---|---|
| `.env.example` | Both blocks: ours (`TYPE_MOVE_FLAG_AT`, `TYPE_MOVE_STAFF_MIN`), then main's `STANDBY_*`. |
| `autobuild/FINDINGS.md` | Both sides. TS10A-F6 stands in main's closed form; TADL-F3, which both sides had at different places, stands once, where main has it. |
| `autobuild/kpi.json` | Main's file (rule 5). No KPI was measured again. |
| `docs/API.md` | Written by hand, no generator: both rows of the error table. |
| `docs/DECISIONS.md` | Both sides, both conflicts; a section "Track TS10B: merge of main" at the end. |
| `docs/KPI_LOG.md` | Both sides; the K6 row of TADL, which both had, stands once. |
| `docs/acceptance/suites.json` | Main's file (rule 8). TS10B has no suite of its own in it, so none was run again. |
| `packages/api-contract/openapi/v1.json` | `pnpm api:openapi` on the merged contract. Against main it only adds lines (239). |
| `packages/api-contract/src/errors.ts` | All codes, schemas and types: main's `NETWORK_NOT_ALLOWED`, `TENANT_MOVING`, `SERVICE_UNAVAILABLE`, then our `RECORD_TYPE_MOVING`. |
| `packages/api-contract/test/contract.test.ts` | The four statuses of both sides. |
| `packages/db/src/tenant-db.ts` | Main's file; only the text of the lock's key comes from `tenant-lock.ts` (below). |
| `packages/db/test/restore/functions.test.ts` | Our list, taken from the rule. Main's sort of `ai_messages` before its parent is left out: the rule refuses both tables, so the swap names neither. |
| `packages/server/src/app.ts` | `onError`: `TENANT_BUSY`, hosting refusal, `RECORD_TYPE_MOVING`, then report, then 503 or 500. |
| `packages/server/src/middleware/errors.ts` | Main's `retryResponse` and `retryError` now also carry `RECORD_TYPE_MOVING` (they take the data, not only the seconds). `retryAfterOf` (main's name, used by the staff API too) replaces our `retryAfterOfBusy` and knows three codes, each only with its own status. `reportable` stays here. |
| `packages/server/src/middleware/rpc.ts` | Main's `authorizeProcedure` and both mappings; main's second copy of `reportable` is gone. |
| `packages/server/src/portal/app.ts` | As `app.ts`. |
| `packages/server/src/portal/rpc.ts` | As `middleware/rpc.ts`. |
| `tools/contract-frozen.json` | `pnpm contract:record`. |

## Error answers after the merge (client and portal API)

| Code | Status | Retry-After | Reported |
|---|---|---|---|
| `TENANT_BUSY` | 429 | from the error | no |
| `TENANT_MOVING` | 503 | 30 | no |
| `RECORD_TYPE_MOVING` | 503 | 5 | no |
| `SERVICE_UNAVAILABLE` | 503 | 60 | yes, once, as the driver's error |

The staff API does not map `RECORD_TYPE_MOVING`: no staff code writes records through the store. The job runner keeps our rule: again after the seconds of the error, no attempt used.

## The transaction prologue (`packages/db/src/tenant-db.ts`)

It is main's, unchanged in order and count. A write of an app role sends three statements:

1. `app.tenant_id` and the time limits;
2. `select hosting.enter($1, $2, true), pg_advisory_xact_lock_shared(<key>)`;
3. the storage state, in a statement of its own, so it sees what was committed during the wait.

A read, and the migrator, go main's other way, which this merge did not touch. The only change is that `<key>` is `recordsLockKey(1)` of `tenant-lock.ts`; the SQL text is the same as before. No statement and no round trip was added. By reading, not by a test of its own: `hosting.enter` comes before the records lock and a fence asks for the exclusive lock only after both, so I see no lock cycle between the two. The first write of a tenant inserts its row in `hosting.tenants`, and another first write waits for it before it holds the records lock.

## Conflicts git did not see

- **Repaired: restore.** `tenant.country_pack_entities` (1420, T14K) is of kind `restore`, but the app roles hold no `DELETE` there. So `tenant_fn.rule_of_restore` (3811, 3812) answered `refuse` and the restore functions `invalid_table`. `rule.test.ts` and `placements.test.ts` failed on it. New migration `packages/db/migrations/tenant/3813_restore_rule_country_packs.sql`: the function of 3812 with this one name more in point 3. The table joins `NEEDED` in `rule.test.ts`; no expectation was loosened. **This touches the restore functions, so the independent review must look at 3813.**
- Main's other new tenant tables need nothing: `import_schedules` is replaced because erp_admin may write it; `network_policy`, `ai_conversations`, `ai_messages`, `inbox_widget_sessions` and `inbox_wa_templates` are of kind `keep`.
- `JobContext.remainingMs` (ours) was missing in 13 test files that build a job context by hand; added.
- Record writers in main's changes, read for swallowed errors: `records.importCsv` and the import job (`rowErrors` throws on what it does not know), `inbox/ingest.ts`, `inbox/media.ts`, `inbox/outbound.ts`, `inbox/send/job.ts`. All hand `RECORD_TYPE_MOVING` on. The website chat, the Meta and WhatsApp hooks, scheduled imports and country packs write no records themselves. `mirrorAiState` still swallows it, as TS10BS02 decided.
- Offline queue (`packages/runtime/src/offline/classify.ts`): a 503 with any code is sent again, so a queued write is not lost.
- Main names no record table in new product code outside the places the check `record-tables` allows, and has no copy of the lock or retry code moved into `tenant-lock.ts`. `packages/db/src/logs-switch.ts` has a `commitRetrying` of its own, for the logs; left alone.

## Documents: nothing lost

Every line of both parents was compared, with its count, against the merged file. `docs/DECISIONS.md` and `docs/KPI_LOG.md`: no line missing from either side. `autobuild/FINDINGS.md`: one line of ours missing, the open form of TS10A-F6, which main's line holds in full with its closing words added.

## Frozen contracts

Both sides changed one frozen file, `docs/contracts/tenancy.md`; its merge line (sha256 a7575f2f…) is in `docs/DECISIONS.md`. Every other frozen file is main's version.

## Commands

| Command | Result |
|---|---|
| `pnpm install` | ok, lockfile up to date |
| `pnpm db:setup`; `pnpm db:migrate`, also `--target test` | ok; 21 files, then 3813 |
| `node tools/verify.mjs --only typecheck` | ok, 43 of 43 |
| `node tools/verify.mjs --only lint` | ok (warnings only) |
| `node tools/verify.mjs --only check` | ok, every check, `frozen` included |
| `pnpm test packages/db packages/jobs packages/api-contract packages/records packages/server/test/isolation` | exit 0: 331 files and 9,800 tests passed, 2 files and 7 tests skipped |
| `pnpm test` on `packages/server/test/` request-path, records-moving, portal, limits, front-door, procedures, inbox, ai, and `packages/server-admin/test/` restore, gate, hosting-refusal | exit 0: 206 files, 2,839 tests passed |
| `pnpm test:contract` (the whole suite, 2,468 s) | **exit 1**: 1,800 files and 72,512 tests passed; 4 files failed, all on a time limit (below) |

An earlier `pnpm test:contract` was stopped by the time limit of the background command and gives no result; for about a minute another test run stood beside it.

## The four files over a time limit in `pnpm test:contract`

| File | What ran out | Alone afterwards |
|---|---|---|
| `packages/db/test/contract/sql-isolation.test.ts` | two cases, 5 s; known (TADF-15-1, TADL-F3) | passes |
| `tools/db/prune-test-tenants.test.ts` | cutoff case (d), 120 s; known (T15J, TADT, TS6A-F8) | passes |
| `packages/db/test/storage-default.test.ts` | the closing hook that drops its databases, 10 s; its 4 tests passed; not seen before in the findings | passes |
| `packages/server/test/inbox/send/window.test.ts` | "through the job", 5 s | **failed alone once too** (5,005 ms), passed in the middleware run |

`window.test.ts` is main's test and works at its limit. With a longer limit, for the measurement only, it passed every time: main alone 4.4, 4.6 and 6.1 s, the merged tree beside it 5.2, 5.2 and 5.7 s. Both used a database with our migrations, so the trigger of 3302 was also measured by itself, switched off and on in the local `erp_test`: medians of five runs 4.4 and 4.5 s. So the trigger shows no measurable cost; a small cost of the merged code cannot be excluded from three runs. No limit was raised; a line is in `autobuild/FINDINGS.md`. **It can turn `pnpm verify` red.**

The trigger is enabled again on `tenant.records_v2` and all its partitions.

## Not done

The full `pnpm verify`, the browser suites, `pnpm test:split` and the KPIs were not run. The review `autobuild/reports/TS10BmergemainA.review.md` is not written yet, so `node tools/checks/frozen.mjs --reviewed` was not run; it also needs the merge commit.
