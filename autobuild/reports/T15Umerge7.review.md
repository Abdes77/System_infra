APPROVED

# Review of T15U's merge 7: main `5656e4d24a` (T20D public links, TSI1, TUI08, TPO10, TUI18)

Independent review by an agent that did not see the work, 30 December 2026. Commit `d078d3b749`, parents `2cc895072e` (track)
and `5656e4d24a` (main), base `b7b7de539b`. By reading and by script only: no install, typecheck, test or database.
The approval covers the text of the merge. What the merger lists under "Still to run" is unproven, and a green full verify stays the condition for main.
Nothing but this file was written.

## MUST

None.

## SHOULD

### 1. T15U-F3: a setting, not a hole of the merge, but its default is wrong; settle it in T15US12 before `finance.tax_provider` is given to anybody

`templates/crm/objects/invoice.json:840-905`, `packages/records/src/model/typed-tables/invoicing.ts:62-74`, `packages/api-contract/src/contract/finance.ts:45,102`.

- **Why no hole.** What a portal role shows of a type is the tenant's choice, field by field. No template has a portal role, so nothing is shown
  until the tenant makes one. The creator of a link must cover the role, so a field hidden from the creator is not shared. The four values are the tenant's own and hold no key. Clause 5.9 promises nothing about them.
- **Why the default is wrong.** A field is visible unless the role lists it as hidden.
  - The account id is read in the settings only with the grant `customize` (`finance.taxProvider.get`). Its copy `tax_account_ref` on the invoice has no such guard:
    every member who reads invoices sees it (Sales and Viewer of the template hide none of the four), and so does a portal role that does not hide it.
  - A portal role for invoices made before the template upgrade that adds the fields of 1540 does not list them. After the upgrade the open links show them, and nobody decided it.
- **Consequence.** Whoever has the address of a link reads the `acct_...` id of the company, the two references and "waiting" or "failed". So the claim that no link reads
  `invoicing_tax_waits` and `tax_provider_accounts` is true of the tables, not of these copies on the invoice.
- **Repair (T15US12; not in a merge).** Hide the four from the audience `portal` in code, sessions and links alike, and test it with a role that hides nothing.
  It narrows, but it is a rule of access: a clause in `docs/contracts/permissions.md` with its record line. Decide there too whether Sales and Viewer hide `tax_account_ref`. A line in `docs/HOWTO.md` alone does not cover the upgrade.

### 2. The report describes the reach of a link wrongly in two places, and T15US12 would build its case on it

`autobuild/reports/T15Umerge7.md`, "Public links beside invoices"; `autobuild/FINDINGS.md:914`; `packages/permissions/src/portal.ts` (`linkedRule`, `restrictRecord`).

- **Credit notes.** A credit note is a record of the type `invoice`. A link to an invoice joins `id eq <invoice>` to every rule of that type, so it never shows a credit note,
  whatever the role says. The report says "only where the role's rule ties them to it". The code is the stricter of the two.
- **Links to another type.** The report speaks of a link to an invoice only. A link to a **customer** also shows invoices, where the role's rule is `customer_id eq user.portalRecord`: all of that customer's, drafts
  too unless the rule names the status, with their lines and tax rows through `via`. That is what the role says, and the form names the types shown (`shownTypeIds`), so it is meant. It is the wider way in and nothing tests it with invoices.
- **Repair (brief of T15US12).** Two cases: a link to an invoice of A (its lines and tax rows; no other invoice, no credit note, nothing of B, no member), and a link to a customer of A (only that customer's
  invoices, no drafts when the rule says so, nothing of B). One sentence in `docs/HOWTO.md`: a portal role for invoices names the status.

## Can a link reach what its tenant did not mean to show

| What | Answer, by the code |
| --- | --- |
| An invoice | Only through a live portal role that reads it, with a creator who covers the role now and may export the linked type. As linked type one record; as another type only rows whose rule is tied to the record. |
| A payment | No. `invoicing_payments` is no record type, and the portal contract has no procedure of `invoicing` or `finance`. The invoice's own `paid_amount`, `open_amount` and `payment_state` follow the role. |
| A provider account, a tax wait | Not the tables. The copies on the invoice: SHOULD 1. |
| Posting, crediting, paying | No. `readOnlyPolicy` refuses every named action but `export`, so `post` and `pay` too; the link's actor commits nothing. |
| A member | No. `posted_by` is of type `user` and hidden; owner, creator and changer are null. |
| Another tenant | No. The row is looked up by the tenant of the host and the hash, under row-level security. |
| Other links | A shared screen is opened by a signed-in member with their own policy. The code of shared screens, of the portal and of the payment page names no invoice and is main's, unchanged. |

The track changes nothing in `packages/permissions/src`, `packages/server/src/portal`, the record store or the portal configuration, so the reviewed code of T20D stands as it was read there.

## Frozen files

Approved, compared word by word with both parents:

- `docs/contracts/permissions.md` (`04e986f2…`).
  - Against main `60e3fab8…`: three importers in 6.1, "nine" to "twelve", and their sentences in 6.2. Nothing else.
  - Against the track `ec89630e…`: clause 5.9 is added whole. Nothing else. No sentence of main, T15I or T15U is gone or weaker.
- `tools/contract-frozen.json`: `frozen.mjs` and `frozen.mjs --reviewed` both answer ok for 54 files.

Not changed by this merge: `docs/contracts/tenancy.md`, `packages/permissions/test/contract/system-importers.allow.json`, `packages/permissions/test/contract/system-importers.test.ts`. They are the track's, as approved in merge 5.

Record lines: the merge line of `04e986f2…` names both parents. The line of `ec89630e…` is a change record now. The reason given is true: main's merge line of `e46387ac…` names `41d8bd72…` as a parent.
`T15Umerge5.review.md` approved that very hash. No record line of main is gone.

## Checked by script

- **Files.** Every file only one side changed equals that side. 38 paths differ on both sides; of the lines a side added, only the retitled tests, old hashes and the replaced record line are missing. No line of code or text a side removed came back.
- **Archive and run files.** Every file under `autobuild/archive` equals main's. `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` and all files of T15U equal the track's. The merger's repair of git's rename is right.
- **JSON** (26 files, the catalogs among them): joined three ways by key, no difference beyond the contract hash and the end of a list; no key twice. `client-role.extras.json`: 304 entries, none twice.
- **Tables.** 163 in the manifest: 68 `restore`, 76 `keep`, 8 `guard`, 9 `transient`, 2 `counter`, as the test now says. `portal_links` is `keep`, `invoicing_payments` `guard`.
- **Migrations.** Track 1520, 1521, 1540 to 1544; main 2001. No collision (the two `0646` of platform are main's own).
- **Isolation world and inputs.** Main's link with its token and the track's invoices, payment and US entity all stand; `portal-links.ts` and `invoicing.ts` are both among the inputs.
- **Hand-kept lists.** Contract, router, assistant rules, feature keys, export columns and the test plan hold both sides. `portalLinks.create`, `options` and `revoke` stay `never` for the assistant.
- **Count baseline.** No test has a lower count than on either side. The names that are gone are retitled tests, moved ranges of the isolation suite and stale entries.
