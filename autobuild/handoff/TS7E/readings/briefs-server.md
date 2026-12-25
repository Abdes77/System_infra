# Briefs TS7ES04 to TS7ES07c, read against the code (nothing run, nothing changed)

`brief:line`. Read from code and briefs, not executed. Where a point rests on reasoning, it says so.

## MUST

1. **TS7ES05:39 - `DELIVERIES` cannot hold the apply route.** `packages/server/test/isolation/regions.test.ts` (about 1110-1230) sends every entry for a tenant of both regions and wants `404` in the other region's deployment and "served" in the tenant's own. The apply route is `404` in the EU for everybody, and an envelope for another region gets `401`/`409`.
   Change: list `POST /api/internal/region/apply` beside `POST /api/internal/cron` in that test's fixed list, with a case of its own; drop `DELIVERIES`.

2. **TS7ES05:38 - the route limiter has no owner and no number.** Limits are rows of `OPEN_ROUTE_LIMITS` in `packages/server/src/middleware/route-limiter.ts`; neither it nor `packages/server/test/request-path/route-limiter.test.ts` is in Owns. HOWTO's usual 600/min per address is too low: TS7ES04:49 wants at least 500 deliveries in one 10 s pass, all from the sender (8 lanes at 100 ms can reach 800), so `429` and back-off follow. A local test hides it, since a request without an address is not counted.
   Change: own both files, name the limit (e.g. 6,000/min), test more than 600 valid deliveries from one address.

3. **TS7ES04:29-31,45 - a region that hangs starves the others.** No limit per delivery is named; the default of `sendEnvelope` is 10 s, the whole pass. Eight hanging sends fill all lanes, about 8 rows a pass become "failed", the rest stay "untried", so `untried_round` stays at 500 or more and the round stops for every region.
   Change: at most 3 s per send; after a region's first timeout or network error the pass settles its other claimed rows with `region_pending_failed` unsent. Test with more than 500 waiting rows of the hanging region.

4. **TS7ES06b:21 - `region_waiting` in the payment webhook loses the subscription.** `billing/events.ts:318` records the event id first; `checkoutCompleted` then awaits `onPaid` -> `provision` (`billing/hooks.ts:7`). A throw skips `subscriptions.retrieve` and `keepSubscription`, and Stripe's repeat of that event id is ignored. The sweep finishes the workspace but does not run those lines.
   Change: own `packages/server/src/billing/hooks.ts`; `onPaid` treats `region_waiting` as done. Test: paid with the region down, subscription stored.

5. **TS7ES06b:25,38 - `tenants.create` answers 500 after the tenant exists.** `packages/server-admin/src/procedures/tenants.ts` (the `provision(signupId).catch`) rethrows everything; the file is not in Owns. A second try would then meet its own subdomain.
   Change: own the file; on `region_waiting` answer the summary of the tenant made.

6. **TS7ES06b:25,42 - the refusal without variables does not exist and contradicts a test.** The existing check is about open regions and databases (`packages/server/src/regions/offered.ts`), not `REGION_*` variables. `packages/server-admin/test/tenants/region.test.ts` creates in `na` without these variables and must stay green by line 42.
   Change: own `offered.ts` and that test; say its cases get the variables stubbed. Look at `packages/server/test/signup/region.test.ts` too if `regionsOffered` itself changes.

7. **TS7ES07a:35 - the `records.create` case cannot pass in this step.** With the platform's port closed the session and membership still come from the platform until TS7ES08a, and the template version until 07b.
   Change: call `quotaRefusal` (`packages/server/src/limits/quota.ts`, key `records.count`) directly here; the case over HTTP goes to TS7ES08a or later.

8. **TS7ES07c:23 - home database without its environment URL waits on itself.** TS7ES03c:19 allows the sealed credential from the registry instead. From 07c `database_endpoint` goes to the region store, which needs `regionHome`, which needs `database_endpoint`: the same cached promise. The brief covers only "when that URL is set".
   Change: "without that URL `readsCopies` is false, with one log line", and a case for it.

9. **TS7ES07c:24,37 - health hangs when the platform is silent rather than refused.** `assertSafeDbRole` opens a client of its own to the platform first, with the driver's 30 s connect limit; TS7ES08c's limits cover the pools only. 30 s is the function's limit, so the answer is a timeout, not `200`. A closed port in the test passes all the same.
   Change: in copies mode check the platform apart from the own databases, with 3 s; test with a socket that accepts and never answers.

10. **TS7ES04:16,47 - the deletion call is never reached for a regional tenant.** `tenants.delete` and the runner's phase `check` refuse a tenant of another region (`other_region`), pinned by `packages/server-admin/test/lifecycle/other-region.test.ts`. The Done-when invites loosening that refusal.
    Change: put the send at the end of `deleteTenant`, after its commit; test `deleteTenant` directly; add "the `other_region` refusal stays".

## SHOULD

11. **TS7ES04:29,48 - EU customers' webhooks lose their pass.** `routes/cron.ts` runs the webhook drain only with 12 s of 20 s left. If the cron awaits the 10 s sync pass together with the drain, that is never so in a busy pass (up to 30 a round, line 49).
    Change: start the pass beside the drain, await it only before the answer; Done-when: with a pass that uses its 10 s, sweep and webhook drain both run.

12. **TS7ES05:25 and TS7ES07a:22 - "the runtime cache" is out of reach.** It lives in a closure of `createApp`; `noteHostChange` drops the host cache only. The way that exists is `noteBillingChange()` (`billing/grace.ts`), which drops all tenants' states.
    Change: name it, and only after `applied`. For 07a, `packages/db` cannot import it: name a counter like `hostChanges`.

13. **TS7ES06b:38 - the case "entry not yet in the region" proves nothing yet.** Until TS7ES07c the region reads databases from the platform, so nothing waits.
    Change: move this case to TS7ES07c.

14. **TS7ES07b:22 - the check before `--all --to copies` cannot see its rows.** The migrator is neither superuser nor BYPASSRLS, and `region.tenants`/`region.parts` have forced policies: without `app.tenant_id` it reads 0 rows and always refuses. By reasoning, "nothing waits" is also rarely true with many tenants.
    Change: walk `region.directory` and set `app.tenant_id` per tenant; "nothing failed, and nothing waiting longer than 5 minutes".

15. **TS7ES06b:21 - 15 s for the region comes on top of the hosting calls.** `attachWorkspaceHost` runs before it, each provider call may take 10 s, the function ends at 30 s. The 20 s test uses the mock hosting.
    Change: limit = the smaller of 15 s and what is left of 25 s since the call began.

No ordinary EU request was found to gain a statement or a wait. No access decision was found that fails open.
