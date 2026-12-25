STATUS: DONE

Verify: exit 0 in 1264 s

Attacks: 12 numbered attacks in 18 cases, none got through. No product file changed and there is no new finding. What stays accepted is in the last column of the table in `docs/THREAT_MODEL.md`.

## Files

- `packages/server/test/isolation/payments.test.ts`: the attacks (K1)
- `packages/permissions/test/matrix/part-45-payments.test.ts`, `part-45-payments-oracle.ts`: the matrix (K2)
- `packages/server/test/tenant-payments/office.ts`: a paying tenant with signed-in people of given grants, used by both
- `docs/THREAT_MODEL.md` (new last section), `docs/DECISIONS.md` (five lines)
- written by the tools: `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`

## Done when

| Item | Command | Result |
| --- | --- | --- |
| Tests of the step | `pnpm test packages/server/test/isolation/payments.test.ts packages/permissions/test/matrix/part-45-payments.test.ts packages/server/test/tenant-payments` | 18 files, 963 passed. 18 cases are titled `TWS9 attack <n>:` (numbers 1 to 12), the matrix file has 301 tests, 288 of them matrix cases |
| K1, K2, KWS20 | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict` | exit 0. k1 151.2 s of 240, k2 56.1 s of 100, payments 173 s of 280. K1: 2,603 cases, 0 failed, 99 of 99 tenant tables, 229 of 229 procedures, 53 of 53 jobs. K2: 13,304 of 13,304. KWS20: five zeros |
| Findings | `node tools/checks/findings.mjs --schema`, `--report`, `--closed TWS9S09` | each exit 0. No finding of the track exists |
| Threat model | section `## Payments by a tenant's own customers (track TWS9)` | 12 rows: threat, guard, test, what remains. It names both points the brief asks for |
| Checks | `tws9-par.sh` with typecheck, lint, check | all three ok. The first lint run found formatting in my files; repaired before the full verify |
| Full verify | `bash autobuild/steps/tws9-verify.sh TWS9S09` | `VERIFY-END exit 0 in 1264 s`; 65,152 passed, 0 failed, 53 skipped. No code changed after it started |

`tws9-verified.mjs` reads this report, so I could not run it before writing it.

**Time.** Alone, the attack file takes 10.0 s of test time (limit 15) and the matrix 3.5 s (limit 10), both as measured in the full verify. Both also pass with separate databases (`ERP_TEST_ENV=split`).

## The attacks

| # | Attack | Result |
| --- | --- | --- |
| 1 | Signed events of A's account that name B's session, intent or payment id, and one of B's account that names A's session | Every row of B and C is as before, and Stripe is not asked about their accounts. Three event types (refund, dispute, failed refund) on B's intent answer 500, see below |
| 2 | A pays, disputes and refunds a page of its own that claims B's payment | Nothing in B, nothing in A |
| 3 | A page by hand for less, in another currency, for a payment that has a page; a cheap page that ends unpaid; an event of test mode against a live key | At most `differs`, `paid` never called |
| 4 | Changed body, no signature, the billing secret, the platform's key as secret, a signature 301 s old, a changed time; five deliveries of one event | 400 each and nothing read; one effect |
| 5 | B's address on A's host, on the app host, with a preview tenant; other labels, keys and ids; 20 guesses through the app and 1,000 through `openPayment` | One and the same 404 |
| 5 | The address after a cancel and in three windows; after payment; after its hour; account limited or replaced | One page; afterwards a sentence and no redirect |
| 5 | The seams as shipped; a counter that refuses or fails | Counted, and no payment starts; 429 and 503, the same for a guess and a real token |
| 6 | `payments.refund` and `acceptPayment` by A with B's payment, B's command, C's payment | `NOT_FOUND`; B's command on A's own payment is A's own refund |
| 7 | `disconnect` and `connect` naming B's account in body, headers and country | Only A's own account is touched; the new one carries A's tenant id |
| 8 | Late events of the account A gave up; a page on the new account for a payment of the old one; events after the tenant was deleted | A's old payment is worked off alone; the page pays nothing; nobody's rows change |
| 9 | Two administrators at once, with and without a refund by hand | One fits, the other gets `refund_too_large` |
| 9 | A refund Stripe made without our hearing of it, then forgotten keys; three clicks at once | One refund at Stripe |
| 9 | Acceptance beside a refund, twice at once, after the money went back with the event lost | `paid` at most once |
| 9 | Old looks stored last; a look that fails between two good ones; a dispute already won | Nothing goes back |
| 9 | A wrong platform key; a revoked account | Only that tenant's account changes |
| 10 | Support session, sign-in of 16 minutes, member without `customize` | As the brief says |
| 11 | Plain SQL as `erp_client` and `erp_admin` | 42501 for all of it; B's rows are not there |
| 12 | Planted marks in logs, reports, audit rows, events, job failures and answers of the whole run | None found; rows nobody of the tenant caused hold ids and codes |

