# TBLK2S08 · review

One small problem found and repaired; no wrong behaviour found.

## Found and changed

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

## Commands, on the final code

- The step's tests (first command of the brief): 23 files, 296 tests passed.
- `pnpm test packages/blocks`: 125 files, 2030 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: `pnpm verify` (the brief forbids it; there was no `.tmp/tblk2/verify-TBLK2S08.log` to look at) and `pnpm bundle:report` (only a comment changed, so the builder's `Shell:` of 344.38 kB was not measured again).
- `autobuild/steps/tblk1.sh` and `tblk2.sh` are not changed.
