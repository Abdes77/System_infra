# Review of TOF1S04: a trial without a card, in the browser

Two small gaps in the tests, both closed. No product code changed; no protected path is touched.

## Problems found

1. **Medium: the first counts were read too late.** The test read `GET /mock/counts` after the terms were on the page. A customer made by the sign-in or by reading the terms was then part of the number compared with. The counts are now read before the first page of the signup (`e2e/signup-trial.spec.ts`; one line in `docs/DECISIONS.md`).
2. **Low: the case of the new route compared two of its numbers with the stand-in's own state**, and could not tell subscriptions from invoices if both were 1. It now expects plain numbers and adds a renewal, after which there is one subscription and two invoices (`tools/stripe-mock/test/counts.test.ts`).

## The first question: does the file go red?

Each change was made by hand on the reviewed page, run alone with the changed test, and taken back.

| Change | Result |
| --- | --- |
| The terms taken out of `terms-section.tsx` | red: expected "Total for 2 seats: €20.00 per month", received the heading alone |
| The server makes a customer whenever it reads the price for the terms | red: `customers` expected 0, received 3 |
| The server makes a customer when the mailed code is confirmed | red: `customers` expected 0, received 1 |
| `createCustomerOnSignUp: true` in `billing/plugin.ts` | **green**, see below |

With that last switch the server's library first asks `GET /v1/customers`, which the stand-in does not know; it writes an error to the log, and no customer is made. So the counts show what the stand-in holds, not a request it refused. This is within the brief (it asks for what is held), and the switch is off in the product. It is left as it is.

## The second question: the seed, and what stays behind

- Days, users, records, the card and what is left out are read from `START_OFFERS[0]`; none of 14, 10 or 10,000 is typed. The price (10.00) and the 2 seats are the test's own.
- After the run with the other two files the database held no active offer, and `standard` was the only public plan. What stays is an ended offer, a retired plan, a workspace and a price under a unique key, as `plan-and-settings.spec.ts` leaves them.

## Also checked

- All five parts of the brief's walk are asserted, the terms before the button is pressed.
- The new route is additive, and its line stands in the header comment.
- No secret, no address of a person, no pause of a fixed length, no retry. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- The two lines of the build in `docs/DECISIONS.md` stand beside those of TOF1S02, not at the end of the file. Left there; the line of this review is at the end.

## Commands run on this tree

| Command | Result |
| --- | --- |
| `pnpm test:e2e e2e/signup-trial.spec.ts`, three times, each on a fresh database | passed: 9.3, 9.8 and 9.3 s |
| `pnpm test:e2e` with `plan-and-settings`, `signup-trial`, `signup` and a temporary copy of the walk that runs last | 7 passed; the copy is deleted |
| `node tools/checks/e2e-gate.mjs` | ok |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 |
| `pnpm test tools/stripe-mock/ packages/server/test/billing/ packages/server/test/signup/` | exit 0 |

Not run: the whole `pnpm verify` and the whole browser suite, as the brief says.
