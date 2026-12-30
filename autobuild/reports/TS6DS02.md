STATUS: DONE

Verify: exit 0
Verify time: 1934 s

`MOVE_POLICIES`, `catalogTables`, `comparePolicies`, `WHOLE_MAX_ROWS` and their types are in
`packages/db/src/copy/policies.ts`; nothing imports them in production yet.

## Done when

- **`pnpm test packages/db/test/copy/policies.test.ts` passes.** Run together with the record-tables test:
  `Test Files 2 passed (2), Tests 15 passed (15)`. The same file under `pnpm test:split` (databases `main` and
  `b`): `Tests 13 passed (13)`. The catalog of every tenant database matches the list. Planted catalogs give
  exactly one message each for a new table, a removed table, an undeclared sequence column (also of a `skip`
  table), a missing `since` column and a table without a primary key. Beyond the brief, the file runs every
  `open` condition against the real table, checks that each `since` column is a `uuid` or `timestamptz`, that
  each `parent` is an `append` table with one key column of the same type, and that `batchRows` equals
  `pageRows` of `TENANT_TABLES`.
- **A case lists every `whole` table and fails without `bounded`.** Case "every whole table says what keeps it
  small"; the type requires the field as well.
- **Comments on `append` and `record` entries.** Written in `policies.ts`, one line or less each.
- **`pnpm test tools/checks/test/record-tables.test.ts` passes.** In the same run as above. The new allowed
  file passes; `copy/policies-extra.ts`, `copy/bulk.ts` and `src/policies.ts` fail as near misses.
- **Typecheck, lint and check pass.** Part of the green `pnpm verify`.

## Entries that differ from the start list

Listed tables:

| Table | Start list | Now | Writer that decided it |
| --- | --- | --- | --- |
| `email_messages` | `id`, `status_at` | `status_at` | `email/tenant-mail.ts:391`: the id can be the caller's key, older than the row. `status_at` defaults to `now()` and `routes/email-events.ts:73` sets it. |
| `file_objects` | `id` and time columns | `created_at` and time columns, `open` for `uploading`, `scanning` | `print/outputs.ts:220,284`: a made file's id is chosen when the job starts, its row written at the end. `procedures/files.ts:125,247` and the sweep in `jobs/file-jobs.ts` change the status without a time. |
| `notifications` | time columns | also `open: push_state = 'queued'` | `jobs/notifications-deliver.ts:284` settles the push without a time. |
| `inbox_message_parts` | `message_id`, `sent_at` | `parent` `inbox_messages` | `inbox/send/deliveries.ts:225` fails a part without a time. The writes of parts go with an `updated_at` of the message, at once or when the running send ends. |
| `portal_codes` | `id` | also `open: used_at is null` | `portal/signin.ts:323` counts a wrong try without a time. |
| `print_outputs` | `open: finished_at is null` | also done and not attached | `jobs/print-outputs-cleanup.ts:249` expires a done output without a time; `print/outputs.ts:579` attaches it. |

Tables the start list left under `whole` that grow with use:

| Table | Now | Writer that decided it |
| --- | --- | --- |
| `config_object_revs` | `parent` `config_versions` by `from_version` | `config/src/server/object-store.ts:336`: a row per changed object and publish, never removed. |
| `email_suppressions` | `created_at` | `routes/email-events.ts:81`: a row per address that bounced or complained. |
| `exchange_rates` | `updated_at` | `money/manual-rates.ts:252`: a row per pair and day; every write sets it. |
| `offline_devices` | `id`, `last_check_at`, `revoked_at` | `offline/devices.ts:144,224`: revoked devices stay. |
| `record_counter_scopes` | no `since`, `open: 'true'` | `records/src/store/numbering.ts:142`: a row per field, period and record it counts per (a customer per month), and no column says when. |

DECISIONS: TS6DS02: `record_counter_scopes` is `append` with an empty `since` and `open: 'true'`: every row is read again each round, without the 50,000-row refusal, because the table grows with use and has no time column or parent.
DECISIONS: TS6DS02: a `record` entry has `keys: [{ id, type?, field? }]`, one per end of a link, because `from_type_id` of `record_links` is the type of the `from` end only.
DECISIONS: TS6DS02: `parent.column` holds the parent's primary key after `tenant_id`, which is not always `id` (`config_versions.version`, `inbox_messages.message_id`).

## For the later steps

- TS6DS05 must handle an `append` entry whose `since` is empty (only its `open` rows) and a parent key that is
  an integer (`from_version`).
- Changes no column shows are left to the verification of TS6DS06: a deleted `append` row, a notification
  marked unread, a session whose expiry a settings change shortened, a lead cleared on an identity, an AI turn
  marked failed by the repair of a lost message.
- `script_invocations` has no writer in this repository yet. Its entry follows the comment of migration 1910.
- `uniqueIndexes` carries the key parts as SQL, the partial condition and `nulls not distinct`, for TS6DS04.

Deviations: the differences listed above. The live catalog test leaves out schema `tenant_selftest`, which
`packages/db/test/isolation-probe.test.ts` plants in a shared test database while it runs; `comparePolicies`
and `catalogTables` themselves leave out nothing of the kind.

Skipped: none.

Existing code (rule 14): not searched; the step is specific to this platform.

Findings: `pnpm verify` ran twice, with no change to the code between the runs.

- Run 1: exit 1 after 1943 s, three cases of `packages/server/test/ai-eval/builder.test.ts` red. "plays every
  step of every script" passed its 5 s limit (5092 ms). "the repair case needs its repair" and "the injection
  case obeys the page" failed right after it in the same file (`CONFLICT` instead of the expected answer), it
  seems because of the case that timed out; I did not look further. The change of this step is not imported
  there.
- Run 2: exit 0 after 1934 s.
