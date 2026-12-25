# T15I merge 7: main c235e15c79 (T15D, TAS8) into 929c723e00

Head: 5d4854009914283a59aeab7efb2eb5f61abbc420, detached in `scratchpad/m6`, not pushed. It follows the merge commit 716d2830a17a4dad2c65cb43fcbbc234e521e93b (parents 929c723e00 and c235e15c79; merge base 67c333883) and holds three repairs the assistant's tests asked for (`card.ts`, `grounds.test.ts`, `world.ts`). The tree is clean, `.env.test` is as committed, no process of mine is left.

## Conflicts (17 files)
- Main's whole: `store/history.ts`, `restore/swap.ts`, `not-compared.test.ts` (nothing of T15I was in them), kpi.json, suites.json, BUILD_REPORT, RUNBOOK, THREAT_MODEL (merge 6 had added nothing of T15I's to these three).
- Main's, with T15I's additions put back: `features.ts`, `contract.test.ts` (invoicing.core after finance.periods), `schema/tenant.ts` (invoicing_settings, invoicing_payments after document_renders), `tenant-tables.ts` and its test (now 61 restore, 72 keep, 2 counter, 5 transient, 8 guard), `matrix.test.ts`.
- ARCHITECTURE: main's, with our four rows of the procedure table. KPI_LOG: main's, with our six rows. DECISIONS: main's text, then our section without the two lines main has too. No long line is doubled beyond main's own, and none of main's is missing.
- Frozen: `contract-frozen.json` by `record.mjs`; one new merge line (permissions.md). The four change records merge 6 wrote for T15D's hashes gave way to main's own lines. Four merge lines of ours (permissions 9b5d089d, 1fae4e95; tenancy 307ad8d2, a3c5af29) became change records, because main's merge lines name one of their parents.

## Rules of main met by our code (TAS8)
Rows in the new `packages/server/src/assistant/rules/invoicing.ts`:
| Procedure | Class | Reason |
|---|---|---|
| `documents.calculate` | `read`, grounds `overflow` | writes nothing, asks nobody outside; it names lines without their type and holds amounts |
| `settings.get` | `read`, grounds `none` | configuration, no record; the bank accounts stand on every invoice |
| `documents.post` | `always`, repeat `command` | money, and cannot be taken back; the class of `finance.periods.lock` and `reopen` |
| `settings.set` | `always`, repeat `safe` | has the grant `customize` and changes the bank accounts every invoice prints; a second call is a version conflict |

`always` is the strictest class main gives to such procedures: asked every time, and no permit or autosave covers it. `never` is main's class for secrets, sign-in and devices.
- The card of a posting names the invoice (number, else buyer name, else customer), its kind, company and day, and shows `expectedTotal`. A call without `expectedTotal` has no card, so it cannot be confirmed. A total that has changed since is refused `stale_version`.
- This needed a new id kind `invoice` in `assistant/names.ts`, read with the caller's own rights, plus titles and labels in both catalogs and the test language.
- `patch.peppolId` stands in `IDS_SHOWN`: it ends in "Id" but names no row of ours.
- **Second rule, not in the brief: reactions to a save.** Code that takes or names record events must register. `invoicing.recalc` does so in `invoicing/reaction.ts`, called from `jobs.ts` and `events.ts`, and is in `REACTION_NAMES`. It answers yes for an invoice and a line, because the job writes a version and record events. So the assistant never saves an invoice or a line unasked.

## Rows I would give the later drafts
| Procedure | Row |
|---|---|
| `documents.credit` | `always`, `command`, ids `{ id: 'invoice' }`. It only makes a draft, but it concerns money, and `write` is a closed list |
| `payments.list` | `read`, `overflow`: amounts and `documentId` without its type |
| `payments.record` | `always`, `command`, ids `{ documentId: 'invoice' }`, card that shows `amount` as one money row; a negative amount pays money back |
| `payments.void` | `always`, `safe` (a second void is refused), ids `{ id: 'payment' }`. That needs a new id kind that names invoice, day and amount |
Each also needs its titles and labels, a line in `rules.test.ts` or `run.test.ts`, and for `payments.list` a payment in the seed of `grounds.test.ts`.

