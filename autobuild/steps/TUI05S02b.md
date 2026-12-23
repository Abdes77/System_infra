# TUI05S02b · Room in the browser suite: a seeded workspace instead of waiting for a plan

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI05S02.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (it takes 1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done
(`pg_ctlcluster 16 main start` first):

1. `mkdir -p .tmp && rm -f .tmp/TUI05S02b-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/TUI05S02b-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/TUI05S02b-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI05S02b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S02b-verify.log`
3. Exit 0: the report gets the line `Verify: exit 0 in <n> s`. A file failed that your change cannot reach: run it alone, write down both results, then start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names. Never write "exit 0" for a run that was not.

**Speed:** first the narrow commands: `pnpm test:e2e e2e/extras/csv.spec.ts e2e/extras/pdf.spec.ts e2e/extras/puck.spec.ts e2e/org-units.spec.ts e2e/a11y/org-units.spec.ts e2e/admin/plans.spec.ts e2e/admin/tenants.spec.ts e2e/signup.spec.ts`. One test file or one browser spec at a time while you work. Start independent commands side by side in one call, at most two heavy ones at once
(4 CPUs). Never two browser suites of this checkout at once; the full verify, a browser run and a KPI run each alone.

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Report `autobuild/reports/TUI05S02b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S02b:` in `docs/DECISIONS.md`. A server procedure proven missing: `STATUS: BLOCKED` with file and line, do not build it. Stop every server and process you started.

## Outcome

The browser suite is at least 260 s shorter and proves the same, so the screens of this track fit under the limit that stays.

## Read

- autobuild/SPEC.md section 4 "Room for the browser tests" (cause, cure, table)
- e2e/plan.ts; the tests with `withPlan` in e2e/extras/{csv,pdf,puck}.spec.ts, e2e/org-units.spec.ts, e2e/a11y/org-units.spec.ts
- tools/seed/{index.mjs,platform.mjs} (`seedCrmTenant`, `ensureTenant`, `seedPlatform`), tools/e2e/reset.mjs
- packages/db/migrations/platform/0641_billing_state.sql, "The plans a visitor or a tenant may choose" (what makes a plan not public)

## Owns

- tools/seed/{index.mjs,platform.mjs} and the seed tests beside them
- the five spec files of the first part of the "Read" line; e2e/navigation.spec.ts and e2e/design-pickers.spec.ts only when the target is not met without them
- e2e/README.md (the workspace, its users, its plan, why it is there)
- packages/i18n/locales/en.json and the generated ar-XB.json, only when a text is really missing; docs/DECISIONS.md

## Do not change

- What the `protect` list of this step holds, and everything not under "Owns".
- The shell, the navigation, the tokens (TUI01); server code; feature keys, plans, grants, frozen contracts, existing browser specs, except what "Owns" names.
- Never by hand: `ar-XB.json` (`pnpm i18n:test-language`) and `block-catalogue.json` (`pnpm ai:catalogue`).

## Interfaces

- First prove the cause: seconds spent in `waitForFeatures` in one of the six tests against the whole test. When it is not the wait, say what it is and mend that.
- Workspace `basic`: CRM template like globex, `admin@basic.test`, `sales@basic.test`, `viewer@basic.test`, host `basic.ws.localhost:3000`, no overrides, plan `basic` with exactly `core`, `builder`, `org.units`, not public. The plan is set in the seed, before any server runs.
- The six tests sign in on `basic` and run what stood inside `withPlan`. In csv, pdf and puck `me.get` is first checked not to list the feature, so that the test cannot pass for a wrong reason.
- `withPlan` stays for the tests that need a change of plan. The tests "without org.units" stay on globex.
- Report: a table with one row per changed test: seconds before, seconds after, assertions before, assertions after. Measure before and after on this machine with the same command.
- No server code, no shorter cache in the test stack, no more workers, no sharding, no shorter `expect`.

## Done when

- the changed tests take together at least 260 s less (KU5e), with both measurements in the report
- every `expect` of the changed tests is still there, or stands stricter; none is skipped or joined away
- the test count stays 190
- sign-up, plans and tenants specs pass unchanged: the new plan and workspace disturb no list
- the seed runs twice without an error; its own added seconds are in the report
- the step's commands and the full verify of the gate note exit 0, and their lines stand in the report

## Review

The review compares each changed test with its old text line by line and breaks one feature on purpose (gives `basic` the plan feature `records.csv`) to see the test fail.

## Out of scope

- New browser specs.
- The 30 s cache of the server.
