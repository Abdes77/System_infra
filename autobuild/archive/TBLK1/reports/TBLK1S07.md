STATUS: DONE

# TBLK1S07 · The seam in the browser, and the key

Shell: shellKb 348.92 (348,921 bytes) after, 348.70 (348,695 bytes) before the change, measured here with `pnpm bundle:report`; +0.23 kB. Main it was merged with: 348.30. Not over 350; the catalogue is in no file of the shell.

## Done when

1. **modules.test.tsx and the two tests of module-call.** `pnpm test packages/blocks packages/runtime apps/client apps/admin packages/config/test/feature-texts.test.ts packages/api-contract/test/contract.test.ts`: `Test Files 336 passed (336)`, `Tests 6160 passed (6160)`.
   - `apps/client/test/module-call.test.ts` runs the real `api` and `previewApiFor` over a counting `fetch` with a catalogue handed in. Sent: a view, an operation, a path that ends in `bind`. Refused with `NOT_FOUND` and no request, on `api` and on `previewApi`: unknown name, `__proto__`, `constructor`, `toString`, `members.list` (in today's contract, not in the catalogue), `call`, a staff name, a retired view and a retired operation, a short name, other spellings, the empty text, and values that are no text. A preview sends `x-config-preview` (`1`, `live`) and `x-config-preview-roles`. Clients and their `call` keep their identity; other properties work as before.
   - `apps/admin/test/module-call.test.ts`: the same for the staff catalogue, with a name of the client app refused.
   - `packages/blocks/test/modules.test.tsx`: the four hooks with, without and refused by `modules`; types tied both ways to the catalogue's.
2. **packages/runtime/test/modules/cost.test.tsx**: `company_list`, `company_detail`, `company_form` and `dashboard` of `templates/crm` are drawn with and without `call` and `modules`: the same list of requests in the same order, the same text, `call` never used, no member of `modules` read, no catalogue loaded. The last case shows that loading one would be seen. In the run above.
3. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `feature-texts.test.ts` and `contract.test.ts` pass (in the run above).
4. **Shell**: the line at the top. `bundle-report.json`: `pass: true`. The catalogue is two lazy files (107 and 30 bytes), neither among the shell's files.
5. `git status --short docs/contracts`: empty.
6. Also run: `pnpm typecheck` (58 of 58 tasks), `pnpm lint` (exit 0, no finding in the files of this step), `pnpm check` (`check ok`, with imports, module-catalogue, feature-keys and selftest), and `pnpm test packages/config packages/builder packages/module-registry packages/api-contract packages/api-contract-admin packages/print packages/blocks-staff tools/bundle tools/checks` (`Tests 7002 passed`). `pnpm verify` was not run, as the brief says.

## What was built

- `packages/blocks/src/modules.ts`: `ModulesAccess`, its types and the four hooks; `BlockRuntime.modules?`. Nothing provides it; `readingRuntime` of `AnswerScreen` is untouched and does not pass it on.
- `RuntimeApi.call?`; `apps/client/src/module-call.ts` (`moduleCall`, `withCall`) wired into `api` and every client of `previewApiFor`; `apps/admin/src/module-call.ts` (`moduleCall`), exported for TBLK11 and called by nothing yet.
- `blocks.general` at the end of both lists, off; in no plan, no seed, not staff-only.
- Frozen file changed: `packages/blocks/test/contract/hooks.test.tsx`. Cases and the imports they need were added, no case that was there was changed. Record line in `docs/DECISIONS.md`.

For TBLK2 to TBLK4: `api.call` exists on every bare oRPC client, so ask `Object.hasOwn(api, 'call')`; `modules` must be there, or not, for as long as a runtime lives; `view` and `operation` should give the same object for the same name.

## Deviations:

- `apps/admin/package.json` (not under "Owns") got `@erp/module-registry`: the staff function takes its allowed names from `catalogueProcedures`, as the brief asks, and could not import it otherwise.
- `ModulesAccess.settings` is documented as a React hook, because it has a loading state. `saveOne`, `saveAll` and `reset` are optional members (a registry module has the first and the last, a bound one `saveAll`) and answer `saved`, `refused` or `conflict` with the values in force.
- `useOperation` and `useModuleSettings` answer `unavailable` also when `modules` gives `null` for the name; `run` then calls nothing.
- The figure before the change is 348.70 as the tool rounds it, 348.69 in the brief: the same 348,695 bytes.

Each choice has its line in `docs/DECISIONS.md`.

Existing code (rule 14): not searched; the step is glue of this platform over the oRPC client that is installed.

NOT FROM BLOCKS: none; the step has no screen.

## Skipped:

None.
