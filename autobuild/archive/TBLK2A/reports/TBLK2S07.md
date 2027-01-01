STATUS: DONE

# TBLK2S07 · Views in the browser

Shell: shellKb 342.59 before, 343.71 after (`pnpm bundle:report`, 343,714 bytes; `pass: true`). The merged main 2efc83bb8f has 342.58 (`bash autobuild/steps/tblk2.sh main-shell`), so the track adds 1.13 kB of its 2 kB. The catalogue is in two lazy files (0.99 kB and 0.11 kB), in none of the shell.

## Done when

1. **views.test.tsx**: 59 cases through the real `RuntimeDataProvider`, against `stand-in.ts`; one of them holds the catalogue's real files. `pnpm test packages/runtime/test/modules`: `Test Files 2 passed`, `Tests 65 passed`.
   - The catalogue: not loaded without a view, `pending` until it is there, then one new runtime; a load that failed.
   - Who gets a view: unknown, `__proto__`, `constructor`, an operation, retired, without feature, without grant, any of several grants, `tenants.all` and every other name of the staff's real catalogue: `unavailable`, no request.
   - Requests: two blocks with one question make one; each differing part makes another.
   - Pages: `loadMore`, `truncated` with its cursor, `invalid_cursor` once and not in a loop.
   - Fresh: every 30 s, hidden none, on return once, with the feed every 60 s and at once on `all`.
   - Failures: lost, wrong in seven ways, 402, refusals.
   - Whose: somebody else signs in with two reads on their way, another tenant, a right taken away and given back while the page is open, a column hidden meanwhile, the feature switched off.
   - Eight single changes to the code were tried (no stop after a refusal, none after a 402, no `askFor`, no `hasOwn`, retired let through, kind not compared, the feed's period or the focus dropped). Each made at least one case fail; the files were put back.
2. **cost.test.tsx**: its cases are unchanged and pass with the real provider. New case: `company_list` and `dashboard` under a client with `call`, where the provider offers `modules`: the same list of requests, `call` not used, no catalogue loaded. In the run above.
3. `pnpm test packages/runtime packages/blocks/test/modules.test.tsx apps/client/test/module-call.test.ts`: exit 0, `Tests 2916 passed (2916)`.
4. **Shell**: the line at the top.

Also run: `pnpm test apps/client apps/admin packages/builder packages/blocks/test/modules.test.tsx packages/blocks/test/contract`: `Test Files 271 passed (271)`, `Tests 8077 passed (8077)`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `pnpm verify` was not run, as the brief says.

## What was built

- `packages/runtime/src/data/modules.ts`: `createModulesAccess`, `useModuleCatalogue`, the type test `MODULE_ROW_MATCHES_CONTRACT`.
- Keys in `keys.ts`: `modulesKey`, `moduleViewKey(tenantId, view)` (the prefix for TBLK3's `refresh`), `moduleQueryKey`.
- `RuntimeDataProvider.tsx`: whether `modules` is there is decided once, from `Object.hasOwn(api, 'call')`.
- `packages/runtime/test/modules/stand-in.ts`: `viewServer`, `viewEntry`, `viewRow`, `refusal`.

For S08: a `truncated` answer stays in the cache as it came, but `ModuleRowsState` has no member for it yet.

## Deviations:

- **Refused rows do not stay.** The brief says rows already read stay after refused, lost and wrong answers. They stay after lost and wrong ones and after `QUOTA_EXCEEDED`. After `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `TENANT_LOCKED` and the like they go at once, because `followRefusals` does so for every query of the client, and "as records" asks for the same.
- **The type test is not a plain "equal both ways".** The contract's `values` are `unknown`, those of `ModuleRow` are field values, and `can` is readonly on one side only. It holds the members, which are optional and their types; of `values` only that it goes by column.
- **Files outside "Owns"**: `packages/blocks/src/modules.ts` exports its two `unavailable` states as `MODULE_ROWS_UNAVAILABLE` and `MODULE_ROW_UNAVAILABLE` (no type changed). `cache.ts` exports `refuses` and now holds `NEWEST_FEED_MS`, so that the file of the inbox stays out of the shell; `live/newest-page.ts` exports it on. `test/render/answer-screen.test.tsx` got `call` and one line in two lists: a screen of the assistant has no views, the same block on a page has.
- `useNewestPage` itself is not used: it reads one page, a view has several. Its period and its read on return are.
- `userId` is taken by `createModulesAccess` as the brief says and read by nothing in it yet; a new user gets a new object through the provider.
- `pnpm install --offline` could not resolve anew, so the three lines of `pnpm-lock.yaml` were written by hand; `pnpm install --offline --frozen-lockfile` accepts them.

Choices are in `docs/DECISIONS.md` (seven lines, TBLK2S07).

Existing code (rule 14): not searched, this is glue of the platform over TanStack Query, which is installed. No file was copied.

NOT FROM BLOCKS: none; the step has no screen.

## Skipped:

None.
