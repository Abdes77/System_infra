# TADRS16 · [after TADS, TADM] Review 2 (Fable): the claim's line, money

Brief to be corrected from TADRS04. A review: it reads and reports, it changes no code. Fable at high effort; while the account's weekly Fable usage is 70 % or more, Opus at high effort with one line in `autobuild/FABLE_OWED.md`, repeated on Fable after the reset.

## Outcome

A written answer to two questions: can a raise pass on an old or unread fact about money, or into a place where a fee comes on top? Can a pause, a cut or money back be held?

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1502 Q41.2202 Q41.2208`
- `packages/server/src/advertising/changes/{claim,money-facts}.ts`, `packages/server/src/advertising/managed/deposit-job.ts`, `P/{index,live-file,managed-places,places-guard}.ts`; `P/facts-rule.ts` and the export of `@erp/ads` that says a change lowers; `tools/ads/live/{run,refusals,live-json}.mjs`
- `PS/cases-facts/*.json`, `PS/cases/spending.json`
- **not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- the report has `Reviewed on:`, `Read:`, `Findings:` (as in TADRS15; or "none"), `Looked at and found sound:` (at least eight ways tried in thought)
- answered one by one: every way a raise reaches the door (claim, joined, read-back, again, undo, approval, staff, the runner); every kind of change that lowers, with the facts gone and with places abroad; an entry without `isUsPlace`; a start in doubt while its plan turned abroad; the flags of the live check and the smallest budget; `everPassed` true beside an open point; a new version of a wire; what a local environment opens; the deposit before and after a lost answer; the fee and the tax in `bookSpend`; whether
  `live-json.mjs` can write `everPassed` too early
- `C tests PS/ packages/server/test/advertising/changes` and `C scope TADRS16` pass

## Out of scope

- Repairs (TADRS17). Isolation (TADRS15). The guard and the funds themselves.
