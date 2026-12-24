# T16C · Merge of T15D's steps 8 and 9 (24 December 2026)

One merge commit, no rebase, no squash.

| Merge | Commit | First parent | Second parent |
| --- | --- | --- | --- |
| `origin/claude/final-build-t15d` | 33d9f042e486e285e9fe122880a06787c6520b95 | 7bfd13bf3fe534889a1f34bddaea68b950b3e4e2 | 20fa276b6b67eff52788416d0df3970948637f53 |

It brings T15DS08 (`packages/records/src/store/documents.ts`) and T15DS09 (`takePostingNumber`, `autoNumber.at`).

## Conflict files

- `autobuild/state.json`: ours. `autobuild/steps/T15DS09.md` to `T15DS12.md` (deleted here): not taken. The four reports of the two steps entered.
- `docs/DECISIONS.md`: both sides; T15D's lines at the end of its own section, T16C's section last.
- `packages/records/src/system.ts`: `allowsInChange` (T16CS01a) beside T15D's exports; `systemPolicy` comes from T15D's `system.mts`.
- `packages/records/src/store/computed.ts`: imports only: `writtenOnce` (ours), `system.mts` (T15D's).
- `tools/contract-frozen.json`: ours, then `pnpm contract:record`; one merge line for `docs/contracts/records.md`.

## Repair

- `packages/api-contract/openapi/v1.json` (main's generated file) did not know T15DS09's `autoNumber.at`: written again with `pnpm api:openapi` (seven lines added).
- `history: false` and T15D's new writes: `documents.ts` writes through `afterSave`, which leaves the history row out for such a type. Nothing to repair.

## Commands

Test database rebuilt before (`erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate`, exit 0).

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: **exit 1**: 84,852 passed, 62 skipped, 1 failed: `packages/db/test/feed-roles.test.ts`, "feed.expire() as erp_client keeps today and the 13 days before…",
  a lock timeout on the feed's parts, which all test files share. Alone it passes, 10 of 10. The merge changes nothing in `packages/db`; the file equals main's. Not run a second time: the
  full verify of T16CS05b, the next step, is the green run this tree still lacks.
