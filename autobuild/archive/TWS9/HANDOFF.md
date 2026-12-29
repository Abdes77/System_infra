# Hand-over of track TWS9, 24 December 2026, 08:00 UTC

The account pauses until 29 December 2026, 16:00 UTC (chain A). The run is paused, the check-in is off. This note is enough to go on; move it with the run to `autobuild/archive/TWS9/` at closing.

## Where it stands

- 19 of 22 steps are done and reviewed. Open: TWS9S18 (review), TWS9S10 (acceptance), TWS9S10b (documents), then closing.
- `main` d156b873f is merged in (4cc55fcb5). Later commits of `main` are not (chain A named cc4631227).
- **TWS9S18:** built, gate passed (b8629ad02). Its Fable review is finished and its repairs are in the commit marked wip, but the gate of the review failed: `kpi:k1` was stopped at its limit of 240 s twice. No case failed. Every other command before it passed; frozen, the report lines, typecheck, lint and check come after it in the gate and did not run there (the reviewer ran them: ok).

## K1 is close to its limit

| When (24 December) | `kpi:k1`, limit 240 s |
| --- | --- |
| builder of S18, its gate, reviewer | 204.5, 189.4, 194.6 |
| gate of the review, 07:28 and 07:40 UTC | stopped at 240, stopped at 240 |
| alone, after `vacuumdb --full` (805 to 320 MB), 07:50 UTC | 229.7, passed |

`kpi:k2` and `kpi:payments` were 20 to 35 % slower in the same gate, so the machine was slower too. The cause is not proven. The limit may not be raised (COORDINATION section 10, point 3). On 29 December: vacuum, measure K1 alone. If it is still above about 200 s, find what the cases of this track cost (`packages/server/test/isolation/payments.test.ts`, about 10 s) and what `main` brought, and tell chain A: K1 as a whole has no room left for the next track.

## How to go on

1. `git fetch origin main`; the clone must be complete (`git fetch --unshallow`), or `frozen.mjs --reviewed` fails on old merges. `pg_ctlcluster 16 main start`; `pnpm install`; `pnpm db:setup`; `node autobuild/steps/tws9-db.mjs`.
2. Switch on the check-in `trig_014XBdgebZYRDrkdcGoPenNi`.
3. `cd / && runuser -u postgres -- vacuumdb --full --analyze -d erp_test` (seconds; only while no test runs; also between steps).
4. `node autobuild/ab.mjs resume`, then `next`. It starts the review of TWS9S18 once more (one try left). The diff it names lacks the wip commit: tell the reviewer that the repairs of the first review are in the commit after b8629ad02, and give it this table.
5. TWS9S10, TWS9S10b, then CHAIN.md step 6.

Things that cost time already:

- A plan change needs a pause **before** the gate of the step before it. Once the next step is issued, a merge or a plan edit counts as tampering.
- TWS9S10 and TWS9S18 are marked as rescued: if one fails every attempt, or a builder of TWS9S10 reports BLOCKED, the step is dropped without another replan. In that case pause before the gate and repair first.
- TWS9S10's gate runs the full verify within 2,400 s; it took 1,980 to 2,167 s here.
- Before a Fable review: the account's Fable usage must be under 70 %.

## For the message "ready" and the pull request

- `Deploy:` `STRIPE_CONNECT_SECRET_KEY` (client and worker), `STRIPE_CONNECT_WEBHOOK_SECRET` (client), `SITES_SIGNING_KEY` (project `site`, when TWS1 makes it); none is needed to start, no start-up check. Migrations 4530 to 4533, and 4578 through the merged part of TWS18.
- No payment can start on a hosted deployment until TWS1 fills `isActiveSiteAddress` in `packages/server/src/tenant-payments/seams.ts`: a step of its own with a Fable review. `payments.tenant` stays off until then.
- Not verified: everything of `docs/HUMAN_TODO.md` 12.TWS9-1 (nothing ran against a real Stripe account); whether `no-referrer` wins for `/api/pay/` on hosted Vercel (command in the report of TWS9S13); the limit of 600 events a minute per sender address on `/api/hooks/*`, which all tenants share; a dispute opened more than 3 days after the payment whose event is lost.
- For TWS10: `acceptPayment` claims its `commandId` in the command log (the same id used by `sites.orders.accept` gives `key_reused`); the procedure that offers it needs `assertMoneyActor` and the grant `customize`; lock the payment before the order.
- For the keeper: `kpi:k1:selftest` takes 774 to 858 s against its limit of 300 s; `records:slow` has 40 s in `main` and once needed 73.1 s; `kpi:payments` took 161 to 219 s of 280; core suites stand at exactly 12,600 s, so the next core suite needs new room; `rehearse:split` missed KS1 once (1 of 10,995 requests).
- The branch holds TWS18's report `TWS18S09.review.md` in `autobuild/archive/TWS18/reports/`, because the contract record of `countDoor` names it.

## Added by chain E, 25 December 2026

- The run is closed on `claude/final-build-tws9-e`: 22 of 22 steps. The sections above are the state of 24 December.
- `TWS18S09.review.md` now lies in this archive's `reports/`: a folder `autobuild/archive/TWS18/` in `main` would make the board count TWS18 as merged, and it is not.
- Order 684 (a job says what it does in an account that does not pay), wanted values once the form is in `main`: `payments.look`, `payments.daily`, `payments.refund.send` and `payments.tell`: `records`. They record money that already moved, give it back or tell of it, and none starts a new payment (Q45.909).
- For TWS10: wherever one change touches both, lock the payment before the order.
- `kpi:payments` left the acceptance list at the closing (order 764); wherever this archive says `pnpm accept:run --only kpi:payments`, the command is now `node tools/kpi/payments.mjs --only KWS20 --gate`.
- The spec of the follow-up for finding TWS9-F1 is `autobuild/archive/TWS9F1/SPEC.md`.
