STATUS: DONE

# TINB4: third merge of main (13d894911d), conflicts resolved, database tests owed

HEAD ffe2278ad3 with `git merge --no-commit --no-ff origin/main` (13d894911d; merge base 3e7bada168). Staged, not
committed. "Done" means: the merge is resolved and everything that needs no database is green. No test has run
on it; the list is under "Tests owed".

## Conflicts

| File | Decided, and why |
|---|---|
| `packages/config/src/feature-keys.ts`, `packages/config/src/features.ts` | Main's `assistant.share` first, `inbox.ai.leads` last and off: 110 keys |
| `packages/api-contract/test/contract.test.ts` | The same order in the title and in the list |
| `packages/db/test/tenant-tables.test.ts` | Counted in the joined `tenant-tables.ts`: 67 restore, 75 keep, 9 transient, 7 guard, 2 counter. 70 of the keep tables are not named by the two cases before |
| `packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json` | Main's five card labels, then our `map` |
| `packages/i18n/locales/ar-XB.json` | Written by `pnpm i18n:test-language`; both languages have the same 4,684 keys |
| `packages/server/test/inbox/ingest.test.ts` | Both: main's hook that puts back what the file changes, and our `LEAD_STATUS` |
| `packages/server/test/inbox/support.ts` | Both sides had given `settings` of `metaChannel` a type; main's is kept, and our import of `JsonObject`, which nothing else uses, is gone |
| `docs/OPEN_QUESTIONS.md` | Main's list with our C36-1 beside main's new C46-1: ninety-eight |
| `docs/DECISIONS.md` | Both sides at both places, ours first; one new line at the end for this merge |
| `autobuild/kpi.json` | Main's, unchanged; a later run writes it anew |

## Changed by both sides without a conflict

41 files were changed by both sides. For each of them every line was counted in the merge base, in both sides
and in the merge: the merge is the exact union, but for the conflicts above. The code and test files among them were also
read side by side: `db/src/contract.ts`, `schema/tenant.ts`, `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`,
`export-columns.ts`, `assistant/names.ts` and `rules/types.ts`, `notifications/kinds.ts` with its texts,
`isolation-inputs/types.ts`, `isolation/world.ts`, `jobs/accounts.test.ts`, `limits/beyond.test.ts`,
`billing-stage/matrix.test.ts`, `calendars-flow.test.ts`, and the inbox tests. They add different things. The documents
(`ARCHITECTURE`, `HOWTO`, `RUNBOOK`, `KPI_LOG`, `FINDINGS`) were only counted.

- `packages/server/src/inbox` and `packages/server/src/schedule` are as in HEAD: main changed nothing there. Outside them
  main changed `routes/inbox-hooks.ts` (a part of another region's tenant is dropped), which this track does not touch.
- Migrations: none of 3630 to 3638 and 3734 is in main. Main's only new tenant migration is 4640.
- `pnpm contract:record`: nothing to record; `tools/contract-frozen.json` is main's.
- `packages/api-contract/openapi/v1.json` made anew by `tools/api/openapi.mjs`: the same bytes.

## What main newly asks

| Asked | State |
|---|---|
| A rule row for each procedure | Our nine rows stand; `inbox.leads.merge` and `inbox.leads.suggestions.accept` are `never`, with their own test |
| New check `region-sweeps` | Green: this track walks no tenants or databases itself |
| Job accounts, new value `settles` | `inbox.leads.assess` stays `drops`; main's closed list of settling jobs does not name it |
| Restore and export lists | Our three tables are in both, beside main's `shared_screens` and `shared_screen_opens` |
| Test files that share a worker (`vitest.config.ts`) | The configuration was asked for every test file of the track: the ones that change module state are isolated or start fresh. Of the shared ones two set hooks, `leads/kpi.test.ts` and `ingest.test.ts`, and both put them back |

## Repairs

None in product code. The unused import above is the only thing besides the conflicts.

## Changed test expectations

- `contract.test.ts`: both new keys, in the order of `features.ts`.
- `tenant-tables.test.ts`: 75 keep (main 74, ours 73, base 72) and 70 without the named ones (main 69, ours 68, base 67);
  67 restore as on our side. Each is the base plus what either side added.

No test was removed, skipped or loosened, no check and no limit was changed.

## What a reviewer must look at hardest

1. Isolation: `packages/server/test/isolation/world.ts`. Ours receives a second customer's message and stores an open
   suggestion; main adds four shared screens, two of them queued without their event. Do main's new comparisons
   (`platform.tenant_operations`) and both sets of sentinels hold together? Only K1 can prove it.
2. Permissions: `packages/server/src/assistant/names.ts`. Our `suggestion` and main's `share`, `block` and `screen` stand side by
   side, each read as the caller. The two merges of leads must stay `never`.
3. Hidden fields: a shared screen of main can hold a list of leads, with the fields this track adds to the lead type. It
   reads through the viewer's own store, as for every type; I read this in main's
   contract clause 5.8, did not prove it, and found no case of main's sharing tests that shares a list of leads.
4. `export-columns.ts` and `tenant-tables.ts`: all five new tables of both sides.

SHARED WITH TEVL2: no change in this merge. `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and `ReplyContext`
are as in HEAD.

## Checks

| Command | Result |
|---|---|
| `node tools/verify.mjs --only typecheck` | exit 0, 121 s |
| `pnpm lint` | exit 0 (warnings only) |
| `pnpm check` | exit 0, run again after the last change of a document |
| `pnpm contract:record` | exit 0, nothing to record |
| `node tools/api/openapi.mjs` | exit 0, no difference |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | exit 1 until the merge is committed: it looks for three merge commits of main in the history of HEAD. All three were found in `HEAD..MERGE_HEAD` (c991d0ceac, a2106c72a0, 5a31e2e80d) with the recorded hashes, so it has to be run again after the commit |

## Tests owed

First, on a free machine: `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`. Then:

1. `pnpm test packages/db/test packages/config/test packages/api-contract/test packages/i18n/test`
2. `pnpm test packages/server/test/assistant packages/server/test/notifications packages/server/test/jobs packages/server/test/limits packages/server/test/billing-stage packages/server/test/export packages/server/test/csv`
3. `pnpm test packages/server/test/inbox packages/server/test/schedule packages/server/test/procedures`
4. `pnpm test packages/server/test/isolation packages/server/test/share packages/server/test/shell packages/permissions/test`
5. `pnpm test packages/server-admin/test/restore packages/server-admin/test/lifecycle packages/records/test/history tools/seed tools/test/vitest-projects.test.ts`
6. `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`
7. After the commit: `node tools/checks/frozen.mjs --reviewed`
8. `pnpm verify`, then `pnpm test:e2e` and `pnpm test:a11y`

Deviations: `node tools/verify.mjs --only typecheck` first makes sure that the local databases exist. It found three of main's
missing on the shared cluster and ran `pnpm db:setup`, which created `erp_reg_platform`, `erp_reg_eu` and `erp_reg_na`. The order was
to touch no database. No migration ran; `db:setup` also goes over the local roles and the existing databases, `erp_test` among them,
while the other verify was running. If that run shows a failed connection or sign-in at 23:23 UTC on 29 December 2026, look here first. Lint
and check were then run without `verify.mjs`.

Skipped: every test, as ordered.
