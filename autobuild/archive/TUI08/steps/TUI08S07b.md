# TUI08S07b · Staff: a customer's billing tab, the stage form with a reason, extending a trial

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI08S02, TUI08S04, TUI08S07a. Not pre-built (spec section 10).
Requirements: QU08.4, QU08.5, QU08.15, QU08.16, QU08.17. The checks of the gate, each under ten minutes: `pnpm test --project browser apps/admin`; `pnpm test --project browser apps/admin/test/tenant-billing.test.tsx`; `pnpm test packages/i18n`; `pnpm test:e2e e2e/admin/overrides.spec.ts`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S07b-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S07b-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S07b-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S07b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S07b-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S07b and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S07b-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S07b-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S07b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

On a customer's billing tab staff see the true state of the payment or trial, which policy applies and who changed it why, and change it only with a reason; nobody is made read-only or shut by one careless click.

## Read

- autobuild/SPEC.md: QU08.4, QU08.5, QU08.15 to QU08.17, section 11 (default 8)
- autobuild/specs/TUI08/facts/staff.md section 1 (overrides, trials.extend) and 2 (tenant page)
- apps/admin/src/views/tenants/{billing.tsx,overrides-query.ts}, apps/admin/src/views/page-parts.tsx, apps/admin/src/routes/billing-policies/queries.ts
- packages/api-contract-admin/src/contract.ts lines 435 to 560; packages/server-admin/src/procedures/overrides.ts (`overridesSetStage`: the refusals) and trials.ts (`trialsExtend`: which trial may be extended)
- e2e/admin/overrides.spec.ts, whole

## Owns

- apps/admin/src/views/tenants/billing.tsx, new files `billing-facts.tsx`, `stage-form.tsx`, `extend-trial.tsx` beside it
- apps/admin/test/tenant-billing.test.tsx (new); `admin.billingTab` in the catalog
- e2e/admin/overrides.spec.ts: locators, the filled reason and the click on the new question. **No `expect` line changes except its locator.**
- docs/DECISIONS.md: lines `- TUI08S07b: ...` at the end; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- `packages/` but the catalog, the other tabs, the procedure `overrides.setGrace` (stays for other callers).
- What the step's `protect` list holds: the frozen contract tests and `docs/contracts`, migrations, `docs/design`, `docs/plan`, the checks and the configurations of the test runners, the shared shell and tokens, `autobuild/` except your report.

## Interfaces

- From TUI08S04, used as they are and not edited: in `page-parts.tsx` `FormDrawer` also takes `onClose`, `dirty` (closing asks only when something was typed) and `readOnly` (the reason), `StaffPage` also `said` (the result of the last change), and `Field`, `ChoiceRow`, `EmptyBox`, `useMay`, `changedFields`, `mergeNewest` stand beside them; `apps/admin/test/staff-page.tsx` is the helper of every component test (`mount`, `tx`, `dialog`, `field`, `button`, `refusalAt`, `type`, `press`, `tabTo`, `refusal`, `accessProblems`).
- `billing-facts.tsx` words `billingState` (`trialing`, `active`, `past_due`, `restricted`, `shut`, `closed`). The texts of today stay for a payment that is overdue: "Overdue, in the grace period", "Read-only", "Shut", with their `data-slot`. Only a trial that ended reads "Trial ended, read-only" and no longer "no payment is overdue".
- `stage-form.tsx` sends only changed fields to `overrides.setStage`, always with the reason (1 to 500 characters): without one no button works. (The server takes days and policy without a reason and then erases the last one.) Null gives a field back to the policy.
- **"Extend by N days" sends the exact instant** `new Date(Date.parse(lockAt) + N * 86_400_000).toISOString()` as `graceUntil`, to the millisecond, as `extend()` does today; the date field only displays it and is not read back. `overrides.spec.ts` compares milliseconds.
- `stageAfter(billing, change, policy, now)`, pure: the stage the new values give. When it is read-only or shut and the present one is not, or shut where it was read-only, `ConfirmDialog` asks once more: "<name> becomes read-only now" or "<name> is shut now". It only decides whether to ask; the server decides the stage.
- **Which trial can be extended:** `trialEndsAt` set, `pastDueSince` null, and `billingState` `trialing` **with `restrictedAt` not null**, or `restricted`. A trial with a card has the same shape but `restrictedAt` null (0641_billing_state.sql): no "Extend", the line says "The card is charged on <date>". `extend-trial.tsx` calls `trials.extend` and words `no_trial`.
- The name of who changed it comes from `staffUsers.list` only with `staff.manage`; else "a staff member".

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `pnpm test --project browser apps/admin packages/i18n` passes; `tenant-billing.test.tsx` covers the six states, a policy of the plan and an own one, the last override with and without a name, the stage form's fields one by one, a date in the past refused by the server
- no change without a reason: policy, days and dates each, and the extension
- asked once more before a customer becomes read-only or shut (18 days for one 20 days overdue; a stricter policy), not asked when the stage stays; "Cancel" sends nothing
- extending: for a running and a just ended trial without a card; not for a **trial with a card**, a paying or an overdue customer; old and new end in the dialog; the instant sent for "extend by 7 days" is exact to the millisecond
- support (`billing.override`, not `plans.write`) may use the form and extend
- `tenant-billing.test.tsx` has one named case each for loading, empty, error with "Try again", no permission and read-only, or the report says why it cannot occur
- the main path and the return of the focus work without a pointer (a named case in the same file); `accessProblems` finds nothing (a named case each) in: the tab in each of the six states, the stage form with a refusal, the dialog that extends a trial, the question before read-only and before shut
- `e2e/admin/overrides.spec.ts` passes once, alone, and the report lists each changed line of it with its reason

## Out of scope

- Plan and limits (TUI08S07a). The preset line (TUI08S09). Closing or refunding.
