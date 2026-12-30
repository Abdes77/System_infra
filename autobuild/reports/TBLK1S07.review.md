# Review of TBLK1S07 · The seam in the browser, and the key

Two problems of this step found and repaired, and three tests of other parts that failed in its first full verify. Independent review of the frozen contract: accepted.

No full verify is green yet: the first one (30 December, `.tmp/tblk1/verify-TBLK1S07.log`) was red with five failed tests, and the code changed since. The repairs below are proved with the tests that failed; the full verify has to run again on this code.

## Problems

1. **A client that went through an `await` lost its `call` and sent what the catalogue does not name** (medium; nothing on a page of today does it). oRPC gives its clients a `then` that an `await` takes. `withCall` handed that `then` on, so `await Promise.resolve(api)`, or an async function that returns `api`, gave the client inside. On it `Object.hasOwn(client, 'call')` is still true, the question TBLK2 is told to ask, but `client.call('members.list', {})` sent a request to `/api/rpc/call` instead of rejecting with `NOT_FOUND`.
   - Changed: `apps/client/src/module-call.ts`, the client of `withCall` has no `then`, so an `await` gives the same client back.
   - Test: `apps/client/test/module-call.test.ts`, "stay what they are behind an `await`: no request to a procedure `call`", for `api` and `previewApi`. It fails on the code before the change and passes on the code after it.

2. **The new key was in the shared test plan `standard`** (medium; tests only, no product plan or seed had it). Two helpers give that plan every key that is not on a list of exclusions of their own, and `blocks.general` was on neither. So two cases of `tools/seed/platform.test.ts` failed in the full verify, where a helper runs first, and every tenant of `seedTenant` had a feature that is to start off.
   - Changed: `packages/server/src/testing.ts` (`TENANT_FEATURES`) and `packages/server/test/billing/support.ts` (`ensureStandardPlan`; not named by the verify notes, same gap). `docs/HOWTO.md`, "Add a feature key", now names both lists.
   - Proof: I emptied `standard` in `erp_test`, ran tests that use the helpers (the plan then held `core` and `builder` only), then `tools/seed/platform.test.ts`: green.

## Tests of other parts that failed in the full verify

This step does not cause these three. No limit was raised, and no assertion was removed or loosened.

3. **`packages/server-admin/test/trials/lock-order.test.ts`, the extension answered 422: the test was wrong.** It runs `trials.extend` beside an event that saves a `canceled` subscription. Such a row ends the card-less trial (`billing_state`), so the extension is rightly refused when the event is stored before it reads the state; nothing in the test decides which comes first. With that order forced, the old test gives the same 422 every time.
   - Changed: the extension now runs beside a subscription whose first payment never came (`incomplete`), which leaves the trial as it is, so 200 is right in both orders. The `canceled` one keeps a case of its own, beside a grace period. With the order forced as before, the new case passes.
4. **`packages/server-admin/test/export-delete/export-delete.test.ts`, "refuses to export or delete a tenant another region serves ..."**, over its 5 s. It is at its limit without any load: alone on this machine it timed out too. 3.7 s are the whole export and the whole deletion at its end.
   - Changed: those two are cases of their own, each on its own tenant that was refused in another region first. The refusals for `na` and `ca` are as they were, under the old title. Alone: 1.6, 2.2 and 2.1 s.
5. **`packages/ads-wire-linkedin/test/results-generated.test.ts`, "no answer read holds one ..."**, over its 5 s on the slower machine of that run (1.6 to 3.5 s in the runs before). About 80% of its time is the `parse` it tests.
   - Changed: two cases, each with half of the same 2,400 results in all six statuses; the least number of named refusals is asked of each half. The first keeps the old title. The second took 1.2 s.

## The frozen contract

- Changed frozen file: `packages/blocks/test/contract/hooks.test.tsx`.
- Only cases were added, with the imports they need: the diff has no removed line. I did not change the file, so the hash in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md` (`f7abd528…`) is the file's; `node tools/checks/frozen.mjs` passes.
- The clause is additive: `modules` is an optional member of `BlockRuntime`, so every runtime of today is still a valid one. No hook of today reads it, and the added cases pin that those hooks answer as before without it. Only the four new hooks read it, and they answer `unavailable` when it is absent.
- `docs/contracts/**` is unchanged.

## Checked, no change needed

- **`call` against the catalogue.** The comparison is exact, over the set of `catalogueProcedures`. Names of `Object.prototype`, retired parts, short names, other spellings, values that are no text and names of the other app are refused before anything is sent. A path that ends in `bind` is sent by its path. A preview keeps its headers. The wrapper of `packages/runtime/src/data/unpublished.ts`, which a preview may put around the client, reads through to the same `call` (read, not run).
- **A page of today.** No request and no render is added: nothing provides or reads `modules`, nothing calls `call`, and `cost.test.tsx` compares the requests of four pages of `templates/crm`. The build has two new lazy files; the service worker keeps them on the device after the first load, as it does every file of a build.
- **The types and the tracks that fill them**, read beside the requirements of TBLK2, TBLK3 and TBLK4. Each fits by adding members: `truncated` of a list view, the default sort of a view, and what an operation answers besides a row. `saveOne`, `saveAll` and `reset` are optional, which the builder reported; it fits Q60.61, where a module has one sort of save or the other.
- **The key.** `blocks.general` is last in both lists, in no plan or seed, and not staff-only.
- **The staff app.** `apps/admin/src/module-call.ts` reads the staff catalogue only, and nothing calls it before TBLK11. Its dependency on `@erp/module-registry`, outside "Owns", is needed.
- **Copied code.** None, so no row in `THIRD_PARTY.md` is due.

For a later run of `tools/test/count.mjs --compare`, which `pnpm verify` does not start: the test in `packages/api-contract/test/contract.test.ts` whose title lists all keys was renamed, as the brief asks, so the baseline still has its old title.

## Commands, after the last change

- `pnpm test tools/seed/platform.test.ts packages/blocks packages/runtime apps/client apps/admin packages/config/test/feature-texts.test.ts packages/api-contract/test/contract.test.ts`: 337 files, 6171 tests, all passed.
- `pnpm test packages/server-admin/test/trials/lock-order.test.ts packages/server-admin/test/export-delete/export-delete.test.ts packages/ads-wire-linkedin/test/results-generated.test.ts packages/server/test/billing/`: 25 files, 563 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `pnpm bundle:report`: exit 0, shell 348.92 kB (limit 350), as in the first review: no code of the apps changed since.
- Not run: the full `pnpm verify`, as the brief says. `bash autobuild/steps/tblk1.sh verified TBLK1S07` stays red until a full verify of this code has ended green, here or on GitHub.
- `autobuild/steps/tblk1.sh` is unchanged.
