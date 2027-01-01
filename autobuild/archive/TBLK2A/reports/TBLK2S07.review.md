# TBLK2S07 · Review

One problem found and fixed.

## Found and changed

1. **Medium, wrong rows: a block that may not ask a view broke the block beside it that may.** `useRows` and `useOne` put every hook on the key of the view it named, also a hook that asks nothing (`enabled: false`). TanStack Query keeps one set of options per key, so the options of the silent hook could replace those of the working one. It takes a page with one view of kind `rows` in both hooks with the same params, which is a wrong setting of one block.
   - Seen: when everything was read again (`invalidateQueries`, as the feed does on `all`, and as TBLK3's `refresh` may), a request to a procedure without a name went out. The `NOT_FOUND` that came back took the rows of the working block off the screen. In one trial version of the repair that still shared the key while the catalogue loads, a view of kind `one` also showed `row: null` as a success.
   - `packages/runtime/src/data/keys.ts`: `MODULE_NOT_ASKED_KEY`, an entry of its own that nothing fills. `packages/runtime/src/data/modules.ts`: a hook that asks nothing uses it. The keys of real questions are as before.
   - `packages/runtime/test/modules/views.test.tsx`: the case "asked by the hook of the other kind too leaves the block beside it its rows". It fails with the old code (two requests without a name) and passes now.

## Checked, nothing to change

Read in the code and in the step's tests; where I ran something of my own, it says so.

- **Another user, tenant or rights**: the provider mounts anew for another user, and reads under way are dropped. Other rights empty the cache by `permissionsVersion`, as for records.
- **Language**: a view holds keys, not texts. `roles.all` is the one view whose server code puts names into the caller's language; the switch on screen exists outside production only and does not change that language. So the names stay until the next read, at most 30 s (60 s with the feed). I accept the builder's decision.
- **Requests**: two blocks with one question share one read, also at every poll. Two calls of `loadMore` before the next drawing would send two requests, as the record list's code does; not changed, because the brief asks for "as records".
- **TBLK3's `refresh`**: `moduleViewKey(tenantId, view)` is the prefix of every answer of a view.
- **The builder's deviation on refused rows** (they go at once, though the brief says rows already read stay): accepted. It is the rule `followRefusals` applies to every query of the client, and keeping refused rows would be the less safe choice. Lost and wrong answers and `QUOTA_EXCEEDED` keep the rows, as the brief says.
- **The assistant's screen** names its members one by one and gets no `modules`.
- **The type test** leaves the content of `values` open, because the contract has `unknown` there. The report says so.
- **Tests**: none was weakened. TBLK1's cases in `cost.test.tsx` are unchanged. The one changed test outside "Owns", `answer-screen.test.tsx`, only got additions.
- No frozen contract file, `tblk1.sh` or `tblk2.sh` was changed. No file was copied from elsewhere.

## Run after the change

- `pnpm test packages/runtime packages/blocks/test/modules.test.tsx apps/client/test/module-call.test.ts`: 148 files, 2,917 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm bundle:report`: exit 0, shell 343.7 kB of 350; 343.71 before this change.
- `pnpm verify` was not run, as the brief says.
