# TUI08S07a · Staff: a customer's plan tab, its limits, and a tab in the address

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI08S02, TUI08S04, TUI08S05. May be pre-built (spec section 10) while one of these is in the main tree: TUI08S06.
Requirements: QU08.5, QU08.15, QU08.16, QU08.17. The checks of the gate, each under ten minutes: `pnpm test --project browser apps/admin`; `pnpm test --project browser apps/admin/test/tenant-plan.test.tsx`; `pnpm test packages/i18n`.

## Gate note

The gate does not run `pnpm verify` (`autobuild/CHAIN_C.md`, difference 8). It runs this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and looks for the report line. You run the full verify **once**,
when the step's own tests pass; it takes up to 50 minutes on a loaded machine (baseline 3,119 s, `autobuild/specs/TUI08/facts/baseline.md`):

1. `pg_ctlcluster 16 main start; mkdir -p .tmp && rm -f .tmp/TUI08S07a-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI08S07a-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI08S07a-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI08S07a-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI08S07a-verify.log`
3. `exit 0`: the line `Verify: exit 0 in <n> s`. **One other line is accepted**, when the tests ran to their end and every failed case is a time limit of the test runner, in a file that neither this step nor anything it changed touches, and each such file passes 3 of 3 alone (`pnpm test <file>`):
   `Verify: exit 1, time limits under load only: <files, separated by commas>`, with one line in `docs/DECISIONS.md` that names TUI08S07a and the files.
   One addition is allowed, for `packages/ads-wire-tiktok/test/harden/files.test.ts` alone and only when the failing expectation there is the duration ("less than a second") and nothing else: `; files.test.ts: its own time bound of 1 s` at the end of that same line (`none` for the files when it is the only red).
   Any other file or red assertion: repair what this step caused, prove it with the narrow tests, run the verify again; what it did not cause is `STATUS: BLOCKED` with the proof.

**The reviewer** confirms that line from `.tmp/TUI08S07a-verify.log`. A reviewer who changed code runs the full verify the same way (`.tmp/TUI08S07a-review-verify.log`) and writes the `Verify:` line into the review report, where the gate looks for it; one who changed nothing does not repeat it.

**On this machine:** one run at a time of whatever uses the databases, the ports or a browser (tests of `packages/server*` and `packages/db`, `pnpm verify`, `kpi:*`, `pnpm test:e2e`), and never `--only check` or `bundle:report` beside a browser run. While the verify runs, write the report; start nothing heavy.

