No changes needed.

Nothing under `packages/` (or anywhere else) was changed by this review, so by the brief no second full `pnpm verify` was run and there is
no `Verify:` line of the reviewer; the full run is the builder's (exit 0 in 2756 s, as its report says; not repeated here).

## What was checked

- **The diff of `packages/records/test/owner/callers.test.ts`, line by line.** Two added entries, in the order of the list, and the
  comment above it. No scan, pattern, assertion, title or other entry changed.
- **`4640_shared_screens.sql` is right in the register.** It declares `owner_id` in `tenant.shared_screens` and indexes it; it touches no
  table of records.
- **`packages/server/src/share/store.ts` is right in the register.** Every `owner_id` in it was read: one insert into
  `tenant.shared_screens`, one column list that is selected, and the four comparisons. The updates seen with them do not set it. No
  record's owner is written.
- **The four comparisons** (`FIRST`, `COUNT_DAY`, `listShares`, `revokeShare`) are the only statements changed. Parameters, their order,
  the casts and the tenant condition are as before. `owner_id` is `not null`, so `mine` stays true or false.
- **The plan.** `explain` of both orders, on a temporary table with the columns and index `listShares` uses, gave the same plan with the
  same index condition.
- **Scope.** Under `packages/` only the two files the brief owns changed. No frozen contract file changed, no file was copied. The line
  in `docs/DECISIONS.md` is the brief's and stands under `## Final build, track TAS5`.

## What was run

- `pnpm test packages/records/test/owner`: 7 files, 252 tests passed.
- `pnpm test packages/server/test/share`: 12 files, 269 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## Not of this step

The builder's first full run failed in `packages/server/test/isolation/experiments.test.ts` (TAB1 attack 6). The code supports its
explanation: `placesOf` lists the tables first and then queries each one, and passes over only a refused right, so a temporary queue
schema dropped in between fails the test. The failure was not reproduced here. It can fail another run; the fix belongs to track TAB1.
