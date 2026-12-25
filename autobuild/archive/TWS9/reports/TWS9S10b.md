STATUS: DONE

The documents of track TWS9 are written, checked against the code. Documents only: no code and no test changed. No full `pnpm verify`, as the brief says.

Verify: `node tools/verify.mjs --only check` exit 0 (`check ok`, `verify: ok in 58.1 s`), run after the last edit.

## Done when

1. Each section exists once (`grep -c "^## ..."` gives 1 each): docs/ARCHITECTURE.md "Tenant payments (track TWS9)" (rewritten), docs/HOWTO.md "Take a payment for a module", docs/RUNBOOK.md "Payments by a tenant's own customers (track TWS9)", docs/BUILD_REPORT.md "Final build, track TWS9". Also: lines "(from TWS9)" under 12.TWS9-1 in docs/HUMAN_TODO.md, "Track TWS9" in autobuild/UI_DEFERRED.md, two `TWS9S10b` lines in docs/DECISIONS.md.
   Occurrences in the four documents: preparePayment 6, acceptPayment 3, payments.look 1, payments.daily 2, payments.refund.send 1, payments.tell 2, seams.ts 1, SITES_SIGNING_KEY 7, STRIPE_CONNECT_SECRET_KEY 4, KWS20 4.
2. `node tools/checks/report.mjs --extras`: `report: ok`, exit 0 (it names nothing; the `kpi:ai` row the brief expects as missing exists by now). `node tools/checks/owner-docs.mjs`: `owner-docs ok`, exit 0. `node tools/checks/findings.mjs --report`: `findings ok`, exit 0. `node tools/verify.mjs --only check`: exit 0.
3. No line of another track removed: the removed lines of `git diff -U0 docs autobuild/UI_DEFERRED.md` are the track's own section of docs/ARCHITECTURE.md and twelve rows of the suites table of docs/BUILD_REPORT.md, where only the result and seconds cells changed.
4. No full `pnpm verify`.
5. `For the chain session:` below.

The HOWTO example was read against the code; it was not compiled or run.

For the chain session:
- **TWS10** calls: `definePaymentPurpose` (`tenant-payments/purposes.ts`), `preparePayment` and `forgetPayer` (`prepare.ts`; the public sites' process imports these two files, not `index.ts`), `assertMoneyActor`, `refundPayment`, `acceptPayment` (`index.ts`; `sites.orders.accept` offers it). For the sale it records it takes `receivedCurrency` beside `receivedMinor`. It adds `/api/withdraw/*` to `PRIVATE_PATHS` in `packages/server/src/middleware/private-paths.ts` and logs and reports that route under its pattern. Its purpose file must be imported in the client app, the worker and the public sites' process.
- **TWS1** fills one place in `packages/server/src/tenant-payments/seams.ts`: its lookup instead of `noAddress` (line 25, used in line 31, `isActiveSiteAddress: noAddress`). Filling it decides who may open an address and which addresses count as the tenant's own, so it is **never** done in the closing merge in passing: it is a step of its own (Opus, high), with tests through the real function and an independent review on Fable by an agent that did not see the work (`autobuild/COORDINATION.md` section 13, point 1), before `ready` when TWS1 and this track are both in `main` by then, else in the later of the two.
- **TWS18**: nothing of its line is left. `countStranger` holds `countDoor` since TWS9S16 (line 31). `countDoor` and migration 4578 were built by TWS18's own steps S09 and S10, merged into this branch (`9abe93fd4`); they were not in `origin/main` as this tree knows it. The brief's sentence "TWS18 builds countDoor and 4578 in new steps" is that: done, and not to be built twice.
- **Part 15** (invoices): outbox events `payments.started`, `.waiting`, `.paid`, `.expired`, `.differs`, `.refund_requested`, `.refunded`, `.refund_failed`, `.disputed`, with the payment id (most with purpose and referenceId). Amounts are read from the payment, in `receivedCurrency`. No outgoing webhook and no API key reaches them.
- The `kpi:k1:selftest` result cell in docs/BUILD_REPORT.md now says fail, as suites.json (main's reading of 23 December); TWS9 did not run it. The four `signin:*` rows were added; `main` has rows of its own, so keep one set at the closing merge.
- The KWS20 row of TWS9S10's run in docs/KPI_LOG.md carries the step id TWS9S08b.
- docs/THREAT_MODEL.md (not this step's): the audit rule of TWS9S18 (rows of `payments.*` need `customize` to read their detail) can be added to the row on the workspace's audit log.
- Still open for the closing: merge today's `main`, a full `pnpm verify`, `pnpm test:e2e` and the KPIs on that tree.

Deviations:
- The brief says TWS18 and TWS1 each fill one line of `seams.ts`, and in places "both seams": only TWS1's is empty, and the documents say that.
- The brief says that without the key the events bring refunds made in Stripe's dashboard into the product. The code answers 404 at the event address then, so the runbook says: once the key is back, as far as Stripe still sends them or the daily run still compares the payment (DECISIONS).
- Resending an event that was already stored causes no look (`workedOff` in events.ts), so the runbook says so for a payment that hangs.
- Rows for `signin:*` and the `kpi:k1:selftest` cell were not in the brief; `report.mjs --extras` fails without them (DECISIONS).
- The DECISIONS lines are at the end of the section of track TWS9, as the brief says, not at the end of the file.

Skipped: none. No live check belongs to this step; the track's one is 12.TWS9-1 in docs/HUMAN_TODO.md.

No library was searched for: documents only.
