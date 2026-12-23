STATUS: DONE

Verify: exit 0 in 1598 s

This was the fourth full run; the first three were red. See "The four full runs".

Built: the table `tenant.voice_recordings` (migration 4620, restore kind `keep`), the setting "Keep voice recordings" of module `assistant` (off; only the workspace itself can set it) and the replay hook `voice.keep_recordings.off`, which switches it off in every tenant restore. Nothing writes to the table yet.

**The setting's key is `voice.keep_recordings`, not `voice.keepRecordings`** (first point under Deviations).

## Done when

- **`pnpm db:migrate` twice.** The first run on this machine: `applied tenant/4620_voice_recordings.sql to erp_dev`, `ok, 1 file(s) applied`, exit 0. The second: `migrate: ok, 0 file(s) applied`, exit 0.
- **`pnpm test packages/db/test/voice-recordings-table.test.ts packages/db/test/tenant-tables.test.ts`**: 2 files, 23 tests passed. Covers the columns, the checks (0 and 600 seconds pass, -1 and 601 do not; 35 characters pass, 36 do not), the default of 30 days, `DELETE` for both app roles, tenant B's row (not read, changed, deleted or added to, and no row moved to B), both indexes by `explain` without a sort, and the kind `keep`. Also green with `pnpm test:split`.
- **`pnpm test:contract` on `client-role` and `rls-catalog`**: 2 files, 27 tests passed. No file under `test/contract` changed.
- **`pnpm test packages/server/test/settings-module packages/server/test/voice/settings.test.ts packages/i18n`**: 6 files, 44 tests passed. Off by default; an administrator's `true` set through the API and read back with `moduleSettingsFor`; five values that are no boolean refused (422); a member without the right refused (403); a staff preset refused through the staff API (`scope_not_allowed`, a named preset and a plan's); a preset row written straight into the database ignored; workspace B never sees A's value.
- **`pnpm test packages/server-admin/test/restore/voice.test.ts packages/server-admin/test/restore/swap.test.ts`**: 2 files, 19 tests passed. A real restore: the restored `true` at version 3 ends `false` at version 4, A's other settings equal the restore point, B's rows keep their `xmin`. The hook alone: `false`, a reset value and a missing row stay as they are; the same key in another module and another key of this module are untouched.
- **`pnpm kpi:k1 --gate`**: exit 0 in 223 s (limit 240): `0 leaks (2514 cases, 0 failed; tenant tables covered 97 of 97 …)`. It ran before the last change to one test file, `voice-recordings-table.test.ts`, which K1 does not run.
- **Verify**: the line at the top. 1,579 test files passed and 26 skipped, 62,312 tests passed and 48 skipped. No code or test changed after it.

## The four full runs

1. Exit 1 in 1,734 s: my own new test of the two indexes. It relied on the planner's default statistics and broke once autovacuum had analysed the empty table. The test now gathers its own statistics; it passed 8 times in a row with the table vacuumed or analysed in between.
2. Exit 1 in 1,863 s: `packages/db/test/contract/sql-isolation.test.ts`, two cases over their 5 s limit; no leak reported. Known: TADF-15-1 and TADL-F3 in `autobuild/FINDINGS.md`.
3. Exit 1 in 1,717 s: `tools/kpi/test/kpi.test.ts`, "runSuite", its hook over 10 s. Known: TADT-TADTS05-5.
4. Exit 0 in 1,598 s.

Between 3 and 4 I changed no file. I dropped and rebuilt the local test databases (`erp_test` had grown to about 600 MB; `erp_dev` was left alone), as T15VS08 did for the same hook timeout. The cases of `sql-isolation` run alone then took 2.8 to 3.2 s; before they took 3.2 to over 5 s. That file reads every tenant table, so each new table adds about 1 % to it: it stays close to its limit.

Deviations:
- **The key.** The settings registry (`KEY_PATTERN`) and the check of `tenant.module_settings` in the applied migration 3790 refuse capital letters, so `voice.keepRecordings` cannot be declared or stored. The key is `voice.keep_recordings`; the constant `VOICE_KEEP_RECORDINGS` and the labels `assistant:voice.keepRecordings` and `…Help` keep their names. Decision line.
- **The hook is also registered in `tools/tenant-restore/cli.ts`**, outside "Owns". `pnpm tenant:restore` finishes the swaps that are too long for the worker, in its own process and without registering the job. Without this, the restore of a large workspace would have switched keeping on again. A case in `tools/tenant-restore/test/cli.test.ts` proves it on `resume`.
- **A new subpath `./voice/settings` in `packages/server/package.json`**, used by the hook. Importing `@erp/server` loaded the whole server, Stripe's library included, into that command. The two constants are exported from `packages/server/src/index.ts` as well, as the brief asks.
- **Two existing tests outside "Owns" follow the new entries**: `packages/db/test/tenant-tables.test.ts` counts the `keep` tables (38 to 39, and 36 to 37), and `packages/server/test/settings-module/registry.test.ts` lists what `modules.ts` imports and now checks the voice file's imports too.
- **Only `value` and `version` change in the hook**; `updated_at` and `updated_by` stay the restore point's. A reset value already means off and is left alone.

Skipped: none.

UI deferred: the switch "Keep voice recordings" in the workspace settings, for administrators, with its help text. It calls `settings.module.get` and `settings.module.set` with module `assistant`, key `voice.keep_recordings`.

Existing code (rule 14): nothing generic in this step, so nothing was searched or copied.

For the chain session:
- **TAS3S05's brief names the key `voice.keepRecordings`** in its text and in `moduleSettingsFor(ctx).value('assistant', 'voice.keepRecordings')`. That call would fail; it must use `ASSISTANT_MODULE` and `VOICE_KEEP_RECORDINGS`. `autobuild/SPEC.md` Q46.77 and `docs/design/part-46.md` have the old spelling too.
- **TAS8 also adds a top-level `"assistant"` to `packages/i18n/locales/en.json`.** Two such keys merge without a conflict and the last one silently wins. The second track to land joins both into one object, runs `pnpm i18n:test-language`, and keeps `'assistant'` once in the list of `packages/i18n/test/i18n.test.ts`.
- If a settings module named `assistant` exists when the branches meet, both lists go into one `defineModule('assistant', [...])`.
- Another track that adds a `keep` table changes the same two counts in `tenant-tables.test.ts`; after a merge they must be added up.
