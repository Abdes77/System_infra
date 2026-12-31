I ran no tests. Paths are under /home/user/System_infra; "SPEC" is autobuild/SPEC.md. Fourteen findings, most important first.

**1. MUST. The copied signup link does not work for an offer on any plan but the default.**
- Plan: SPEC:50 and autobuild/steps/TUI08S06.md:54 build `/signup?offer=<code>` only.
- Evidence: `trial_offer_resolve` requires `o.plan_key = p_plan_key` (packages/db/migrations/platform/0642_billing_offers.sql:37). `signup.start` uses `input.planKey ?? PLAN_KEY`. A campaign on another plan resolves to nothing, and the visitor reads "This offer cannot be used any more".
- S16's browser test (TUI08S16.md:54) does not name the plan, so an offer on the default plan would hide this.
- Correction: `signupLink(code, planKey, location)` gives `&plan=<planKey>`. Test an offer on a non-default plan in S06, S14 and S16.

**2. MUST. A trial with a card is treated as a trial without one.**
- Plan: SPEC:53-54 and TUI08S07.md:58 show "Extend", and TUI08S12.md:55 shows "Add payment", when `trialEndsAt` is set, `pastDueSince` is null and the state is `trialing` or `restricted`. SPEC:163 says the answer's shape tells the two trials apart.
- Evidence: 0641_billing_state.sql:159-162 gives a card trial `trialing`, `trial_ends_at` = the subscription's trial end, and no past-due date. That is the same shape. A customer who already gave a card is asked to add payment, and staff see "Extend".
- The distinguishing field is already answered. `restricted_at` is set only for the card-less trial (line 145) and null for the card trial. `trials.extend` uses the same test.
- Correction: while `trialing`, also require `readOnlyAt` not null (client) and `billing.restrictedAt` not null (staff). Add a card-trial case to both component tests, and correct SPEC:163.

**3. MUST. Seats can be changed without staff's switch, and stopping has no proven way.**
- Plan: SPEC:92, SPEC:163 and default 2 (SPEC:233) say plan and seats change only with `billing.self_service`, and that stopping is done on the payment page. SPEC:84 gives the payment page to the billing user even when the switch is off.
- Evidence: the only documented portal set-up, docs/HUMAN_TODO.md:351, is "allow changing the quantity of the subscription and updating the payment method". So every billing user can change seats there, whatever the switch says. Cancelling is not among the things allowed. The stand-in's portal also offers only "Update seats". I found no document that switches cancellation on.
- Correction: do not claim the portal stops a subscription until it is configured. State the needed portal settings (quantity off, cancellation as decided) as an operator line in S18. Correct "expected: `nothing`" at TUI08S17.md:59. If quantity must stay on, record that as a deviation from default 2.

**4. MUST. Editing a live plan changes existing customers, and the page does not say so.**
- Requirement: docs/REQUIREMENTS.md section 17: "A company that already pays keeps what it signed up for until staff move it".
- Evidence: `plans.setFeature`, `plans.setLimit` and `plans.save` change the one plan row that all its workspaces read. SPEC:40 and TUI08S05.md:60 ask only before publishing and retiring. Features, limits, seats and policy go through with no question and no workspace count.
- Related: docs/design/part-43.md:885 says a seat change moves a customer from an old price to the current one. S13 puts that action on a screen.
- Correction: when `tenantCount > 0`, S05 asks before every feature, limit, seat or policy change, names the count and suggests a new plan. Section 1 records plan versions and kept prices as open for TOF2.

**5. MUST. A workspace made by staff has no working way to pay when self-service is off, which is the default.**
- Plan: SPEC:84 offers the portal, and "Add payment" only in a trial (TUI08S12.md:55 requires `trialEndsAt`).
- Evidence: `billing.checkout` exists also for "a workspace made by staff" (packages/server/src/procedures/billing.ts:6-8). Such a workspace has no payment customer, so `createPortalLink` throws `no_customer` (packages/server/src/billing/checkout.ts:233) and the button answers `NOT_FOUND`.
- Correction: in S12, when `billing.portal` answers `NOT_FOUND`, offer "Add payment" (`checkout`). Add this row to the table in QU08.9 and a component test.

**6. MUST. Staff can shut a customer out from the new stage form with no reason and no question.**
- Plan: TUI08S07.md:56 requires a reason only for a date. SPEC:58 lists a reason but blocks only a date without one. S07's outcome promises change "with a reason".
- Evidence: `setStage` accepts `graceDays`, `shutDays` and `policy` without a reason, and an omitted reason is stored as null, which erases the last one (packages/server-admin/src/procedures/overrides.ts). Lowering the days shuts the workspace at once: e2e/admin/overrides.spec.ts sets 18 days on a customer 20 days overdue and expects "Shut".
- Correction: the form requires a reason for every change. It asks once more when the new values make the customer read-only or shut now. Test both.