**The report ends with a fixed block; later steps read only this.** `## Closing block`, then one line each: `Verify: ...` · `Browser time added: <n> s` (as the gate's check prints it) or `none` · `States: <screen>: loading=<test name>; empty=...; error=...; no permission=...; read-only=...` per screen · `Keyboard: <test name>` · `Deviations: ...` · `Plan changes needed: ...` · `For the chain session: ...` (each `none` when there is nothing).

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built. Each default you take: one line in
`docs/DECISIONS.md`. Every `fc.assert` is awaited or returned (with fast-check 5 a floating one cannot fail); the reviewer greps for a floating one, and in `e2e/` for a `page.`, `locator.` or `expect(locator)` without `await`. Where a page shows success after a call, one test fakes the link under the real client (spec section with the rule for every step). Report: `autobuild/reports/TUI08S07a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`.

## Outcome

A link can open any tab of a customer's page, the plan tab names every limit in words, and changing a customer's plan says first what it does and what it does not do.

## Read

- autobuild/SPEC.md: QU08.5, QU08.15 to QU08.17
- autobuild/specs/TUI08/facts/staff.md section 1 (overrides) and 2 (tenant page)
- apps/admin/src/views/tenants/{detail,plan}.tsx, overrides-query.ts, apps/admin/src/router.tsx (the tenant route), apps/admin/src/views/page-parts.tsx, apps/admin/src/routes/plans/limit-names.ts
- packages/config/src/fair-use.ts (`FAIR_USE`); apps/admin/test/page-data.test.tsx; the first and the last test of e2e/admin/overrides.spec.ts (names and `data-` attributes that must go on working)

## Owns

- apps/admin/src/views/tenants/{detail,plan}.tsx; the tenant route in router.tsx (`?tab=`)
- apps/admin/test/tenant-plan.test.tsx (new), page-data.test.tsx (its lists); `admin.planTab` in the catalog
- docs/DECISIONS.md: lines `- TUI08S07a: ...` at the end; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- `packages/` but the catalog, `views/tenants/billing.tsx` (TUI08S07b) and the other tabs, `e2e/`.
- What the step's `protect` list holds: the frozen contract tests and `docs/contracts`, migrations, `docs/design`, `docs/plan`, the checks and the configurations of the test runners, the shared shell and tokens, `autobuild/` except your report.

## Interfaces

- From TUI08S04, used as they are and not edited: in `page-parts.tsx` `FormDrawer` also takes `onClose`, `dirty` (closing asks only when something was typed) and `readOnly` (the reason), `StaffPage` also `said` (the result of the last change), and `Field`, `ChoiceRow`, `EmptyBox`, `useMay`, `changedFields`, `mergeNewest` stand beside them; `apps/admin/test/staff-page.tsx` is the helper of every component test (`mount`, `tx`, `dialog`, `field`, `button`, `refusalAt`, `type`, `press`, `tabTo`, `refusal`, `accessProblems`).
- Address: `/tenants/$tenantId?tab=<one of the seven>`; an unknown or forbidden tab opens `overview`; a click on a tab replaces the address. Used by TUI08S07b, S08 and S09.
- The limits table of `plan.tsx` always lists `datasources.calls_month`, `imports.schedules` and `roles.perUser` ("Roles per user") beside the four configuration limits (`withDefaults`), **and every other key that the plan or the workspace's overrides hold, from `overrides.get().limits`**, so a new key appears without a change here: name from `limitName` (no name: the key itself), default from `limitDefault` (none: a dash), plan, override and value in force from `overrides.get` like the others. All rows take their name from the catalog; the key stays in `data-limit`. (Board orders 101, 102, 104, 119: track TUI06 leaves this file to us.)
- Changing the plan opens `ConfirmDialog`: it names both plans and says "The price this customer pays does not change here. A paying customer's plan follows the subscription: the next change there sets it again." (`overrides.setPlan` writes only `platform.tenants.plan_key`; `followPlan` in packages/server/src/billing/events.ts sets it from the price.)

## Done when

- `pnpm verify` was run as the gate note says and its line stands in the report
- `pnpm test --project browser apps/admin packages/i18n` passes; `tenant-plan.test.tsx` covers the seven tabs by address, an unknown one, one that is not allowed, and the address after a click
- the limits table shows `datasources.calls_month`, `imports.schedules` and `roles.perUser` with catalog names: with the plan's value, with an override, and with the default when neither is set; the override can be set and removed; a key nobody knows (`made.up_key`), once from the plan and once from an override only, stands with its key, its values and a dash for the default
- the question before a plan change: both names, the two sentences on price and subscription, "Cancel" sends nothing; a retired plan is not offered unless it is the present one
- support (without `plans.write`) sees plan, features and limits read-only and no button
- `tenant-plan.test.tsx` has one named case each for loading, empty, error with "Try again", no permission and read-only, or the report says why it cannot occur
- the main path and the return of the focus work without a pointer (a named case in the same file); `accessProblems` finds nothing (a named case each) in: the plan tab with an override, its read-only form, the question before the plan changes
- the names and `data-` attributes that `e2e/admin/overrides.spec.ts` uses on this tab still exist (listed in the report; TUI08S07b runs that file)
- **a running restore (order of the chain session, found by TUI19):** switching the feature `tenant_restore` off, or changing to a plan without it, while a restore of this customer runs makes its progress, cancel and undo answer `feature_off`. Where an existing staff procedure tells that such a run exists (look in `packages/server-admin/src/procedures/tenant-restore.ts`, and the same for a move or an upgrade wave), the switch is held back or asks with that plain consequence; where none tells, the question for this feature says it always. No new server rule. A named component test, and the report says what is guarded and what is not
- `workflows.runsPerMonth`, `workflows.callsPerMonth`, `workflows.emailsPerDay` and `workflows.active` show their catalog names when the data holds them; their defaults (2,000, 5,000, 200, 50) come with track TUI04's own change of `DEFAULTS` in `plan.tsx`: keep `DEFAULTS` a plain list so that both changes merge

## Out of scope

- The billing tab (TUI08S07b). The preset line (TUI08S09). The usage tab (TUI08S08).
