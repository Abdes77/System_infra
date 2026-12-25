# T15IS16b

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS16. Lines in `side-T15IS16b.lines`, the row in `side-T15IS16b.owed`.

- **The repair 16b-1 is inside** (`autobuild/side/drafts5/fault-T15IS16b-1.patch` is not to be applied again): `keepPlaces` in `post.ts` writes all places in one change, by the option `overDefault` of `writeSystemRows` in `packages/records/src/store/documents.ts`; tests in `system-batch.test.ts` and `service-place.test.ts` (1,000 lines under 5 s with the limit on).
- **Joined with the reviewed T15IS06 and with T15IS09** in `post.ts`: the answer to the poster masks every hidden column of the invoice, and `seesDocument` judges the lines.
- **Lines:** the one on how the place is written says what the code does now (one change, all or none); the correction that stood in T15IS17's lines is a line of its own here. One `- CONTRACT` line, hash of this tree; it follows T15IS10's.
- **Main's rules:** `service_place` of `rt_invoice_line` stands in `export-columns.ts` since merge 6. The field on `product` is a value of an ordinary record, no column: nothing to add. The upgrade test sends the template in parts. No screen is built, so "blocks first" asks nothing.

| What | Result |
|---|---|
| typecheck, lint, check, frozen | 0 |
| `packages/server/test/invoicing`, `crm-template`, `invoicing-upgrade`, `packages/runtime/test/invoicing`, `packages/i18n` | 537 passed, 1 skipped (KINV1's measured run) |
| `packages/records/test/documents`, `packages/config/test/templates`, the four `crm-*` upgrade files | 344 passed |
| `balance` | 0 |

**For the builder, missing against the brief:** "`docs/contracts` say exactly how far" the option `overDefault` goes. No contract names it, nor its neighbour `fillEmpty`; it stands in the comment of `writeSystemRows` and in the lines. A sentence for `docs/contracts/permissions.md` 6.2, if it is wanted there: "It writes the place over a field of a person only where the column has a default in the registry, only on lines of a draft and at the version it was read at, all lines or none." Then `node tools/contract/record.mjs` again, here and in T15IS17's base.

---

# T15IS16b, side draft: the place of a service

Base: the local commit "side T15IS16" (2923de2ab). Local commit "side T15IS16b". No step report was written, no gate, K1 or full verify was run.

## Built

- **Template**: choice `service_place`, "Where the service is taxed", on `product` (default `supplier`) and on `invoice_line` (its column). Options: "In your country (advice, repairs, consulting)" and "In the customer's country (online services, apps, streaming)".
- **`packages/server/src/invoicing/place.ts`** (new): whose word a line's place is, read from its history, and the system's write of a place taken from the product.
- **One way to the engine**: `load.ts` settles the place of a line, `compute.ts` (`placeOf`) refuses an unknown one, `tax-engine.ts` passes `item.servicePlace` for services only. Draft job, `documents.calculate` and posting all go through it. A credit note repeats its invoice's tax and copies the place of the credited line.
- **Kept**: `recalc.ts` and `post.ts` write the place on the draft's line before the figures or the posting.
- **Warnings**: `lines[].warnings` of `documents.calculate`, `warnings: [{ path, code }]` of `documents.post`; texts `invoicing:warning.*`. Two refusals: `service_place_invalid`, `service_place_not_kept`.
- `docs/contracts/permissions.md` section 6.2: one sentence, with its CONTRACT line and the frozen list (`tools/contract-frozen.json`, rebuilt by `pnpm contract:record`; after a rebase run it again).
- `autobuild/FABLE_OWED.md`: the row the brief gives.

## Amounts by hand:

Tax point 15 June 2026, SEK; goods 300.00, online service 100.00, consulting 200.00. Rates: Sweden 25 % (`se/tax.json` S25, mervärdesskattelagen chapter 9), Germany 19 % (`eu/tax.json` OSS_DE_STD, § 12 (1) UStG). Place: articles 44, 45, 58 and 196 of Directive 2006/112/EC.

- German consumer, seller with OSS: goods and online 400.00 at 19 % = 76.00; consulting 200.00 at 25 % = 50.00; total 726.00. `rate_class_from_other_country` on goods and online.
- The same without OSS: 600.00 at 25 % = 150.00; total 750.00. `no_oss_registration` on the online line only.
- German business with a checked VAT number: goods 300.00 `K`, both services 300.00 `AE` (reverse charge), tax 0; total 600.00.
- Swedish consumer: 600.00 at 25 % = 150.00; total 750.00.
- Goods with `customer` on the line or the product: the same as goods without it in all four (57.00, 75.00, 0, 75.00 on 300.00).
- One service of 100.00 to the German consumer: 119.00 with `customer`, 125.00 with `supplier` (product changed in between, own word on the line, upgrade).

## Tried

| What | Result |
| --- | --- |
| `service-place.test.ts` alone, several times | 25 of 25, about 25 s with setup |
| brief's set (`packages/server/test/invoicing`, crm-template, invoicing-upgrade, `packages/config`) with api-contract, i18n, permissions and the invoicing tests of blocks and runtime | 22,813 passed, 1 skipped (the latency reading, as before). After it only `service-place.test.ts` changed (posting through the helper, one test more) |
| invoice and CRM template tests elsewhere in the server packages | 70 files, 1,284 passed, 2 skipped (none of them of this step) |
| typecheck, lint, check | exit 0 on the final tree |
| `t15i-checks.mjs balance` | exit 1 at first: my test posted past the helper; corrected, exit 0 |
| an invoice of 1,000 new lines, all taking `customer` from the product (a probe, not kept) | the job wrote places and figures in about 59 s, with one short run per line event; a posting took 0.9 s after it, and 10.2 s where the posting had to write the 1,000 places itself |

14 planted faults, all taken out again (checksums compared): place dropped before the engine; the two values exchanged; not copied to the credit note; the product's place for a credit note; not written by the job; not written by the posting; the product over the line's own word; the caller's own rights for the product's place; `READ.line` and `NEEDED.line` without it; warnings told to everybody; goods written on; the job silent about a posting's write; a line changed after the reading. All are caught. The last one was not at first; a test was added ("goes by no line on which somebody said a place after it was read").

My own fault found on the way: the job first passed over a posting's write of a place too, so a draft whose posting was refused kept old stored figures. Corrected, with a test.

## Contradictions and deviations

1. **"A line without its own value takes the product's"**: the column is `not null default 'supplier'`, so there is no line without a value. I read from the history whether somebody said it. What cannot be told apart: `supplier` sent when the line is made (form, API, import), and `supplier` chosen before the job wrote the product's place. Such a line follows the product. A nullable column would end it (migrations are not this step's): a proposal for T15D.
2. **Help text**: a template field has none, so the meaning stands in the option labels.
3. **The system reads one field of a product the caller may not see.** A change of a permission rule, so the independent review has to look at it. Otherwise a member who cannot see products would have consulting tax on an online service, or a draft nobody of that role could post.
4. The place is written in changes of its own before the figures, because system writers refuse a field people may write. So one draft gets one version more per line that takes `customer`.
5. `packages/api-contract` and `packages/blocks/src/hooks.ts` changed: the warnings need a place in the answers.
6. Existing expectations changed because the brief changes the facts; none is looser: 8 choice fields and 9 product fields (exact counts), one more read in `calculate.test.ts`, the warning of an OSS line in `tax-engine.test.ts`.