**The 500 in attack 1.** Stripe refuses to say whose the intent is, and our hook then answers 500. Only someone with the webhook secret can make such an event, and nothing is stored. I left it, because a 200 would hide a wrong platform key.

## Do the tests notice a missing guard?

I took guards out one at a time, ran the file, and put them back.

- **Attack file, code:** 32 guards or rules removed or broken. 29 are noticed. Seven were missed at first, so I made the cases sharper: the account of an event (two places), the look before a refund, the order of looks for disputes, a sum in an event, a token in a log line, a random refund key.
- **Three are still not noticed:** the session check in `mismatchOf`, the `session_id is null` in `findPayment`, and the stop after a repeated event id. I read these as covered by a second guard behind each (the first two back each other up, and the facts allow an effect once). I did not remove both layers together to prove it.
- **Attack file, database:** both guard triggers off, `update` on the accounts granted to `erp_admin`, `delete` on events granted to `erp_client`: all four noticed. The local test database was put back and checked.
- **Matrix:** 6 of 6 noticed (grant, stage exemption, feature, fresh sign-in, support session).

## The money path, read as a whole

I read all product files of the track: `tenant-payments/**`, both routes, the procedures, the contract and migrations 4530 to 4533.

- **Stripe's word as proof:** a payment is settled only from a look, never from an event or from the answer to a sending. The one other proof is a clear refusal of a refund, and it counts only when no earlier try was unclear.
- **TWS9S17 (`saysMore`):** besides its tests I ran a simulation of my own on `mergeFacts`: 60,000 random histories with overlapping looks whose parts were read at different moments. Total, sum told to the purpose, dispute and state of our refunds were right in all of them. It is not in the repository.
- **Lock order:** the payment is locked first everywhere, always `for no key update`, and no call to Stripe runs inside a transaction.
- **Exceptions:** two gaps, both accepted in the threat model. An account can be bound or closed without its audit row, because two databases are involved. An alarm can be stored and not sent.
- **Old and new code at once:** a page request that differs between versions ends in Stripe's `idempotency_error`, a sentence and an alarm; nobody is sent to that page.

## Deviations

- The matrix crosses all four procedures with the three stages, not `payments.refund` alone: 288 cases.
- `office.ts` is outside "Owns". It avoids writing the same tenant twice.
- `docs/security/findings.json`, its lock and the `- Security:` line are unchanged, since there is no finding.
- The new KWS20 row in `docs/KPI_LOG.md` says `TWS9S08b`: that is the tool's own label for the step.
- Rule 14: nothing searched, the step is specific to this platform.

Tests changed: none.

Skipped: nothing.

## For the chain session

- **TWS10:** `acceptPayment` sees no session. The procedure that offers it must call `assertMoneyActor` and carry the grant `customize`. Code that changes an order and its payment in one transaction should lock the payment first, as the event handlers do; the other order can deadlock.
- **TWS9S10:** subscribe the webhook at Stripe to the event types of the table in Q45.905 only. Every other type about one of our payments leaves an audit row that is kept for years, and a payer's failed card attempts would be among them.
- **Hosting:** the request log of the hosting provider holds the path of `/api/pay/<token>`, which our code cannot change.
