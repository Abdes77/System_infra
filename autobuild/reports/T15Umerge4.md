STATUS: DONE

# T15U: merge of main 5067f0a71 (merge 4)

Merge commit `d8cf53c31` (parents `a4774ff9d`, `5067f0a71`); repairs in the commits after it. Merge base `67c333883`, but git found
two bases (T15D came by both sides), so several conflicts were only the same T15D text at two places.

## Conflicts (24) and how each was resolved

| File | Resolution |
| --- | --- |
| docs/ARCHITECTURE.md | this branch's rows of `finance.taxProvider` and `invoicing`; main's sections; T15D's section once, in main's newer text |
| docs/BUILD_REPORT.md | main's sections (T15D's was in both); the security line made with `findings.mjs --report --write` |
| docs/DECISIONS.md | main whole, then this branch's sections T15I and T15U. Five contract lines main also has (same file, same hash) stand once, in main's text |
| docs/KPI_LOG.md | both; T15D's rows once |
| docs/OPEN_QUESTIONS.md | main's text with this branch's count (102) and its entries C15I-1 and C15U-1 to C15U-5 |
| docs/RUNBOOK.md, docs/THREAT_MODEL.md | main's newer text; this branch had only T15D's older state there |
| docs/acceptance/suites.json, autobuild/kpi.json | main's entries. `kpi.json` had no conflict and kept this branch's K4 reading; main's was put back (ours stands in docs/KPI_LOG.md) |
| contract/index.ts, procedures/index.ts, jobs/index.ts | both imports (`intake`, `invoicing`) |
| api-contract/test/contract.test.ts, config/src/features.ts | main's order, then `invoicing.core`, `finance.tax_provider`; both also in main's new `feature-keys.ts` (no conflict there) |
| db/src/schema/tenant.ts | main's file with this branch's invoice columns and tables, and main's `rt_invoice_posted_idx` |
| db/src/tenant-tables.ts | main's lines; this branch's entries had merged |
| db/test/tenant-tables.test.ts | both comments; counts from the merged manifest: 68 `restore`, 72 `keep`, 8 `guard`, 9 `transient`, 2 `counter`, 159 in all |
| records/src/store/history.ts | main's (same code, `writeVersions` at another place) |
| lifecycle/export-columns.ts | main's `integration_oauth`, this branch's three invoicing lines and the longer lines of the three `rt_invoice*` tables |
| restore/swap.ts | main's (newer names and comment) |
| test/restore/record-version.test.ts, swap-support.ts | both (`intake_projects` and `invoicing_settings`) |
| test/billing-stage/matrix.test.ts | both |
| test/isolation/not-compared.test.ts | main's (T15D's stricter case of the guards) |
| tools/contract-frozen.json | made anew with `pnpm contract:record` |

`pnpm-lock.yaml` merged without conflict; `pnpm install` changed nothing more.

**Contract lines.** `permissions.md` has a new merge line (`a96925a0…`). `tenancy.md` is this branch's text, which holds main's whole.
Four older merge lines of this branch (`9b5d089d…`, `307ad8d2…`, `2dfec6a9…`, `d1686e92…`) are now change records: main's merge lines name the same
parents, and a hash can be a merge parent once. This is the form merge 3 used; their text and hashes are unchanged.

## Lists without a conflict that were checked

- **Assistant (new with main).** Six procedures had no row. `finance.taxProvider.get` and `invoicing.settings.get` are `read`,
  `invoicing.documents.calculate` is `read` with `overflow`, `finance.taxProvider.set` and `invoicing.settings.set` are `always`,
  `invoicing.documents.post` is **`never`**: its input holds only the invoice's id, so no card could say which invoice it is. Titles and labels are in both catalogs.
- **Reactions of the assistant.** `invoicing.recalc` writes new versions with `record.*` events, so it says yes for an invoice and a line
  (`packages/server/src/invoicing/reaction.ts`, new) and stands in `REACTION_NAMES` and in the assistant's imports. New case in `reactions.test.ts`.
- **`IDS_SHOWN`**: `peppolId` ends in "Id" and is no id of a record; named there with its reason.
- **Restore.** `VERSIONED`, `EMPTY_FORMS`, `HARMLESS_KEYS`, `REMOVALS`: `invoicing_settings` and `tax_provider_accounts` are in; `record-version.test.ts`, which asks the catalog, is green.
  `invoicing_tax_waits` has no version. The waits and the accounts are `restore`, the payments `guard`.
