# TOF3S02 · Running trials and figures on staff's page of offers

Depends on: TOF3S01. In `main`: TOF1S08. Requirements Q42.301, Q42.302.

**Touches:** none of money, sign-in, permissions, tenant isolation.

## Outcome

On `/trials` staff see beside each offer how many signed up, how many companies there are and how many pay, and on a second view every running trial with its last day, the nearest first, with a way to the customer.

## How this step is worked

- What the permission check refuses stays refused: stop that action, name it in the report, do not reach the same change another way. Source files by Edit and Write, never by a script that writes their text.
- The repository is public: no secret, no person's address, no account of how a limit could be passed, in code, tests, reports or commit messages. People are "they".
- Stripe is the stand-in only (`tools/stripe-mock`). Nothing is bought, no key is asked for, no lookup key is moved, nothing goes online.
- **Tests first:** write them, see them fail for the right reason, then build. The report has a line `Red first: <file>: <what failed>`.
- Long runs detached, output in `.tmp/`. Your runs: the new tests, `pnpm test apps/admin/`, `pnpm test:e2e e2e/admin/plans-offers.spec.ts`, typecheck, lint, check. The gate runs the tests of the touched packages.
- The whole `pnpm verify` is not run in this step, neither by you nor by the reviewer; it is due at the next third step.
- `autobuild/SPEC.md`, this brief and the code disagree about a name: the code of `main` is right. They disagree about a rule: `STATUS: BLOCKED` with the case.

## Read

- `autobuild/SPEC.md`: Q42.301, Q42.302; the closing block of `autobuild/reports/TOF3S01.md`
- `apps/admin/src/routes/trials/{page,queries,offer-form}.tsx` as TOF1S08 left them; `apps/admin/src/views/tenants/list.tsx` (a list in pages), `views/page-parts.tsx`
- `apps/admin/test/trials.test.tsx`, `trials-link.test.tsx`, `staff-page.tsx`; `e2e/admin/plans-offers.spec.ts`

## Owns

- `apps/admin/src/routes/trials/{running,figures}.tsx` (new), `page.tsx`, `queries.ts`
- `packages/i18n/locales/en.json` (`admin:trialsPage.*`) and `ar-XB.json` by `pnpm i18n:test-language`
- `apps/admin/test/trials-running.test.tsx` (new), cases in `trials.test.tsx`; `e2e/admin/plans-offers.spec.ts`

## Do not change

- The server, the contract, `offer-form.tsx` (S05), every other route.

## Interfaces

- **Made of** `StaffPage`, `TableBox`, `Table`, `Badge`, `PageState` and the view switch other staff pages use. No new block and no new page: `NOT FROM BLOCKS: /trials: a staff page over all companies that exists as a hand-coded page; this step adds two sections.`
- **Figures:** three columns on the list of offers, asked in one request after the list; the list never waits for them. Not there yet: a placeholder of the same height. Failed: a dash with the reason as its text, and "Try again"; the offers stay usable. The offer's drawer has the numbers per version.
- One sentence under the table says how is counted: a company that took another offer later counts at both, a refused trial is a signup only, deleted companies are left out.
- **Running trials:** company (a link to `/tenants/<id>`), plan, offer and version, card or not, last day by `formatDate`, and the days left as words with plural forms. "Show more" for the next page, no counting of all. The view, the offer and the card filter stand in the address. From an offer's row one press leads to its running trials; an offer without an end has none and says so.
- Extending stays on the customer's page; the row leads there.
- The two new files load with the route `/trials`, not with the shell of the staff app.

## Done when

- `trials-running.test.tsx`: loading, empty, error, one page, more pages, both filters from the address, back and forward, no right to read, a link to the customer; days left for today, tomorrow and 13 days
- `trials.test.tsx`: figures arrive after the list, fail without taking the list away, are zero, and stand per version in the drawer
- 360 px, right to left and keyboard: no sideways scrolling of the page, focus stays after "Show more" on the first new row, the table has a name for a screen reader
- the browser journey opens both views once and finds the company it made on a trial; the report has `Browser time: <seconds> s` for what this step adds, at most 6 s
- the report `autobuild/reports/TOF3S02.md` holds `Red first:`, `NOT FROM BLOCKS:`, `Browser time:`, `Deploy:`, `Not verified:` and `## Closing block`
- every short command of this step in the plan exits 0

## For the reviewer

You did not see the work. Would a member of staff read the three numbers right without asking? Does the page still work when the figures never come? Does a filter survive a reload and a shared address? Is a colour, a side (`left`, `right`) or an English word written into the code?

## Out of scope

- An offer's price (S05), charts and figures over time, a download, the links of TIP5.
