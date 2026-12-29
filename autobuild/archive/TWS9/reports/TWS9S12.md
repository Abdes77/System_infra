STATUS: DONE

Verify: exit 0 in 1552 s (`bash autobuild/steps/tws9-verify.sh TWS9S12`; 1,620 test files, 62,924 tests passed, 0 failed, 53 skipped; no file edited during it, and only this report written after it).

A payment now has one address, derived from the tenant and the payment, so the same command always answers the same one. It makes a page for an hour, counts strangers first, and otherwise shows a sentence and the way back.

## Done when

| Item | Proof |
| --- | --- |
| prepare.test.ts | 66 tests pass. "in this order: the input, the command, the key, the stage, the account, the addresses" makes everything wrong at once and puts it right one by one; each code also has a test of its own that compares the rows and events before and after. "answers whatever became of the tenant" repeats a command with the feature off, the account closed and the tenant shut (then twice at once from two connections) and after the payment expired: the same address each time. Tokens differ by payment, tenant, key and label; no token in clear in five tables; the walk of the imports reaches neither `provider/`, `billing/` nor `auth/` |
| open.test.ts | 36 tests pass, with one for each row of the table. "is the same 404" covers A's token on B's host, on the app host and with a preview tenant, and one made with the right key under another label. `restricted` and `shut`: no new payment, and the payer of one begun before gets his page. The three killed processes of pay-child.ts still end with one session |
| seams as shipped; a counter that refuses | "get nowhere with the seam as it is shipped" (429, nothing asked at Stripe) and "every address, with the seam as it is shipped" (`not_own_address`). "get 429 when there are too many, the same for a guess and for an address that works" |
| one run looking for the token | "is in no line of the log, no report, no audit row, no event and no answer": 404 of the host stage, of the route and of a wrong method, 429 of the limiter and of the counter, 503 with Stripe down, 500 with the database connection killed inside the change, 500 with an error that quotes the whole address, 303 and 200. Both headers on every answer. The reports are read from a server in Sentry's place |
| payments-tables.test.ts | 102 tests pass. `pay_token_hash` and `pay_until` never change, `session_url` is set once, as `erp_client` |
| the step's `pnpm test` command | exit 0: `Test Files 27 passed (27)`, `Tests 1950 passed (1950)` |
| dry run of KWS20, 150 histories | exit 0, `never met: nothing`, `{"paidWithoutEffect":0,"effectWithoutPayment":0,"foreignAccount":0,"refundedBeyond":0,"wrongState":0}`; autobuild/kpi.json and docs/KPI_LOG.md unchanged |
| the gate's commands | `tws9-par.sh` with typecheck, lint, check and the dry run: four times `ok`, exit 0. The grep for `payment_tokens` and `opens_until` finds nothing. No contract file and nothing under e2e changed. `tws9-verified.mjs` needs this report, so it was not run |

A state without a sentence does not compile: with the line `expired` taken out of the catalog, `tsc` fails in pay-page.ts (TS2322). The line was put back.

Tests changed: each states a rule that the repaired spec replaced.
- packages/db/test/payments-tables.test.ts, tenant-rows.ts, tenant-tables.test.ts (Q45.903, Q45.904):
  - Removed with the table of tokens: its test, its rows in the tests of rights and indexes (three tables, 41 `keep`), and the two cases about an end before the opening.
  - The test that a child row does not wait for a payment locked `for no key update` now inserts an event in place of a token.
  - A reference has at most 100 characters and the form of an id (was any text up to 200).
  - `session_url` moved from the columns that may change to those set once.
- packages/server/test/tenant-payments/prepare.test.ts (Q45.904):
  - Removed: "keeps the ten newest addresses" and "neither waits for the other to remove the oldest addresses". There is one token.
  - "with another address, and both work" is now "with the same address".
  - Feature off and account not ready are answered `account_not_ready` (were thrown `payments_off`, `payments_not_ready`).
  - The address lives 1 hour (was 22 and 23). Lines carry `kind`. Two cases of texts the database cannot hold moved from the reference to a line's name.
- packages/server/test/tenant-payments/open.test.ts (Q45.904, Q45.908): where the browser was sent to `success_url` or `cancel_url`, it now reads a sentence. A payment with a page is `late` after its hour (was still sent on). 503 is a page (was JSON). Log lines begin with `/api/pay/:token` (was `payments pay`).
- packages/server/test/tenant-payments/look.test.ts (Q45.911, Q45.904): a payment nobody opened ends 65 minutes after its start (was 23 hours and 5 minutes); one still open at Stripe is looked at after the end of its page (was every 2 hours).
- packages/server/test/tenant-payments/apply.test.ts (Q45.904): the address asked for inside a handler is the same one.
- Only set-up, for the six handlers, the new columns, the key and the seams: support.ts, payments-rig.ts, pay-child.ts, isolation-inputs/payments.ts, isolation-jobs/payments.ts, tools/kpi/payments.mjs, tools/kpi/payments-worker.ts. The KPI harness takes 200 from the pay address too (a sentence, when the feature was switched off); a history without a page still ends the run.

Seams: packages/server/src/tenant-payments/seams.ts
- TWS18: `noCounter`, lines 22 to 25, is replaced by `countDoor`. The route gives it `pay:<tenant id>:<HMAC of the sender>` and 60 a minute.
- TWS1: `noAddress`, line 26, is replaced by its lookup. It gets the tenant and a hostname in lower case without a port.
- Until both are in, a hosted deployment starts no payment and opens no address.

UI deferred: none. The page of the pay address is the plain one the brief describes, without style or script.

For the reviewer:
- With an error of the counter or a refusal the page has no link, because the payment is not looked up then.
- The sentence `late` does not say that nothing was charged: a page opened before may still be paid for 35 minutes, and that money is taken as before.
- `forgetPayer` on a payment that is still `started` changes the request to Stripe. If an opening was killed before our commit, the next one gets `idempotency_error`: a sentence and the alarm `session_refused`, no second page.
- The token is in the path, so the access log of the hosting company sees it. Nothing in this repository can prevent that; the address is worth something for an hour only.

Deviations:
- Q45.911 names the lock "before it opens a session". The route decides under the lock after Stripe answered, as the brief says; the DECISIONS line is there.
- The billing stage is not asked when an address is opened, so `shut` can finish a payment too; spec and brief name only `restricted`.
- The events of looks lose amount and currency already here (TWS9S13 names it), because the end of a payment nobody opened is one of them.
- The look every 2 hours while a page is open is gone: every page ends within 95 minutes, so that time was never reached.
- Outside "Owns": new middleware/private-paths.ts (the one middleware for the list of paths, one line in app.ts besides its import) and new tenant-payments/pay-page.ts.
- An error of the route is now also reported (`reportError`) under `/api/pay/:token`; before, it was only logged.
- The reasons are in docs/DECISIONS.md, 13 lines `TWS9S12`.

Not confirmed: nothing was compared with the real Stripe, and neither the count over all processes nor a real address of a site can be shown before the seams are filled. The type check of the repository covers `src` only; the tests of this step were type-checked by hand once, before their last edits, and the four errors left are in lines this step did not write.

Search for existing code (rule 14): none needed outside. HKDF and HMAC are Node's own; `escapeHtml` and `textDir` of `@erp/print` and `catalogText` are reused. Nothing was copied.

Skipped: no live check belongs to this step.
