# TADF2S06 · [after TADR] Names, needs and the code of the figures

Brief to be corrected from TADF2S05a.

## Outcome

The core can tell the binding both names for ads in Europe, a tenant or staff see what is missing, and a read of figures that took Meta too long asks for fewer days.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1547 Q41.1553.4 Q41.1555.2`
- `packages/server/src/advertising/core/facts.ts`, `sync/figures.ts`, `managed/settings.ts`, the file with `registerNeeds`, `locales/en.json`; `packages/records/src/store/entities.ts` (`defaultEntity`)

## Owns

- `packages/server/src/advertising/core/facts.ts`, `packages/server/src/advertising/sync/figures.ts`, `packages/server/src/advertising/locales/en.json`
- the file that holds the needs, and the status contract's list if it is closed: `packages/server/src/advertising/needs.ts`, `packages/api-contract/src/schemas/advertising.ts`, `contracts/**`
- `packages/server/test/advertising/facts-advertiser.test.ts`, `packages/server/test/advertising/sync/figures.test.ts`, `packages/server/test/advertising/needs-meta.test.ts`

## Settled

- `advertiser.legalName`: TADM's `advertiserDetails(db)`. **Only in a connected account** `defaultEntity` stands in when nothing was saved; a managed account without details has null, and the binding then says `dsa_name_missing`. Null when neither. `payerName`: `ourLegalName` of the staff settings. Never a display name, a workspace name, a domain or Stripe. Only the tenant's own `db`.
- Read only for the kinds of change that need it. The names appear in no log, journal, need or notification.
- Needs `legal_name`, `verify_advertiser`, `page_access` for the tenant, `our_name` for staff; texts in the catalog.
- `100/1504018` stands beside `100/1487534`; both at Meta only.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S06.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S06 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Rule 14:`, `Provides:`, `Lines in files of other tracks:`
- each source and its order; none known gives null; a managed account whose tenant has a legal entity but no details: null; tenant B's names never reach tenant A (two tenants, one manager and one sign-in)
- both codes halve the days, down to one, then `too_large`; the same number at another platform does nothing
- `pnpm test packages/server/test/advertising` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the test files above
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S06` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- When the names are sent to Meta (S09b). A screen: one line for `autobuild/UI_DEFERRED.md` in the report.
