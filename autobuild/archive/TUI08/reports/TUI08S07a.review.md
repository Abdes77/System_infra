# TUI08S07a, formal review (24 December 2026)

Reviewed at 8c14632a2, with the step as joined to S06 to S10. The four repairs of the early review are still there. No frozen contract file changed. The full verify was not run: one run covers all steps.

## Findings

**Medium, repaired**
1. A plan change also changes the billing policy (`coalesce(override, plan's, 'default')` in `0641_billing_state.sql`), at once. The question did not say so, although it can make an overdue workspace read-only or shut. It now names both policies, unless the customer has a policy of its own (`plan.tsx`, `admin.planTab.ask.policy`).
2. After an answer that says nothing (connection lost, or a server error after the write) the tab said "The change was not saved" for a plan, a switch or a limit that may have been saved. A second try at the plan then blamed "someone else". The customer is now read again: saved, not saved, or "could not be checked", as in S07b and S09. It uses `REFUSALS` and `useReadNow` of `stage-form.tsx`.

**Low, repaired**
3. The loader of `/tenants/$tenantId` returned nothing for `cause` `stay`. The router runs no loader for `?tab=` alone, so this saved nothing, and it left the page empty between two customers. The question is gone (`router.tsx`).
4. The first case "by address" compiled the whole app inside its 5 s: 4.6 s at load 20, once over the limit, and 18 cases failed after it. The app is now read in `beforeAll`, as `page-data.test.tsx` does. No limit was raised.

**Open, not changed**
- `apps/admin/test/trials.test.tsx` (S06): "days 0 and 91..." and "makes an offer..." ran over 5 s in the runs of that file at load 9 to 21 ("makes an offer..." in all four, "days 0 and 91..." in three). All 50 pass with `--testTimeout=20000`, used only to measure. The gate's time-limit line needs 3 of 3 alone, which they did not reach here.
- Two "without a pointer" cases in two more files of other steps ran over 5 s in one run of `apps/admin` at load 21; not repeated alone.
- A plan change also changes the plan's setting preset; the question does not name it (S09's subject).
- Known and in DECISIONS: no version on `overrides.*`; a restore that starts after the check; `/plans` is not guarded by the restore check.

## Defaults compared with the server
- Untouched, the tab sends nothing: every button on a value that already holds is inert.
- Limits were followed from field to `overrides.setLimit` to `fairUseOf` / `configLimitsOf`. An override of 0 over a plan's value gives the default, or no limit for a quota, and the row says so.
- No value is sent that staff did not type or click.

## Callers
The step adds no procedure. `tenantRestore.list` needs `tenants.read`, which every reader of the page has. Its three final states match `TERMINAL` in the restore engine.

## Removals
Each part was taken out alone and `tenant-plan.test.tsx` run (with `page-data.test.tsx` for `detail.tsx` and `router.tsx`).
- Before my tests, 16 removals were tried and all 16 stayed green: refused or failed later read, state of another customer, focus after "Try again", inert buttons, "Use the plan" with a restore running (2), reason of the restore refusal, refused restore switch (2), restore held by an override, plan that keeps the feature, wait for the check, late check, choice after `stale`, negative value.
- Now red: all of those, and trimming, emptying the row, double clicks, order, key under the name, suggestions, descriptions of the buttons, plans that cannot be read, read-only notice and its wiring to `plans.write`, the always-listed limits, `replace`, a new address after a click, loader entries, and each repair above.
- Still green: drawing the clicked tab before the address follows. It only saves a moment; the result is the same.

## RUN
- `tenant-plan.test.tsx`: 80 passed (it had 51). With `page-data.test.tsx`: 140 passed.
- `packages/i18n`: 9 passed.
- `apps/admin packages/i18n` in one run, final code: 565 passed, 4 failed, all four at the 5 s limit in the files named under Open.
- `--only lint` and `--only check`: exit 0 on the final code. `--only typecheck`: exit 0 before finding 3 was repaired; after it `tsc` of `apps/admin`, exit 0.
- Chromium with a faked API, 1440 and 390 px, English and ar-XB: tab, "Saved.", both questions; read-only form in English at 390 px. No sideways scroll and no serious axe finding in any of them. Looked at before finding 3 was repaired. The server is stopped.

## READ only
`overrides.ts`, `tenant-restore.ts`, `0641_billing_state.sql` (its policy line), `e2e/admin/overrides.spec.ts` (its first case: the names and `data-` attributes it uses on this tab exist; the spec was not run). No test with a database was run: the step has no server code.
