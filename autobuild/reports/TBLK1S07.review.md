# Review of TBLK1S07 · The seam in the browser, and the key

One problem found and repaired. Independent review of the frozen contract: accepted.

## Problems

1. **A client that went through an `await` lost its `call` and sent what the catalogue does not name** (medium; nothing on a page of today does it). oRPC gives its clients a `then` that an `await` takes. `withCall` handed that `then` on, so `await Promise.resolve(api)`, or an async function that returns `api`, gave the client inside. On it `Object.hasOwn(client, 'call')` is still true, the question TBLK2 is told to ask, but `client.call('members.list', {})` sent a request to `/api/rpc/call` instead of rejecting with `NOT_FOUND`.
   - Changed: `apps/client/src/module-call.ts`, the client of `withCall` has no `then`, so an `await` gives the same client back.
   - Test: `apps/client/test/module-call.test.ts`, "stay what they are behind an `await`: no request to a procedure `call`", for `api` and `previewApi`. It fails on the code before the change and passes on the code after it.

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

## Commands, after the change

- `pnpm test packages/blocks packages/runtime apps/client apps/admin packages/config/test/feature-texts.test.ts packages/api-contract/test/contract.test.ts`: 336 files, 6161 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `pnpm bundle:report`: shellKb 348.92 (348,923 bytes; 348,921 in the builder's report), `pass: true`; neither catalogue file is among the files of the shell.
- The full `pnpm verify` was not run, as the brief says. There was no `verify-TBLK1S07.log` when I looked at the start of the review.
