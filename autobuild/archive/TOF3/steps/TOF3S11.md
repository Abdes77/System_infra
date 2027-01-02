# TOF3S11 · After a cancellation: the pages, and the whole way in a browser

Depends on: TOF3S08 (the same pages), TOF3S10. Requirement Q42.306; design section 5.

**Touches:** shows money and offers the way back in; decides nothing. Sign-in, permissions, tenant isolation: no.

## Outcome

Staff set on a plan what may follow a cancellation. Who cancels reads it before they confirm. Whoever comes back after the last day finds "Go on with ..." beside buying again. A browser walks from the cancellation to the open workspace.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test apps/admin/ apps/client/`, the browser file, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.306; the closing block of `autobuild/reports/TOF3S10.md`
- `apps/admin/src/routes/plans/{plan-form,page,queries}.tsx`; how the offer form of TOF1S08 chooses "what follows"
- `apps/client/src/views/billing/{billing-page,end-dialog,end-state,subscription}.tsx` (TUI26) and TOF1S09b's part "Go on with"
- `apps/client/test/{billing-cancel,billing-page}.test.tsx`; `apps/admin/test/plans.test.tsx`; `e2e/offers.spec.ts` and TUI26's browser file of a cancellation

## Owns

- `apps/admin/src/routes/plans/{plan-form,page,queries}.tsx`; `apps/admin/test/plan-next-offer.test.tsx` (new)
- `apps/client/src/views/billing/{billing-page,end-dialog,end-state}.tsx` and the part of TOF1S09b; `apps/client/test/billing-after-plan.test.tsx` (new)
- `packages/i18n/locales/*`; `e2e/offer-after-plan.spec.ts` (new)

## Do not change

- Every procedure, the shell, its banner and what it loads, what the cancel dialog says today.

## Interfaces

- **Made of** `ChoiceRow`, `Field`, `ConfirmDialog`, `Badge` and TOF1's own part of `/billing`. `NOT FROM BLOCKS: /plans/$planKey, /billing: they exist as hand-coded pages, for staff and for a closed workspace; this step adds a field and a sentence.`
- **Staff, "After a cancellation":** "Nothing: the workspace ends" (the start), or one of the offers without an end and without a card, by title and code. A named offer that has ended since stands there marked, with what happens now: nothing. The sentence under it: the company chooses this itself, once its last paid day is over; nobody is moved. A hint when the plan lacks `billing.offers`: without it no company sees it.
- **Cancelling:** after what the dialog says today, one sentence when `nextOffer` is there: afterwards they can go on with <title>, with what it holds in the words of TOF1's part. It is not the way the button leads.
- **After the last day:** the part "Go on with <title>" beside "Buy again", each with what it gives; `SEAT_LIMIT` with both numbers and the link to the members, as TOF1 has it. Records outside the offer stay readable: said before the press.
- Other members of a shut workspace read what TUI26 shows them today; no offer is named to them.
- `First load: <kB before> to <kB after>` in the report, equal to within 0.05 kB.
- **The browser test**, on a plan and offers of its own, never `standard`: staff set the offer; a company pays, cancels and reads the sentence; the clock goes past the last day by TUI26's own means; the workspace is shut; the billing user goes on; a record of before is there, a further user is refused.

## Done when

- `plan-next-offer.test.tsx`: none, chosen, saved, an ended one, no offer that fits, each refusal, `stale`, a reader without `plans.write`
- `billing-after-plan.test.tsx`: cancelled and still open, ended, taken, refused for users, deletion begun, no offer, not the billing user, a server without the field
- the cancel dialog without a next offer is the one of TUI26, word for word
- 360 px, right to left, keyboard; after the press focus and a message a screen reader hears
- the browser test passes; the report has `Browser time: <seconds> s`, at most 20 s, and `Floor: <number of tests added>`
- no offer's name or number is in the code or a text (a search, its command in the report)
- the report `autobuild/reports/TOF3S11.md` holds `Red first:`, `NOT FROM BLOCKS:`, `First load:`, `Browser time:`, `Floor:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Does anybody read a promise that does not hold, or miss that their data is deleted when they do nothing? Is buying again still as easy to find? Is what the offer leaves out said before the press? Does the browser test go red when the workspace stays shut?

## Out of scope

- A page of its own for the offer, reminding a company later, a choice among several offers.