## Open points for the reviewer

- Points 1 and 3 above. For 1: is "follows the product" the right side to err on? A shop owner who picks "your country" in the form of a new line of an online product gets 19 %, and sees `customer` on the line after the job.
- `no_oss_registration` and `local_registration_not_used` tell a member something of the company's registrations. The rate on the line tells it already; I left it.
- A posting that is refused late (locked period, no number) has already written the place on the draft. The next run of the job brings the stored figures up to date.
- A change of a product starts no job, so stored figures of a draft can be older than what `calculate` answers. `expectedTotal` guards the posting.
- 1,000 lines with `customer`: 10 s for a posting whose job never ran. Rare, but over the 800 ms target of KINV1, which measures other invoices.
- The texts of the three warnings, and whether `rate_class_from_other_country` on every OSS line is too much noise: the code comes from `packages/tax`.

## For TUI12

The choice on the product form and on the draft line (services only); on the line show what it holds after the job. Show `lines[].warnings` beside the line with `invoicing:warning.<code>`, and those in the answer of `post`.

## Not covered (out of scope in the brief)

The EUR 10,000 threshold (TOSS-F4), services to consumers outside the EU (TOSS-F6), quote and order lines.

## Left to the step itself

- The gate's `checks beside` set after the drafts below are final; the step report (take "Amounts by hand:" from here, no `Verify:` line); the independent review `autobuild/reports/T15IS16b.review.md`, which must name `docs/contracts/permissions.md` by its full path.
- After any change of `docs/contracts/permissions.md` below this step: `pnpm contract:record` and the new checksum in the CONTRACT line.
- The full verify is the one at the end of T15IS17.
- `.env.test` in this checkout points at port 5438 locally; it is in no patch.
