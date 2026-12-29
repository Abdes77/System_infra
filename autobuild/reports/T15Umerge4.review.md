APPROVED

# Review of T15U's merge of main 5067f0a71 (merge 4)

Independent review by an agent that did not see the work, 29 December 2026. Merge `d8cf53c31` (parents `a4774ff9d` the track,
`5067f0a71` main), repairs up to `5e6b28089`. No MUST. Nothing but this file was changed.

## Findings

### SHOULD 1. Payments are not kept at a deletion, and the rule that held posting back is now met

`packages/server-admin/src/lifecycle/retained.ts:45` (`RETAINED_ON_DELETION` is empty), `autobuild/steps/NEEDS.md` (row "T15IS17 point 4", "not yet", and "Hard rule").

- **Whose fault.** Not this merge's, and no gap of the design: design part 15 (section 10, the line on T11F) asks for `invoicing_payments` in that list, and T15IS17
  point 4 plans it for the moment S5a is in the tree. This merge brought S5a, so that moment is now.
  `node autobuild/steps/t15i-checks.mjs retention` is red on this head for that reason (and for the line owed to T12I). The merge's report does not
  name the planned step or the red check; it leaves the point to "T15I or the owner of S5a".
- **What breaks today: nothing.** No code writes `tenant.invoicing_payments` (in `packages/*/src` only the schema, the manifest and the export columns name it);
  `post.ts` sets `paid_amount` to 0. The deletion itself works: the purge takes its tables from the catalog.
- **What breaks from T15IS10 on.** A deleted account keeps an invoice that says "paid 500" and loses the day, method, reference, and the voided
  payments with their reasons. `documentsUnchanged` does not see it: it compares documents and stored files, not payments.
- **Why it matters now.** The hard rule allows posting as soon as S5a is in `main` and released. It says nothing of payments, so nothing holds them back any more.
- **Repair (T15I, not this merge).** Plan T15IS17b as NEEDS.md says: the entry, platform migration 1522 (its kinds beside the three of 1517), the
  expiry by `counted_from`, the count compared inside `closeTenantUnless`, the test with a voided payment. Until then add to the hard rule:
  `invoicing.payments.record` is released to nobody before T15IS17b. Set the row in NEEDS.md to "there".

### SHOULD 2. The row of `invoicing.documents.calculate` must change with T15US11

`packages/server/src/assistant/rules/invoicing.ts:21`. `read` is right today: `calculateInvoice` loads with `vat: 'draft'`, writes nothing and asks nobody.
With `quote: true` it would call Stripe and use the daily cap unasked. The merger wrote this into the brief of T15US11; it is a condition of that step.

## Judged in order

- **Tenant isolation.** The world only gained (invoice, line, US entity). "work" became "invoiced hours" because the old text was the beginning of another
  text; the sentinel is still in it. `not-compared.test.ts` is main's stricter form with its case on the guards. The six new procedures each have a swap of A's and B's ids.
- **Assistant rows.** `assistant-actions` is green: 342 procedures, each with a row. The six new ones:
  - `documents.post` is `never`: allowed by docs/HOWTO.md for a name that begins with `post`, and the stricter choice. No `page`, as there is no screen yet.
  - `settings.set` and `taxProvider.set` are `always`. The version makes a repeat a conflict. A page set to null gets words on the card; the other members get a line each.
  - `taxProvider.get` says `none`, but has a grant, so it runs as `overflow` (case F-67). `settings.get` holds no record id and no record's value.
  - `IDS_SHOWN` for `peppolId` is true: it is an address in free text. A value that is a record's id would be shown as typed and reads nothing.
- **Reaction.** `invoicingReacts` answers for the same two types `recalcInvoices` goes on with, by the same `invoicingTypes`. The job returns for every other type, product and
  customer included. It leaves the features out, which is the safe side. The name is in `REACTION_NAMES`, and `assistant/index.ts` imports all three files.
- **`grounds.test.ts`.** Not loosened. The expectation "every type is json" is replaced by reading the typed tables too, so more ids and texts are checked. The
  one new entry of `EMPTY` is on a row that is `overflow`.
- **Contracts.** `tenancy.md` is main's file with two exceptions added to 1.4; `permissions.md` is main's with two importers and their sentences in 6.1 and 6.2,
  and 5.7 whole; the other two are the same on both sides. The four rewritten lines keep hash and parents, main's merge lines do name the shared
  parents, and all four texts were found in git. No hash of either side's record lines is missing. `frozen.mjs --reviewed`: 54 files, ok.
- **Deletion and retention.** `documents.ts` writes `to_jsonb` of the document and of the children in the registry, so the columns of 1540 and the rows per
  jurisdiction are kept. `tax_transaction_ref`, written after the posting, raises the version, which the last comparison sees. The index of 1518 stands
  beside 1540. Settings, waits and provider accounts need no keeping: the invoice carries `payment_account`, the seller and `tax_account_ref`.
- **Restore.** `swap.ts` differs from main in one local name; both guard checks are there. `VERSIONED`, `EMPTY_FORMS`, `REMOVALS` and `REPLAY_REQUIRED` hold both sides'
  entries (`intake_projects`, `intake.stop`, `invoicing_settings`, `tax_provider_accounts`). The case that asks the catalog (merge 3's SHOULD 1) is kept.
- **Export.** Columns compared by script with every migration 1500 to 1544: none missing.
- **`history.ts`.** Main's; the only difference to the track is where `writeVersions` stands. `packages/records/src/store` equals main's.
- **Registration.** Jobs, contract, procedures, feature keys (`feature-keys.ts` too), the stage matrix and the helper plans have both sides. `invoicing.recalc` names its account.
- **Draft of T15US05.** Not damaged: migrations 1540 to 1544 and `templates` are unchanged since `a4774ff9d`, and its columns are in the schema, registry and export.

## Compared

- `git show --remerge-diff d8cf53c31` for code, tests, tools and catalogs, and the diff of the later commits.
- A script over the 191 files both sides changed: lines a side added that the head lacks, and lines a side removed that came back. What is left is a
  newer text of the same passage, a changed count or title, a line the track extended, or an older KPI reading. No guard, case or limit is lost.
- Files only one side changed that differ from it: 12, each explained by the merge's repairs, the assistant's rows, or a T15D hand-over script main had deleted.
- For the documents: the record lines, and the lines missing from docs/DECISIONS.md. The other long documents only through the script.

## Run (single files)

- `reactions`, `grounds`, `card`, `rules`, `tenant-tables`, `not-compared`: 227 passed.
- `lifecycle/documents`, `restore/record-version`, `export-secrets`, `documents/tables`, `documents/triggers`, `documents/registry`: 133 passed.
- `close-writes`, `lifecycle/delete`, `finance/tax-provider`, `permissions/test/contract`: 876 passed.
- `assistant-actions`, `frozen --reviewed`, `migrations`: ok. `t15i-checks retention`: red (SHOULD 1).

Not run: `pnpm verify`, K1, K2, K4, the browser suites. They are still owed on this head.
