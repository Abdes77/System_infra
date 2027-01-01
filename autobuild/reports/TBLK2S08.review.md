# TBLK2S08 · review

Two problems repaired: the red test of TBLK2S06 in the full run on GitHub (review try 2), and one false sentence in a comment of this step (try 1).

## Try 2: the red run on GitHub (53058442487, tests 5)

Failed: `packages/server-admin/test/module-views/views.test.ts` > "plans.all beside plans.list > the same plans in the same order, with pages of every length".

2. **Serious, a real fault of TBLK2S06 that the test found rightly.** `plans.list` sorts by `p.sort, p.key` in the database, the key by its default collation; `views.plans.all` sorted the key in code by code units. Where the database has the collation of a language, as on GitHub, plans that share a `sort` stood in another order.
   - Reproduced before the repair on a throw-away cluster with the default collation ICU `en`: the old code failed in this one test of the two `module-views` folders (1 failed, 233 passed). The cluster `main` was not touched.
   - `packages/server-admin/src/procedures/views/plans.ts`: the view is made by `staffSqlView` now, so the database sorts and also compares the place of the cursor. A plan added or removed between two pages, also the one the cursor names, moves no other. `plans.list`, the expectation of the test and its seed are unchanged.
   - `packages/server/src/module-views/sql.ts`: `sqlView` takes an `order` of its own, as `listView` does: whole numbers, then the id. A changed cursor is `invalid_cursor` and never reaches the statement. `list.ts`: a comment says when `listView` is the wrong maker.
   - Tests: `packages/server-admin/test/module-views/collation.test.ts` (new) makes its own database with the collation ICU `en`, so it no longer depends on the machine: pages of every length, plans added and removed between pages, changed cursors, `tenants.all` by name both ways and with a customer renamed between pages. With the old view its three cases of `plans.all` fail on this machine. `packages/server/test/module-views/sql.test.ts`: four cases for `order`. Helpers: an optional language in `packages/db/test/dated/scratch.ts` and `test/module-views/support.ts`.

The other views of the track, looked through for the same trap; nothing else differs:

| View | Order | Result |
| --- | --- | --- |
| `tenants.all` | `lower(t.name)`, id, or the time; twin the same | both by the database, and the cursor is compared by the same expression and collation; now tested |
| `roles.all` | key | `config.resolved` sorts it in code too, by code units (`packages/config/src/resolve.ts`) |
| `members.all`, `members.invitations` | times, then id; name and email in code | the twin sorts by time alone; no text is sorted by the database |
| `people.all` | as `people.list` | the same function, sorted in code |
| `audit.entries` | time, then a UUID | no text |
| `inbox.leads` | the record store | names `und-x-icu` itself |
| text columns of `sqlView` | `collate "und-x-icu"`; money `"C"` | named in the order and in the cursor's comparison alike |
| a text id, or a column's own `order`, in `sqlView` | the collation of the database | order and comparison have the same one, so pages are right |

After the repair `packages/server/test/module-views`, `packages/server-admin/test/module-views` and `test/plans` passed whole (286 tests) on a throw-away cluster with libc `en_US.UTF-8` and on one with ICU `en`.

## Try 1: found and changed

1. **Minor, a false promise in the documentation of `useRows`** (`packages/blocks/src/rows.ts`). It said that a sort by a column the source "cannot sort by" is left out for both sources. That holds for a view only. For records the hook leaves out what `knownSort` leaves out, as the brief asks; a sort by a field whose type has no order (`multiChoice`, for example) is sent, and the record store refuses it (`not_sortable`, `packages/records/src/store/list.ts`). The blocks of TBLK5 and TBLK6 would have relied on it. The comment now says what happens and to offer only columns with `sort`. The behaviour is as the brief says and is not changed, so there is no new test.

## Frozen contract, independent review

Changed frozen file: `packages/blocks/test/contract/define.test.ts`

- Only cases were added: 35 lines added, 0 removed (`git diff --numstat`): one type import and one `describe` with two cases (list, one). No case of before is touched.
- The clause is additive: `DataNeed` gets one more member of the union, told apart by `source: 'module'`. The three members with `source: 'records'` are unchanged, `data` stays optional, and a definition without such a need declares and reads what it did.
- I did not change the file. Its hash (87472639aa0b...) is the one in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md`. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.

## Checked, no change needed

- **Readers of `DataNeed`**, searched anew in `packages`, `apps` and `tools`: three call a block's `data` (`nav/prefetch.ts`, `print/tree.ts`, `tools/kpi/experiments-child.ts`), and all ask `source` first. `print/printPage.ts` gets needs of records only. The print of the server has its own type.
- **One key for hook and reading ahead**: both go through `knownViewQuery` and `moduleQueryKey`. The branch of `useRows` not in use, and a view that is unavailable, use the keys that ask nothing.
- **Another person signs in** while the catalogue loads or a read is under way: given up before the request and after the answer (`ownCache`, `askFor`).
- **Hidden columns**: the codes and paths `useRows` looks for are those `packages/server/src/module-views/query.ts` sends. `barred` and `refused` only grow, so the asking ends, also when a sort and a filter are refused one after the other.
- **The 10 seconds without a second read when a block is drawn**: I suspected that a young answer whose last read failed (a next page, for example) would not be asked again. A trial test showed that it is, because TanStack Query marks such data as invalidated. The trial was taken out again.
- **Records**: the reading ahead asks the same as before; only its common part moved into `start`.
- **`packages/blocks/test/calendar/definition.test.ts`**: changed for the wider type only, same expectations.
- The deviations in the builder's report are described as they are in the code.

## Commands, on the final code of try 2

- `pnpm test packages/server/test/module-views packages/server-admin/test/module-views packages/server-admin/test/plans packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate`: exit 0, 17 files, 327 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `node tools/checks/frozen.mjs`: 54 files match.
- From try 1, not run again because no file of `packages/blocks` or `packages/runtime` changed here: the step's tests (23 files, 296 tests) and `pnpm test packages/blocks` (125 files, 2030 tests).
- Not run: `pnpm verify` (the brief forbids it; the next run on GitHub is the proof there) and `pnpm bundle:report` (nothing of the browser changed).
- `autobuild/steps/tblk1.sh` and `tblk2.sh` are not changed. `docs/DECISIONS.md` has three new lines at its end.
