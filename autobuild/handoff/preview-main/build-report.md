STATUS: DONE

# Preview repair for main (22 December 2026)

A preview now reads, writes and exports records only with the previewer's published roles, record types and fields. The exploit is closed for `1`, `live` and previews as roles, on both configuration storages.

## What changed

- `packages/config/src/server/loader.ts` (`loadAccess`): the schema, the policy and the user attributes always come from the published version, as for a request without the header. The policy is `readOnlyPolicy` unless the preview is `live`. The draft supplies only what is drawn.
- `packages/config/src/resolve.ts` (new internal `resolvePreview`; `resolveConfig` gives what it gave): pages, navigation, home page and `heldRoleIds` come from the preview stack. `recordTypes`, `roles` and `grants` come from the published version within the live rights. Views come from the preview stack, kept only when those record types cover them. `full` and `pages` previews share this path.
- Preview as roles: `readOnlyPolicy(intersectPolicies(<own published policy>, <those roles as published>))`. A role only the draft has allows nothing: viewed alone it shows its pages and no record, and beside a published role it adds nothing.
- `packages/server/src/context.ts`: the configuration version of a preview is the published one, because its schema and policy are of that version.
- Code comments that became untrue (`device/mode.ts`, `print/outputs.ts`, `procedures/{offline,records-unique,workflows}.ts`).
- Docs: `docs/contracts/configuration.md` §8.3 and its Deviations entry, `docs/THREAT_MODEL.md` (one new row, one phrase corrected), `docs/HUMAN_TODO.md` 11.PREVIEW-1, sentences of `docs/ARCHITECTURE.md` that became untrue, `docs/DECISIONS.md`, `tools/contract-frozen.json`.
- New frozen test `packages/server/test/contract/preview-rights.test.ts`: 7 cases on storage 1 and 7 on storage 2.

## Other readers of the preview headers

- The record procedures, CSV import and export, `print.preview`, `print.emailPreview`, `ai.ask` and `formulas` use the request's schema, policy and store, so the change in `loadAccess` covers them.
- Already published only, or refused in a preview: `workflows.*`, `records-unique`, `formulas.check` (rights), `print.render`, `reports.export`, offline settings. `device` answers `memory`.
- The portal and the jobs never read the headers.
- `members.invite`, `members.setRoles` and `offline.settingsSet` take known roles from `config.roles`, now the published ones, so a preview cannot assign a role only the draft has.
- `builder.draftGet` still gives the draft to those with the builder grants, as before.

## Proof (run in the worktree with PGPORT=5433)

| Check | Result |
|---|---|
| New contract test with the source change removed (reverse patch, then restored) | 14 of 14 fail; for example `records.list`, `get`, `totals` and `exportCsv` on a forbidden type answer 200 with `1` |
| New contract test with the change | 14 passed |
| All vitest paths the task lists, plus `request-path`, `device`, `offline` and `formulas-with-features` | 140 files passed, 1 skipped; 2,243 tests passed, 3 skipped, 0 failed |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| `pnpm check` | exit 0 |
| `pnpm test:e2e e2e/builder-preview.spec.ts e2e/builder-schema.spec.ts`, specs unchanged | 4 passed, exit 0; no draft-schema exception was needed |

After those runs only one comment in `procedures/workflows.ts` was re-wrapped. The frozen check, the contract test and `workflows/preview-guard.test.ts` were run again and pass (17 tests).

## Existing tests changed

Each has a DECISIONS line saying what it expected. None was deleted.

- `permissions/preview-stack`, `preview-roles`, `preview-views`, `published-grants` (helpers added to `permissions/support.ts`)
- `procedures/config`, `procedures/builder`
- `workflows/check-procedure`, `workflows/permissions`
- `isolation/cross-cutting`
- `packages/config/test/loader/loader.test.ts`

Several used "the draft's role or field works" as their sign that a preview was in effect; that sign is now a page of the draft. Case 6 of `workflows/permissions` lost that control and has only an admin read as control.

## Deviations

1. **Review file name, action needed.** The task named `autobuild/merge-checks/preview-main.review.md`. The `frozen` check accepts only `autobuild/reports/<letters and digits>.review.md`, so both CONTRACT lines name `autobuild/reports/previewmain.review.md`. The independent review must be saved under that name and must name both frozen files, or `frozen.mjs --reviewed` fails on the pull request. `autobuild/reports` does exist on main.
2. **Previews as roles narrow the resolved configuration too.** `recordTypes`, `views` and `grants` are cut to what the previewer and the roles both have, also in the `pages` preview. Before, they were those of the roles alone, wider than the store of the request.
3. **Local database server on port 5433 changed, not part of the patch.** Its databases were created as SQL_ASCII, which made 6 tests in `print/build` and `procedures/reports` fail with and without this change (`collation "und-x-icu" ... does not exist`). I renamed the old databases to `old_ascii_*` (nothing dropped), made a UTF8 `template1` like the one on 5432, and ran `pnpm db:setup`. After a machine restart I started this server again. Port 5432 was not touched; it was down after the restart.
4. `docs/ARCHITECTURE.md` was corrected where it described the old behaviour, although the task did not list it.

## Not checked

- The full `pnpm verify`, as told, and the other browser and accessibility suites.
- No browser test covers a draft page in a `full` preview whose block names a type or field only the draft has. It takes the path the `pages` preview already had; the API answers are tested.
- No test of its own for a draft that changes a default, number pattern, formula, record rule or table column of a field. They are closed because the store gets the published schema, which `loader.test.ts` asserts equal.
- The independent review that `CLAUDE.md` requires for a permission change is still to be done.
