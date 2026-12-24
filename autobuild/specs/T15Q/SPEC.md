# Spec of track T15Q: a quote becomes an invoice

Part 15 of `docs/plan/BUILD_ORDER.md`, the link between M1's quotes and M2's invoices
(`docs/plan/ROADMAP.md`). The design is `docs/design/part-15.md` (sections 4.9, 5, 9); it holds
the exact names and this spec points at them. Step ids are `T15QS01` to `T15QS04`. No migration,
no online step. Branch `claude/final-build-t15q`. Needs: T15I (invoices), T10D (quotes).

## Where the track starts

- From T10D (`docs/design/part-10.md` 2.31 and the T10D template content of section 4): the types `quote` (`company`, `deal`,
  `contact` references, `status`, totals) and `quote_line` (`quote`, `position`, `product` text,
  `description`, `quantity`, `unit_price`, `discount_pct`), and the quote page in
  `templates/crm/objects/`.
- From T15I: the invoicing types, the `invoicing` contract group, `claimCommand`, the default
  legal entity, the K1 and K2 files of part 15.
- The planner compares these names with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q15.100 The procedure.** `invoicing.documents.fromQuote` (design 4.9): feature `invoicing.core`,
  reads through the caller's store only, creates the draft and its lines through the caller's store
  in one change with `claimCommand`; a repeated `commandId` returns the first answer; lines in
  another currency than the first refused (`currency_mix`).
- **Q15.101 The button.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: "Create invoice" on T10D's quote page, behind `invoicing.core`, opening
  the new draft.
- **Q15.102 Isolation and permissions.** K1 case 15 and K2 case 9 of design section 5; reviewer item 8
  (`fromQuote`) examined by an agent that did not see the work.
- **Q15.103 Documents.** `docs/ARCHITECTURE.md` (one line), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the procedure covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

After the CRM upgrade with this track and `invoicing.core` on: a quote has "Create invoice",
which opens a draft invoice for the same company with the quote's lines.

## Frozen clauses changed

None.

## Out of scope

- Changing the quote's status automatically; partial invoicing of a quote; a link field from the
  invoice back to the quote (a tenant may add one).

## Decisions taken by default

- The copy goes through the caller's store, so hidden quote fields are not copied.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15QS02, T15QS03 | "Create invoice" on T10D's quote page (itself deferred), behind `invoicing.core`, opening the new draft; `e2e/invoicing-quote.spec.ts` (a quote with two lines becomes a draft invoice) | `invoicing.documents.fromQuote` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15QS04 → T15QS02, T15QS05 → T15QS03; removed: T15QS02, T15QS03.

## Step outline

Tier and effort are suggestions. T15QS01 copies record data between types; its review is by Fable
at `high`, an agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15QS01 | Procedure | build | The contract line, handler, `packages/server/test/invoicing/from-quote.test.ts`, K1 case 15, K2 case 9. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.100, Q15.102 |
| T15QS02 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15QS03 | Documents | docs | The lines of Q15.103. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.103 |

Order: as numbered.

## Added by the designs of parts 49, 53 and 55

Added 23 December 2026 (chain C; `docs/DECISIONS.md`). Parts 49, 53, 54 and 55 make draft invoices in the
same transaction as their own rows. They all use the function below; nobody writes a second one.

- **Q15.104 A draft inside another module's change.** The body of `invoicing.documents.fromQuote` is exported
  as `createDraftInChange(c, input)` from `packages/server/src/invoicing/draft.ts`, with exactly the shape
  of `docs/design/part-53.md` 4.0; it returns the draft's id, the line ids in the order of the input, and the
  events. The procedure becomes a thin wrapper that reads the quote, opens the change and calls it.
  - It writes through the store of `c`: the caller's rights and hidden fields hold. It gives no right the
    caller lacks.
  - The caller may fix the id beforehand, so that a retry finds the draft and makes no second one.
  - A private person: `customerId` null, `buyer` filled; name, address and country are required
    (`buyer_incomplete`). Further refusals: `unknown_entity`,
    `no_lines`. `currency_mix` stays in the wrapper (Q15.100).
  - A quote without a company: the wrapper fills `buyer` from the quote's contact, as the caller may read it;
    with neither, or without name, address or country, it answers `buyer_incomplete`. This is a named change
    against `docs/design/part-15.md` 4.9, which gave a draft without a buyer.
  - What must stand or fall with the draft belongs in the same change: a claim on work to be billed, the
    caller's own link row. If the claim refuses, there is no draft.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15QS04 | A draft inside another change | build | `draft.ts`, the wrapper, `create-draft.test.ts` (every member of the shape; a private person; a fixed id used twice gives one draft; a claim that refuses leaves no draft; a caller without the right to create invoices is refused). Proven by the test and by `from-quote.test.ts`, which gains the quote without a company and is else unchanged | opus, high | fable, high | Q15.104 |

Order: T15QS04 after T15QS01, before T15QS02. The track has 4 steps.
