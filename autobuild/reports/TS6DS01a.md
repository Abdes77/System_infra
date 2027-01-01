STATUS: DONE

Verify: exit 0
Verify time: 2130 s

One full `pnpm verify` after the last change: `Test Files 1813 passed | 27 skipped (1840)`, `Tests 72699 passed |
50 skipped (72749)`; typecheck, lint and check ok inside it. No `[v]itest` process is left (count 0).

## Built

- `packages/db/src/copy/policies.ts`: the 11 entries, and new `bounded` texts for `imports` and `import_chunks`.
- `packages/db/src/copy/index.ts` and the export `./copy` (`@erp/db/copy`), with its reason in `exports.test.ts`,
  which also checks that the subpath gives out none of the writable-transaction and pool functions.
- `.dependency-cruiser.cjs`: rule `db-copy-only-tools`, with two fixtures that break it (a source of
  `packages/server` by name, `apps/worker` by path) under `tools/checks/fixtures/imports/`.
- `docs/DECISIONS.md`: 24 lines of group 1, 8 of the plan, 4 of this step.

Searched and used (rule 14): nothing to search; platform-specific code only.

## Done when

1. `pnpm db:setup && pnpm db:migrate`, twice: exit 0 and exit 0; the second printed `migrate: ok, 0 file(s) applied`.
2. `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/tenant-tables.test.ts
   packages/server/test/hosting/move-notice.test.ts`: `Test Files 14 passed (14)`, `Tests 241 passed (241)`. One case,
   a formatting fix and one comment came after that run; `catchup`, `policies` and `exports` were run again after the
   case (72 passed), and the full verify covers the final state. Before the change 7 of the 9 files of `test/copy` and
   the notice were red (`hosting.tenants has no move policy`). No assertion was removed or changed.
3. The table of point 3 is below; so is `Plan changes needed:`.
4. `docs/DECISIONS.md`, section `## Final build, track TS6D`: all 24 `DECISIONS:` lines of the reports are there.
5. Typecheck, lint, check: in the verify above (`imports ok: 4256 files`, `selftest ok: 229 fixtures of 37 checks`).

The two tracks are here (point 1): all four files exist.

## The new entries, from their writers

| Table | Entry | Writer read |
| --- | --- | --- |
| `hosting.tenants`, `meta.generated_migrations` | `skip` | 3001; `generated/{apply,replay}.ts` |
| `tenant.network_policy` | `whole` | `procedures/signin-network.ts` |
| `tenant.import_schedules` | `whole`, limited by `imports.schedules` (default 10) | `import-schedules/{store,arm,fire}.ts` |
| `tenant.inbox_wa_templates` | `whole`, `batchRows` 100 | `inbox/whatsapp/templates.ts` |
| `tenant.record_type_placements`, `_columns` | `whole` | 3301, `generated/apply.ts`; the engine writes in replica mode, so their triggers do not fire on the target |
| `tenant.record_type_move_dirty` | `whole`, `sequence: 'seq'` | none yet: the trigger file 3302 that 3301 names does not exist |
| `tenant.ai_conversations` | `append`, `since` `updated_at`, `closed_at` | `ai/conversations.ts`: the append sets the first, `closeConversation` only the second |
| `tenant.ai_messages` | `append`, `parent` | `ai/conversations.ts`: `writeMessages` is the only writer, always beside the insert or the `updated_at` update of the conversation |
| `tenant.inbox_widget_sessions` | `append`, `since` `id`, `last_seen_at`, `last_message_at`, `revoked_at`; `open` `cardinality(pending_files) > 0` | `inbox/widget/{service,connection}.ts`: only the drop of a failed upload sets no time; `profile` is written at the start only; nothing writes `identity_id` or `conversation_id` |

## Entries of group 1 against the new writers

| Table | Writer read | Result |
| --- | --- | --- |
| `tenant.imports` | `imports/start.ts`, `jobs/records-import.ts`, `records-import-sweep.ts`, `import-schedules/fire.ts` | `whole` holds; the text now names the schedules |
| `tenant.import_chunks` | the same | `whole` holds; the text now says chunks go when the import ends and a schedule starts none while its last one runs |
| `tenant.inbox_channels` | `inbox/channels/store.ts`, `signals.ts`, `routes.ts`, `email/poll.ts`, `widget/connection.ts` | holds (read in full, so writes without a time do not matter) |
| `tenant.inbox_messages` | `stage.ts`, `ingest.ts`, `outbound.ts`, `sweep.ts`, `leads.ts`, `email/poll.ts`, `send/{job,deliveries}.ts`, `ai/drafts.ts`, `ai/reply/commit.ts` | holds: every update sets `updated_at`, every insert has its default |
| `tenant.inbox_threads` | `ingest.ts`, `signals.ts`, `outbound.ts`, `handoff/{locks,opt-out}.ts`, `send/job.ts`, `ai/drafts.ts`, `ai/reply/{claim,commit}.ts` | holds, as above |
| `tenant.inbox_identities` | `ingest.ts`, `leads-resolve.ts`, `handoff/opt-out.ts` | holds: `channel_kind` is written with `last_seen_at`. See Findings |
| `tenant.integration_connections` | `connectors/store.ts`, `connectors/oauth/store.ts` | holds (read in full) |
| `tenant.connector_calls` | `connectors/call.ts`, `jobs/workflows-cleanup.ts` | holds: inserted once, never updated |
| `tenant.file_objects` | `files/{complete,system-file}.ts`, `inbox/widget/service.ts`, `procedures/files.ts`, `adapters/files.ts`, `print/outputs.ts`, `jobs/{file-jobs,print-outputs-cleanup}.ts`, `records/src/store/attachments.ts` | holds: the new writers insert `uploading` or `scanning` (both `open`), or move a file out of `uploading` |

## Database ids (point 6)

The scratch databases are copies of the migrated template, so both hold the own id `main`, and their environment
names them `main`: `hosting.enter` accepts the writes. A new case in `catchup.test.ts` shows it (own id `main`, hosting
row `active` made by the first write on the source, none on the target). Nothing in `kit.ts` had to change.

Deviations:
- `packages/db/src/tenant-tables.ts` (outside "Owns"): `pageRows: 100` for `inbox_wa_templates`. The case "a table with
  big rows has the page size of its restore as its batch size" requires it; a restore keeps that table, so the value
  has no effect there.
- `tools/checks/fixtures/imports/db-copy-{server,app}` (outside "Owns"): the proof that the new rule fails.

Findings:
- `tenant.inbox_identities`, not new: when a lead was deleted, `detachGone` clears `lead_id` on all its identities and
  keys without a time. A round misses this for identities that did not just write; the verification repairs it.
- `tenant.imports`: ten hourly schedules make 7,200 rows in 30 days. Only a much higher `imports.schedules` (about 70),
  or all ten also started by hand six times an hour for 30 days, passes 50,000 rows; the preflight then refuses with
  `whole_too_large`.

Skipped: none.

Plan changes needed: none.
