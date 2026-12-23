No changes needed.

Nothing in the working tree was changed, so the full `pnpm verify` was not run again.

Checked, by reading the code:

- The 11 new entries of `MOVE_POLICIES` against migrations 3001, 3301, 1215, 1320, 3610, 3611 and `import_schedules`,
  and against their writers:
  - `ai_conversations`: insert and append set `updated_at`, `closeConversation` sets only `closed_at`; both are in
    `since`. `ai_messages`: `writeMessages` is the only writer, always in the transaction that inserts or updates the
    conversation; there is no update of a message.
  - `inbox_widget_sessions`: one insert and five updates. Only the drop of a failed upload sets no time, and the row
    before that change matches `open` on the target, so `catchUpAppend` reads it again. `profile` is only written by the
    insert; nothing writes `identity_id` or `conversation_id`.
  - `record_type_placements`, `record_type_columns`: the transition triggers let the migrator insert, and the engine
    writes in replica mode. `record_type_move_dirty` declares its identity column.
- Group 1's entries against the new writers: every update of `inbox_messages` and `inbox_threads` in
  `packages/server/src/inbox` sets `updated_at`; `connector_calls` is only inserted, with an id made right before the
  write; `file_objects` rows of the new writers start `uploading` or `scanning`; the texts for `imports` and
  `import_chunks` fit `imports/start.ts`, `records-import-sweep.ts` and the schedules (6 manual runs an hour).
  The miss of `detachGone` on `inbox_identities` is real, is described in the step report, and is repaired by the
  verification.
- `pageRows: 100` of `inbox_wa_templates` in `tenant-tables.ts` is read only by the restore stage, which skips `keep`
  tables; the export has its own option of that name.
- The subpath: `index.ts` exports the engine's entry points and no pool or writable-transaction function. The rule
  `db-copy-only-tools` covers `apps/**` and `packages/*/src/**`, by name and by path, each with a fixture that breaks it.
- Tests: the only lines removed are the end of an SQL text that was extended and a constant that moved up; no assertion
  was removed or weakened. `hosting.tenants` and `meta.generated_migrations` have their planted source rows.
- `docs/DECISIONS.md`: all 24 `DECISIONS:` lines of the reports and the 8 lines of point 7 are in the section of the
  track.
- No copied file, no secret, no frozen contract file changed.

Checked, by running:

- `pnpm db:setup && pnpm db:migrate`, twice in a row: exit 0, 0 files applied.
- `pnpm test packages/db/test/copy packages/db/test/write-path packages/server/test/hosting/move-notice.test.ts`:
  13 files, 234 tests passed.
- `pnpm check`: ok, 229 fixtures of 37 checks.
- No `[v]itest` process is left.