## Silent repairs (git showed no conflict)
1. `isolation/world.ts`: the text of the invoice line was the beginning of the workflow's name ("... work", "... workflow"), so `grounds.test.ts` took approvals for answers that leak the line. It is now "... service".
2. `grounds.test.ts` said that every type has its records in the one record table. It now names our three tables and reads their rows too, so ids and texts of invoices are looked for in every answer.
3. `isolation-inputs/invoicing.ts`: a posting sends `expectedTotal`, taken from `calculate`.
4. `card.test.ts`: an amount in an input counts as shown when the card shows it as money with its currency. This widens what one existing assertion accepts; see the reviewer's points.

## Tests changed or added
`run.test.ts`: main's case "never runs without the card" also covers `documents.post` and `settings.set`. `card.test.ts`: two new cases. `reactions.test.ts`: one. `rules.test.ts`: both reads in the lists.

## Checks
On the head: typecheck, lint and `pnpm check` exit 0 (`check` with `.env.test` at 5439, as in merge 6); frozen ok, 54 files. erp_test was migrated over merge 6's schema by the tests' own set-up; `pnpm db:migrate` applied 4600 and 4601 to erp_dev.

## Tests (vitest, 2 workers, one run at a time, `.env.test` at 5439). No time-outs.
| Group | Passed | Red, then |
|---|---|---|
| api-contract, config, db tenant-tables, server finance, invoicing, billing-stage | 2,981, 1 skipped | none |
| server isolation | 4,354 | none |
| server assistant | 1,344 | an earlier run with i18n had 5 red of 1,356: missing `peppolId` entry, two empty lists, the "work" text; repaired |
| server-admin restore, lifecycle | 575 | none |
| server procedures | 1,480 | none |
| permissions contract | 831 | none |
| db | 4,795 | 2 in `migrate/identity.test.ts`, which expects port 5432 in a message; with the committed `.env.test` 6 of 6 |
| records | 4,295, 4 skipped | none |

The finance, isolation and following groups ran from the tree that became the head. I did not look up which the skipped tests are.

## Unproven
- Full verify, K1 to K7, browser suites, split, legacy and replica variants. kpi.json and suites.json hold main's readings.
- The rest of packages/server, server-admin and permissions, and blocks, builder, runtime, ui, apps: typecheck, lint and check only.
- No migration from an empty database and no `pnpm seed` this time.
- The later drafts were not tried on this head.
- No test sends a posting through the assistant to a real invoice: `run.test.ts` counts calls of a stand-in handler, `card.test.ts` draws the card.

## For the independent reviewer (one review with merge 6: `autobuild/reports/T15Imerge6.review.md`)
1. Money: no card without `expectedTotal`. A change that leaves the total the same (a text, two lines that even out) is still not noticed; T15IS06 has that open.
2. Permissions: the kind `invoice` in `assistant/names.ts`. It reads with the caller's store and gives no name to a caller who may not read the invoice. Does any row of the card tell more than the caller may see?
3. `card.test.ts`: the widened assertion (repair 4). An amount passes only as `amount` of a money value on the card.
4. `invoicingReact` answers for the tables `rt_invoice` and `rt_invoice_line` only. Is it true that a save of a customer or product starts no computation?
5. `events.ts` only writes events, but main's check counts it as a reader, so it registers the same reaction and is no longer pure.
6. The grounds of `settings.get` are `none`: bank accounts go to the model when a member asks. Every member may read them today.
7. DECISIONS: four merge lines of ours rewritten as change records, hashes unchanged.
8. Merge 6's point 7 is settled by main: the automatic deletion now refuses an account with posted documents (S4). The deletion by hand and the retention (S5) are not.