- **Export.** Every column of 1520, 1521 and 1540 to 1544 is named; `export-secrets.test.ts` is green.
- **Deletion (main's S5a).** `lifecycle/documents.ts` takes whole rows of the registry's tables, so the columns of 1540 are kept without a change.
- **Migrations.** Main has platform 1517 and tenant 1518; this branch has 1520, 1521 and 1540 to 1544. No number is taken twice, none was renamed. 1510 to 1516 are the same on both sides.
- **Accounts of jobs, plan helpers, client role extras, isolation inputs, world**: this track's entries are there.
- **Lines a side added that the merge lacks**: compared by script over every file both sides changed. What is left is main's newer text of a T15D
  passage, a changed count or title, or a line this branch had extended. Nothing had to be restored.

## Tests changed

- `assistant/grounds.test.ts` took all records from one table; it now also reads the typed invoice tables, so their ids and texts are checked too. It fills the invoicing settings first, and `EMPTY` names the empty issue list of a right draft.
- `isolation/world.ts`: the text of the invoice line was "<name> work", the beginning of "<name> workflow", which that test took for a record's value. It is "<name> invoiced hours" now.

## Adaptations of the T15US05 draft

None in its migrations, columns or template. 1517 and 1518 change no guard function and no trigger of the invoice tables, so 1540 still starts
from the newest definitions (1512, 1514). Only surroundings moved: its columns stand beside main's index in the Drizzle schema, and its export lines beside main's.

## Commands

| Command | Result |
| --- | --- |
| `pnpm db:migrate` twice | exit 0: 12 files, then 0 |
| `pnpm db:migrate --target test`, `--target split` | exit 0, exit 0 |
| `pnpm check:migrations` | exit 0, 268 files |
| `pnpm seed:templates` | exit 0 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, on the final code |
| `node tools/checks/frozen.mjs`, also `--reviewed` | exit 0, 54 files |
| tests 1: packages/db, records, api-contract, config, i18n, permissions; server assistant, invoicing, finance, billing-stage; tools/seed, tools/documents | first run exit 1: 34,947 passed, 1 test and 1 file failed (`card.test.ts`, `grounds.test.ts`), both caused by the merge and repaired above |
| tests 2: server-admin restore, lifecycle, export-delete, contract, crm-upgrade*; server isolation, export, procedures | exit 0: 237 files, 6,781 passed |
| tests 3, after the repairs: server assistant, contract, csv, permissions, crm-*, jobs, connectors, webhooks, request-path, record-jobs, money, billing, voice, intake; packages/intake; server-admin limits, coverage; tools | exit 0: 614 files, 20,084 passed, 1 skipped |

Tests 1 was not run again as a whole: its two red files passed in tests 3, and only they and the shared world changed after it.
Tests 2 was under way when the world's text changed, so `packages/server/test/isolation` and `export` ran again on the final code: exit 0, 86 files, 4,582 passed.
`card.ts` got another wording after tests 3 (check `no-crm-code`); the assistant's card, rules, reactions and grounds tests ran again: 206 passed.
**Not run:** the full `pnpm verify` (the next step's), K1, K2 and K4, the browser suites. No failure is left, so nothing had to be compared with plain main.

## Open, not repaired here

- The deletion of an account keeps posted documents, but not the rows of `invoicing_payments` (T15I): the kept invoice says what was paid, not when or how. For T15I or the owner of S5a.
- docs/ARCHITECTURE.md, "Posted documents (track T15D)", still says that no procedure posts a document. Main's sentence; untrue since T15IS06. T15IS20 or T15US16 can correct it.

## Briefs that no longer match

- **T15US05**
  - The step's diff "from `ad7087a1c`" to HEAD now holds the merge of main. Gate and reviewer read `git diff ad7087a1c a4774ff9d -- packages templates tools`, and from HEAD only what a later attempt changes.
  - "Do not change: migrations 1510 to 1521": main added platform `1517` and tenant `1518_rt_invoice_posted_idx.sql`; they belong to that list.
  - The kept log of the full verify (6703 s) is of another tree: a new run is needed.
- **T15US06**: nothing found.
- **T15US07**: `invoicing.documents.post` has an assistant row (`never`); a changed output needs no change there. A new file that names a `record.` topic must call `registerRecordReaction` (docs/HOWTO.md); use `rowEvents` of events.ts instead of writing the topic.
- **T15US08**: the same rule on `record.` topics for `invoicing-tax-retry.ts`. The job polls waits, not records, so it needs no reaction of its own.
- **T15US09**: the same rule on `record.` topics. When T15IS09 brings a procedure for credit notes, its assistant row must come with it.
- **T15US10**: "the event `record.updated`" written as text in `invoicing-tax-record.ts` makes the check `assistant-actions` red. Take the event from `rowEvents`, or register `invoicingReacts` there and import the file in `assistant/index.ts`.
- **T15US11**: with `quote: true` the procedure asks Stripe and uses up the daily cap, but its assistant row is `read`, which runs unasked, and the test F-54 allows no outside request from a read row. Add `packages/server/src/assistant/rules/invoicing.ts` and the two catalogs to "Owns", and decide there (class `always`, as for the lists of domains, or a procedure of its own for the quote). The row of `calculate` must change in the same step.
- **T15US12, T15US14**: nothing found.
- **T15US13**: point 2 should also try a deletion of an account with posted US invoices: the kept files must hold `tax_calculation_ref` and the rows per jurisdiction (main's `lifecycle/documents.ts`).
- **T15US15**: "migrations 1540 to 1542" and "the three migrations" are 1540 to 1544, five files, in "Waits for", in the gate table (K4) and in the `Deploy:` line.
- **T15US16**: the sentence of the T15D section named above is one more that is untrue.
