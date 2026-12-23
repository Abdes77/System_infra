No changes needed.

This is the second review. The first one had edited `autobuild/steps/TAS3S05.md`, a file reviewers must not touch; the orchestrator restored it. When this review began, the first review's report was gone and the working tree held no other change of it, so the whole step was reviewed again. The brief was not edited this time; what it needs is the first note under "For the chain session".

No product code, test or document was changed, so the full `pnpm verify` was not run again (the brief asks for it only after a change of product code). The builder's log ends with `VERIFY-END exit 0 in 1598 s`. No frozen contract file is in the step's diff.

## Run by the reviewer

- `pnpm db:migrate` twice: each `ok, 0 file(s) applied` (the builder had already applied 4620 on this machine).
- `pnpm test` on `voice-recordings-table`, `tenant-tables`, `settings-module`, `voice/settings` and `packages/i18n`: 8 files, 67 tests passed.
- `pnpm test:contract` on `client-role` and `rls-catalog`: 2 files, 27 tests passed.
- `pnpm test` on `restore/voice`, `restore/swap` and `tools/tenant-restore`: 4 files, 45 tests passed.
- `pnpm kpi:k1 --gate`: exit 0 in 229 s (limit 240): 0 leaks, 2514 cases, 97 of 97 tenant tables covered.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. Typecheck took 0.4 s, so it was most likely answered from the build cache.

## Checked

- **The table.** `tenant_id` comes first in the primary key and in both indexes; `tenant_fn.protect` is called; both app roles keep `DELETE`, and the extras list says so. Columns, checks and defaults are those of the brief, and the Drizzle schema says the same as the SQL. Nothing existing is altered.
- **The restore kind.** `keep`, with its reason beside the entry and in `docs/DECISIONS.md`. It also fits the rule of `docs/HOWTO.md` for personal data an erasure removes.
- **The hook.** One `update`, limited by tenant, module and key, in the swap's own transaction and after the rows are loaded. The tests hold another key of the module, the same key of another module, and a second tenant's rows (by `xmin`). A reset value has `value` null, so the condition skips it; it means off.
- **Every process that swaps.** Outside tests, the restore engine's `advanceRun` is called in two places only: the staff job and `pnpm tenant:restore`. Both register the hook. The builder's addition to `tools/tenant-restore/cli.ts` is outside "Owns" but needed: without it a large workspace's restore would switch keeping on again. Its test proves it on `resume`.
- **The setting.** Off by default and for the workspace only. A staff preset is refused by the staff API, and one written straight into the database is ignored when the value is read. Values are cached for one request only, so none outlives a restore.
- **The key `voice.keep_recordings`.** The deviation is right: `KEY_PATTERN` of the registry and the check in migration 3790 both refuse capital letters.
- **Tests.** They assert real behaviour. The two changed counts in `tenant-tables.test.ts` and the longer import list in `registry.test.ts` follow the new entries; nothing was loosened.
- **Duplicates, scope, licences.** No second implementation of anything, nothing of TAS3S05 built early, no copied file.

## For the chain session

- **`autobuild/steps/TAS3S05.md` still names the key `voice.keepRecordings`** (lines 5 and 26). The call it gives, `moduleSettingsFor(ctx).value('assistant', 'voice.keepRecordings')`, names a setting that does not exist. TAS3S05 must use `ASSISTANT_MODULE` and `VOICE_KEEP_RECORDINGS` of `packages/server/src/voice/settings.ts`. Only the orchestrator's side may correct the brief. `autobuild/SPEC.md` Q46.77 and `docs/design/part-46.md` line 429 have the old spelling too; the decision line of TAS3S02 records the difference.
- K1 took 229 s here and 223 s for the builder, against 240 s. TAS3S05 adds isolation cases, so it may come close to the limit.
- The builder's notes on the shared `"assistant"` object in `en.json` and on the two `keep` counts after a merge still hold.