**7. SHOULD. "What it costs" is not met for a locked settings page in the default set-up, and the lock is built twice.**
- Requirement: REQUIREMENTS section 23 says opening a locked module says what it does and what it costs, with no condition.
- Plan: SPEC:110 and TUI08S15.md:56 give a cost only to the billing user with `billing.self_service`, which no seeded plan has. Everyone else gets "whom to ask".
- Evidence: TUI01's `shell.module` (origin/claude/final-build-tui01, autobuild/steps/TUI01S02.md) has feature `core` and returns plans, prices and payer to whoever may see the lock. It knows only registered entries with `soldApart`. S15 is told to use it, but the entry is registered only in S16, so S15 would get `NOT_FOUND`.
- Correction: S15 builds the small fallback only. S16 registers `soldApart: { aboutKey }` and removes `locked.tsx` in favour of TUI01's page. Until then S17 and S18 list the cost as not proven, and QU08.12 in plan.json stops claiming it.

**8. SHOULD. Moving `/billing` into TUI01's `screens/` would hide it from ordinary members and from locked workspaces.**
- Plan: SPEC:169 registers billing with right `'billingUser'`. TUI08S16.md:42 moves the pages to `screens/`. SPEC:170 leaves the choice to the builder.
- Evidence: TUI01S04's gate gives a page the right of the entry with its address, else "not found". `me.shell` is absent in a workspace locked for non-payment. QU08.9 promises the page to every member and to a locked workspace.
- Correction: decide it now. `/billing` stays in router.tsx and only its entry is registered. `settings.modules.$module.tsx` exports `entry`. Add a test with an ordinary member and one with a locked workspace.

**9. SHOULD. Reviews owed by the build's own rule are missing from the plan.**
- Evidence: autobuild/COORDINATION.md section 13 requires Fable for the independent review of permission or isolation changes and for code that moves money ("charges"). If usage does not allow it, Opus does the review and a line goes into autobuild/FABLE_OWED.md.
- Plan: SPEC:156 itself calls M1 a change that needs an independent review, but gives it to Opus with no line. S12 and S13 start charges and have none either. The spec and S14 mention the file only to say that no line is needed.
- Correction: name S01 (M1), S12 and S13 as owed. S18's "For the chain session:" lists the lines.

**10. SHOULD. The terms shown at signup are only days and card.**
- Timing is right: they appear before payment or before the code is confirmed.
- Evidence: the answer of `signup.start` is `trial: { days, cardRequired }`. It carries no plan name, no features switched off during the trial, no trial limits, and nothing on what happens at the end. S14 may not change the server, and SPEC:162 lists this as "not missing".
- Correction: S14 adds a fixed catalog sentence on what happens when a trial without a card ends unpaid, with no day count. Section 5 lists plan, withheld features and limits as not answered and left to TOF1, with the sign-up review that needs.

**11. SHOULD. "Add payment" during a running trial starts the paid subscription at once, and the page does not say so.**
- Evidence: `createTenantCheckout` makes "a session without trial days" (packages/server/src/billing/checkout.ts), so the days left are lost. SPEC:95-96 and TUI08S12.md:55 show the days left beside the button with no word on this.
- Correction: one sentence beside the button in S12, "Paying now starts your plan today; the remaining trial days end", with a test.

**12. SHOULD. The way back from a cancelled payment loses the offer, and the brief does not say how to keep it.**
- Plan: TUI08S14.md:53 says offer, plan and seats survive `cancelled`.
- Evidence: the server's address is fixed as `/signup?cancelled=1` (packages/server/src/procedures/signup.ts:159), and S14 may not touch the server.
- Correction: name the mechanism, `sessionStorage` on `app.<domain>`, cleared after success. Test it with the server's exact address.

**13. SHOULD. Staff changing a customer's plan looks as if it changed the subscription.**
- Plan: SPEC:59 and TUI08S07.md:67 ask once and name both plans.
- Evidence: `overrides.setPlan` updates only `platform.tenants.plan_key`. The next `customer.subscription.updated` sets the plan back from the price's key (`followPlan`, packages/server/src/billing/events.ts:134-144).
- Correction: the question says that the price paid does not change and that a paying customer's plan follows the subscription. Test the text.

**14. SHOULD. A deferred row this track finishes is not named for striking.**
- Evidence: autobuild/UI_DEFERRED.md:67 (T09FS11, staff plan tab offers `datasources.calls_month` and `imports.schedules`) is built by S05 and S07. TUI08S18.md:36 lists only the T06 and TSET rows, so it would stay open or be built again.
- Correction: add that row to S18's list and to the sources at SPEC:8.

**Checked without a finding:**
- M1 to M4 are really missing: the handlers and contracts have no such procedure or field. For M5, `plans.save` is an upsert and offers have no version check.
- No planned change touches a frozen contract file.
- SPEC:89 and TUI08S13 upper-case the currency code and forbid arithmetic on amounts.
- S14's check keeps sign-up server code unchanged.
- I found no plan for staff-only code in a client package.
