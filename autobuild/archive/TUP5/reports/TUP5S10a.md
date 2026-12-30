STATUS: DONE

# TUP5S10a · The company's page in the new shell, and the merge proven

Built: the entry `personal` of Settings comes from the server (`packages/server/src/procedures/settings.ts`), the page `/settings/personal` from a file (`apps/client/src/screens/settings.personal.tsx`). `ShellEntry` has `needs`, `shellOf` judges by the features told to the browser, and the page sends and reads again through the `ownWork()` it took as it opened.

## Done when

1. `pnpm test packages/server/test/shell packages/server/test/personal packages/server/test/settings-module packages/server/test/billing packages/db/test/tenant-tables.test.ts packages/api-contract/test packages/api-contract-admin/test packages/server-admin/test/gate`
   -> `Test Files 68 passed (68)`, `Tests 1336 passed (1336)`
2. `pnpm test apps/client/test apps/admin packages/runtime/test packages/i18n/test`
   -> `Test Files 209 passed (209)`, `Tests 3906 passed (3906)`
3. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/shell/personal.test.ts 'personal entry=8'`
   -> `tup5 cases: 15 cases of packages/server/test/shell/personal.test.ts passed; personal entry=8`
   `... cases apps/client/test/personal-settings.test.tsx 'personal settings page=30' 'personal settings page: left open by A=4'`
   -> `tup5 cases: 35 cases of apps/client/test/personal-settings.test.tsx passed; personal settings page=30, personal settings page: left open by A=4`
   `... cases apps/admin/test/personal-switch.test.tsx 'personal switch page=22'`
   -> `tup5 cases: 25 cases of apps/admin/test/personal-switch.test.tsx passed; personal switch page=22` (file unchanged)
4. `grep -n "personalSettings" apps/client/src/router.tsx apps/client/src/views/shell.tsx` -> prints nothing
5. `node autobuild/steps/tup5-checks.mjs surface` -> `tup5 surface: 208 path(s) changed by this track since 640ee88df or unlike main d6a2ca746: none it must not touch, nothing of main lost, nothing deleted outside autobuild/, no new environment read`
   `... merges TUP5S10a 2b04f9a59` -> `tup5 merges: 3 merge(s) after 2b04f9a59, main at d6a2ca746; settled by hand:` the 13 files the brief speaks of
   `node tools/checks/frozen.mjs --reviewed` -> `frozen ok: 54 frozen files match the manifest and are reviewed`
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> each `verify: ok`
7. The full verify, alone, on the final source tree -> `exit 0 in 4954 s, tree bcde72d184bdd902`; `Test Files 2925 passed | 35 skipped (2960)`. This step skips no test; I did not look into which 35 files those are.

Verify: exit 0 in 4954 s

Merge: before anything was written, typecheck and the two test commands were run on the merge: the server set was green (67 files, 1320 tests), the client set had the one red test the brief expects ("the menu has the entry, and each part stands only with its own feature"), green now. One repair, found by KUP4 and by no test: `node tools/kpi/personal.mjs --only KUP4 --gate` ended with "no reading, nothing recorded: api-child.ts: signInAs: sending a code answered 429". Cause: `main`'s `packages/server/src/auth/rate-limit.ts` counts sign-ins without a client address together unless the process is a software test (`NODE_ENV=test` and a `.test` domain), and the measures' processes did not say they are one. `kpiEnv()` in `tools/kpi/personal/shared.mjs` now sets `NODE_ENV: 'test'`, as `main`'s own `tools/kpi/experiments.mjs` does. No code of `main` changed.

Red before: with the entry registered and `shellOf` still judging by `ctx.features`, 7 cases of personal.test.ts were red: "layout stopped by staff ...", "fields stopped by staff ...", "pages stopped by staff takes it from a company with no other part", "one part stopped of several leaves it, all of them take it", "a stop that cannot be read takes it, and me.get still answers", "everything else of the shell is the same with the stop, and nothing stopped is offered", "needs hides an entry whose second feature is off or stopped". With S10's page (704757f0d) under the new tests, 5 of the 6 cases "left open by A" are red: "when `me` names the next", "after a refused session", "after a sign-out the server answered", "a save that was given up is not drawn as a failed one", "a save on its way that ends with RATE_LIMITED is not told to B". The sixth, the same with CONFLICT, was green with S10's page already: its `ownCache` covered that.

KUP4: on `main` alone (d6a2ca746, a clone in the scratchpad, new database) a warm `me.get` sends 20 statements and `config.resolved` 20; here with the layer's features off the same process counts 20 and 20, so the constant stays. Counted with one workspace, by a small child process on `onDatabase` instead of a Vitest test. `node tools/kpi/personal.mjs --only KUP4 --gate` exited 0 and printed: "config.resolved 1.9 ms more with the features on (p95 13.2 ms off, 15.1 ms on, 2000 calls each in turn); me.get p95 10.8 ms off, 11 ms on; statements of a warm call, features off: config.resolved 20 (20 at aaffa6cca), me.get 20 (20 at aaffa6cca); on: config.resolved 28, me.get 20 or 21, the stop read 2 times in 11 s; ... sources adddeb075f3340a4; target met". `... tup5-checks.mjs readings KUP4` passes on the final sources.

Rule 14: nothing here is generic, so nothing was searched. Reused: `ownWork` (`apps/client/src/own-api.ts`), `chunkPending`, the screens found by file, `countStatements`, `onDatabase`. No file was copied.

Faults planted one at a time and restored; each went red in the end:
- Server: `shellOf` by `ctx.features` (8 red), `needs` not asked (5), `needs` read from `ctx.features` (1), `personal.share` in the entry (5), `customize` dropped (16), the locks reading the told features (1), `features` answered without `toldFeatures` (7), a copied context handed to `shellOf` (1), `needs` with `soldApart` allowed (1).
- `personalSettings` taken out of `MODULE_SETTINGS` at first only broke the set-up of me.test.ts and turned no case red. Added: "personal entry: the page it leads to finds its settings".
- Client: `ownWork()` at the click (3), `api` in place of `work.api` (4), `queryClient` in place of `work.cache` (3), `endOwnWork` not called at `unauthenticated` (1) and at the sign-out (1), the page's own check and `loadData`'s own check removed (1 each).
- A save given up drawn as failed stayed green at first, because the page is gone before it could be drawn. Added: "a save that was given up is not drawn as a failed one".

For the chain session:
- The limit, as in S10's report: until this tab has read `me` again (up to a poll) nothing in it can know that B signed in in another tab. A click in that time goes out with B's session, on this page as on every page of `main`.
- KUP7, KUP8, KUP13 and QUIET use the same `kpiEnv()`. I ran none of them after the repair; TUP5S09a takes them again.
- `main`'s own measures that sign members in without `NODE_ENV=test` (tools/kpi/limits-child.ts, feed-run.ts, billing-worker.ts) may meet the same 429. Not run, not checked.
- The full verify took 4,954 s here, against 3,060 s in S10's report.
- No test that is red on `origin/main` alone was met.

Deviations:
- `tools/kpi/personal/shared.mjs` is not under "Owns"; it is changed as a repair of the merge (see `Merge:`).
- The Ask button (`ask`) follows the told features too, not `ctx.features`: one list for the whole answer. No stop touches `ai.chat`, so the answer is the same.
- personal-settings.test.tsx had 27 cases after the review of S10, not 26. It gained 8: 6 "left open by A", and 2 for a `me` that has the entry without a part, or no `shell`.
- `NODE_ENV=test` also holds for the database migration that `onDatabase` starts.

Skipped: none.
