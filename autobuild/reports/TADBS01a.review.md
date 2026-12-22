# Review of TADBS01a

Six problems found and corrected in `docs/research/advertising-wire-microsoft.md`. Nothing else was changed.
No frozen contract file was changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Found and corrected

1. **Medium: "Customer Management and Customer Billing never send a symbolic name" was wrong**, and contradicted the document's own
   fault table. Microsoft says it only of operation errors and batch errors. The `AdApiFaultDetail` of Customer Management has
   `ErrorCode` (`customer-management-service/adapierror`). A builder following the old text could have ignored that name.
   Corrected in "Error codes", `createAccount` and "Corrections to the spec". The rule for 205, 207 and 209 stays.
2. **Medium: ids that come as numbers.** The document told the wire to accept any whole number. Above `Number.MAX_SAFE_INTEGER` the
   digits are already lost in `JSON.parse`, and the id would name another object. The limit is now stated.
3. **Low: `listObjects` claimed all additional fields about bid strategies, but `MaxConversionValueWithMaxCpc` was missing.** Added to
   the list and the example (fourteen fields now). It does not decide whether a campaign is returned.
4. **Low: `EditorialErrors`.** The fault's template shows no `Code`, but the page of the entry lists an inherited one. The document
   now says to use it when present; the class stays `policy`.
5. **Low: `findAccounts`.** A page says in words that accounts made with `Customer/Signup` are in `CustomerRoles[].LinkedAccountIds` of
   `User/Query`. Added as a further way to find them. The operation stays `Confirmed: no`.
6. **Low:** the heading over the codes without a name now says "operation errors", to match point 1.

## Compared with the pages, downloaded again on 2026-12-22

- `listObjects`: the four addresses, methods, fields, types, campaign types, ad types, additional fields, status values, budget rules.
- `createAccount`: address, fields, needs, limits, industries, market languages (only CA, ID, IN and PH stand twice), tax keys, the
  two pages that disagree about the role.
- Error codes: a script compared all 97 rows that have a name with the page; all match. 1,621 entries, ten numbers used twice, 34
  names ending in `NotEnabledForCustomer`. The meanings of the Q41.805 codes were read, with 5600 to 5627 sampled.
- Rows marked `Confirmed: no` (`listObjects`, `getObject`, `findByMarker`, `createAccount`, `findAccounts`) and the open points `fault body`,
  `partial errors`, `status of refusals`: the pages leave them open as described. `payment codes`: confirmed.
- Time zones: a script compared all 75 names and offsets with both pages, and every IANA name for January and July 2027. No difference.
- Languages: the 35 names and codes, and the 27 for search campaigns, read against the pages. Insertion orders: addresses and main rules.

## Checks

- `node autobuild/checks/tadb-checks.mjs research first`: `tadb research ok`.
- `pnpm check`: exit 0. `pnpm verify` as a whole was not run: only a document changed, and the brief asks for `pnpm check`.
- **`node autobuild/checks/tadb-checks.mjs scope` fails now, and not because of this step.** It names five test files:
  `packages/server/test/limits/import-job.slow.test.ts`, `import-job.test.ts`, `import-start.test.ts` (same folder),
  `packages/server/test/procedures/csv-audit.test.ts` and `reports.test.ts`. They came with commit `f087b06e` through the merge `cda12609`,
  made after the step's commit. By the branch history the same fix is on `main` (pull request 103), but the local `origin/main` is
  older (`25c73fd5`), so the check counts the files as ours. A `git fetch origin main` by the orchestrator should clear it. It was not
  run here, because git belongs to the orchestrator; until then this gate check will fail.
