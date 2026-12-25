STATUS: DONE

# TWS9S13: States and events, by the repaired spec

Verify: exit 0 in 1555 s

That run had 1,594 test files passed and 27 skipped, 63,000 tests passed and 53 skipped (`.tmp/tws9/verify-TWS9S13.log`). It was the second full run. The first ended with exit 1 after 1424 s: two tests about the new mail (`auth/emails.test.ts`, `email/union.test.ts`), repaired since. No code changed after the second run began. Attempt 2 wrote this report again and changed no code.

## Done when

- **vercel.json: `no-referrer` for `/api/pay/<token>`, the old value elsewhere.** New case in `tools/build/test/functions.test.ts`: it applies the routes Vercel's own `@vercel/routing-utils` makes of the file to the pay address and to ten other paths. `F-07-headers.test.ts` is unchanged and passes. `node tools/verify.mjs --only check`: exit 0.
- **facts.test.ts.** Every sequence of up to five looks, for our sum (9 looks) and for another sum (7), opened or without a session: state, sum, refunded sum and dispute are the same in every order, each move happens once, an earlier look never changes the dispute, a look about something else never counts. Money after `expired` and after `failed` has cases of its own.
- **apply.test.ts, hook.test.ts.** `hook.test.ts` runs nine lines of the table from the signed event to state, handler, event row and notice, once with each event repeated and once swapped and twice; also other event types, two tenants, and ids and codes only in audit row and outbox.
- **look.test.ts.** A lost event of a waiting payment (paid, failed, a lost job, 14 days); access taken away for less than a day, for a day (by the look and by the daily run), not `closed`; an account only disconnected is still worked off; a handler that throws at that end does not hold up the daily run.
- **A look that began first and is stored after a failed look or a mismatch.** `apply.test.ts` ("looks that are stored in another order than they began") and `look.test.ts` ("a look that began first and is stored last"), in both orders; also a clock that was set back and ten looks at once.
- **open.test.ts.** The page for `waiting` and `differs`, and for a paid payment with an open dispute.
- **`payments.tell`.** `notices.test.ts`: each admin gets one mail for each code, also when the job runs twice and when one address fails first; with `notifications.inbox` one notice and no second mail from here; without a mail provider one alarm; without an admin one alarm; from the event of Stripe to the mail. Its isolation entry is in `isolation-jobs/payments.ts`.
- **The tests of the step**, the whole command of the brief plus `tools/build` and F-07: 47 files, 2,297 tests passed. After a later change of `look.ts` and of the mail their tests were run again, and the full verify covers the final code.
- **KWS20, dry, 150 histories, `--gate`: exit 0**, twice. First run: `{"paidWithoutEffect":0,"effectWithoutPayment":0,"foreignAccount":0,"refundedBeyond":0,"wrongState":0}`. The second ran after the last change of the payment code, in `tws9-par.sh`, which prints only `ok`.
- **The gate's commands**: `ok` for typecheck, lint, check and the KWS20 dry run.

## The spy in hook.test.ts

`platformApi` is now wrapped for the whole test file, so every lookup of an account is recorded, whatever object makes it. I tried it by looking the account up in `routes/payments-hook.ts` before the signature check: the test failed with eight lookups. The route was put back and has no diff.

## Which of two header rules wins on Vercel

- Vercel's page on `vercel.json` (https://vercel.com/docs/project-configuration/vercel-json) does **not** say it. It only says that rules under `headers` do not stop at the first match.
- The page on `headers` of Next.js, also by Vercel, does: "If two headers match the same path and set the same header key, the last header key will override the first" (https://nextjs.org/docs/app/api-reference/config/next-config-js/headers).
- The installed `@vercel/routing-utils` 6.6.1 turns each rule into a route with `continue: true`, in the order of the file. The local dev router in the npm package `vercel` 39.3.0 writes a later value over an earlier one.

So the later rule is used. **Not proven on a hosted deployment**: after the first deployment, `curl -sI https://<workspace host>/api/pay/x` should show `referrer-policy: no-referrer`.
For the header `Cache-Control` Vercel documents that a function's own value wins over `vercel.json`; for other headers I found no statement.

Tests changed:

| Test | Old rule | Requirement |
| --- | --- | --- |
| facts, apply, hook: another sum or currency | a mismatch with the alarm `amount_mismatch`, state `started` | Q45.905, `differs` |
| facts, apply, hook, look, refunds, open, payments-tables: a dispute | the state `disputed`, a count of disputes that never falls | Q45.903, Q45.905: `dispute` beside the state |
| facts, hook, look: a finished page whose money comes later | stays `started`, no handler | Q45.905, `waiting` |
| hook: other event types, `charge.refunded` | ignored | Q45.905, "any other: noted"; `charge.refunded` causes a look |
| hook: the owner's own cheap session | the payment stays open and can still be paid | Q45.905, `differs`; the session is taken over |
| apply: payloads and audit rows | with sums and currency | the track's rule, ids and codes only |
| payments-tables: guard, checks, index | limit by the amount of a paid payment, look index for `started` | Q45.903, `received_minor`; looks go on for `waiting` |
| prepare, procedures/payments, provider | without the new fields | Q45.903, the contract for callers |
| tools/stripe-mock | a refund sends `refund.created` alone | Q45.905, `charge.refunded` |
| tools/kpi/test/payments | the states above in the books | Q45.905 |
| email/union.test.ts | list of all callers of `sendEmail` | its own rule: a new caller is added with its choice |

`notifications/kinds.test.ts` and `render.test.ts` gained cases for `{day}`. The rows planted by the isolation suites say what came in. No other test was removed or loosened.

Deviations:

- `canSend` had a third copy in `jobs/notifications-digest.ts`. All three uses now share `canSendEmail` of `adapters/email.ts`.
- `amount_mismatch` stays for one case: a page that was paid later shows another sum. Nothing is merged and the operators get the alarm.
- A second dispute that opens while one is open changes nothing and is not told again. The brief tells the admins when `dispute` changed.
- Stripe gives `due_by` 0 where the bank takes no answer. The mail then has no sentence with the day, and the notice says "none given".
- The isolation world has the notification centre, so the isolation entry covers the notice. For the mail, `notices.test.ts` shows that a payment of another tenant tells nobody.
- KWS20 counts more under `wrongState`: the dispute, and the sum and currency that came in. Its purpose does not count the new handlers yet (TWS9S15).
- Eleven lines in `docs/DECISIONS.md`.

## For later steps

- TWS9S14: `payments.refund` still refuses a payment that `differs` with `payment_not_paid`, and `settleRefused` still writes its amount.
- TWS9S10: `docs/ARCHITECTURE.md`, section "Tenant payments", still lists `disputed` as a `PaymentState`. The endpoint of the connected accounts at Stripe also has to send `charge.refunded`.

## Existing code (rule 14)

Nothing generic was written, so no package was searched for. Used: the installed Stripe SDK, `notify`, `sendEmail`, `tenantAdmins`, `enqueueJob`. The fixture `charge.json` was written from the SDK's types; no file was copied.

Skipped: none. The live check of the track is 12.TWS9-1 in `docs/HUMAN_TODO.md` and belongs to TWS9S10.

UI deferred:

- Track TWS9, step TWS9S13: a list of the payments that need the tenant (state `differs`, `dispute` `open`) with the last day to answer and the way to Stripe. No procedure lists payments yet; giving money back is `payments.refund`, accepting is `acceptPayment` (TWS9S14, offered by `sites.orders.accept`). The three notices have no link until this screen exists.
