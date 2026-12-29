# TWS9: review of the merge at the head (25 December 2026)

Reviewed: 354ec32ef2, 7e160c7bba and c9d5242278, by an agent (Opus) that did not see the work.

**Verdict: sound after two repairs. Nothing of the other side is lost.** No finding on money or tenant isolation.

Changed frozen file: `docs/contracts/tenancy.md`. Judged under 5: right as it stands.

## Findings

| # | Severity | What | Changed |
| --- | --- | --- | --- |
| 1 | medium | `GET /api/pay/:token` answered 500, and reported an error, when the swap of a tenant restore held its change up until the time limit. Reproduced: the tenant's records lock held by another connection. | `packages/server/src/routes/payments-pay.ts`: the page `unavailable`, 503, `Retry-After: 5`. New case in `open.test.ts`, red before; it also shows that nothing is stored and that the next opening gets the same page. |
| 2 | low | `canSendEmail` stood twice: main moved it to `adapters/email-provider.ts`, the merge kept this track's copy in `adapters/email.ts`, used by `tenant-payments/notices.ts` alone. Same body today, so nothing behaved differently. | The copy is gone, `email.ts` equals the other side again, `notices.ts` takes main's. No new test: no behaviour changed. |
| 3 | low | No test said that a signed event is worked off while the workspace is restricted or shut. The code was right. | Two cases in `hook.test.ts`, green at once. |
| 4 | note | `tools/kpi/payments.mjs`: a narrower way than `NODE_ENV=test` exists (point 4). | Nothing. |

## The six points

1. **Shared files.** Every deleted line of the diff against 1d2b1d0576 was looked at: reworded titles and counts (70 keep = 67 + 3), the placeholder `{day}`, the options of the Stripe stand-in, one owner item reworded. Platform API, grants, extras, tenant tables, restore classes, isolation world, deletion (payment accounts go before the tenant's row), jobs, kinds, features, private paths and route limits hold only additions. `cron.ts` does not differ, so `door-clean` stands behind the meter's job. The one thing doubled was finding 2. c9d5242278 brings tests and a text only.
2. **Door.** `sites/door` does not differ. `countDoor` means what the callers take it to mean: the count includes this request, `allowed` is count <= max, the window is in seconds from its first count, `retryAfter` is whole seconds. A table that cannot answer throws `DoorUnavailable` within 1.5 s, and the route answers 503 and lets nobody through.
3. **Billing.** `preparePayment` refuses `restricted` and `shut`; opening a started payment, events and refunds ask no stage. `matrix.test.ts` names all four `payments.*` procedures. It covers procedures only, so the two routes are held elsewhere: the pay address by `open.test.ts` in both stages, the events by finding 3. The meter touches nothing of tenant payments.
4. **KWS20 and `NODE_ENV=test`.** It hides no limit KWS20 should meet. In the product's own code it changes only whether a sign-in without a client address is counted, and which experiment kinds exist; in the sign-in library, an origin check of its own routes. The payer's count, the door, the refund procedure and the webhook read none of it. Narrower would be an `x-forwarded-for` for each owner, through the third argument of `signInAs` in `payments-worker.ts`; the sign-in limits would then hold in the run as well. Not done: no reading would be truer, and KWS20 would have to be measured again.
5. **Contract.** `docs/contracts/tenancy.md` is TWS18's byte for byte (54433a40), as is the manifest. The record lines are true: the parents of 354ec32ef2 held 6b113b4d and 54433a40. The old line of 6b113b4d had to become a change record, because main's line 8582b69c names 3c8c2417 as a parent and a hash can be one once (`docs/HOWTO.md`, "How to change a frozen contract", 3); its clause and reason say what happened, and the text it records was the door's three rows on main's text. Nothing of this track is missing: the contract does not list every function of `platform_api` (the Calendly routes are not there either), and clause 1.2 binds the four `payment_account_*` and the three tables through `client-role.extras.json`, which names them.
6. **500 in place of an answer to retry.** True, repaired: finding 1. 503 and not `busy`, whose sentence speaks of too many requests. The webhook answers 500 in the same case, and that is right: Stripe sends the event again.

## Commands

| Command | Exit |
| --- | --- |
| `vitest run open.test.ts -t "holds the change up"` with the repair switched off | 1 |
| `vitest run` tenant-payments `open`, `notices`, `stranger`, `pay-page`; billing-stage `matrix`; email `union`; `tools/kpi/test/payments.test.ts` | 0 (178 passed) |
| `vitest run` tenant-payments `hook`; isolation `client-functions`; db `tenant-tables` | 0 (79 passed) |
| `tsc --noEmit` in `packages/server`; `biome check` on the changed files | 0, 0 |
| `node tools/checks/frozen.mjs --reviewed` | 0 |
| `pnpm check` | 0 |

Not run: `pnpm verify` as a whole, the browser suites, K1, K2 and KWS20 again (the repairs change none of what they measure), anything against the real Stripe.
