# TWS1S10 · The skeleton end to end, and the seams put right

## Outcome

One browser test drives a website from the first procedure to the last switch against the real local stack, everything that did not fit between S03 and S09 is repaired.

## Needs from TWS7 and TWS18

In the branch since S06: `EXAMPLE_SITES` (TWS7S01, done) as the document. Nothing else.

## Read

- autobuild/SPEC.md, Q45.113; the `Deviations:` and `For the chain session:` parts of autobuild/reports/TWS1S03.md to TWS1S09.md
- `git diff --stat` of the track against its merge base, then the files of packages/server/src/sites
- e2e/README.md, e2e/helpers.ts, e2e/db.ts, e2e/extras/domains.spec.ts; tools/dev/stack.mjs; tools/accept/suites.json (`test:e2e`)

## Owns

- e2e/sites.spec.ts (new), e2e/helpers.ts (an addition); tools/accept/suites.json (item 3 only)
- repairs in the files S01 to S09 own, each with a case that failed before
- docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

1. **`e2e/sites.spec.ts`, one test.** `sites.core` and `sites.edit` on for one seeded tenant; the admin, signed in from Node (`apiSignIn`), creates a site and saves an example document; the browser opens the preview link and sees its `noindex`; before the yes the public address is 404; `approve` with `go_live`: the page is there, in both of its languages, the menu works, the browser reports **no refused style, script, font or picture** (Content-Security-Policy) and no cookie; `pause`: 404; `resume`; the feature off: 404. Wait for the answers, with the kept times of 10 and 30 s in mind, never by a fixed pause. No screen of the app is opened: new screens are not built and get no browser test.
2. It uses names of its own (`unique()`) and leaves the seeded tenants as they were. The rules of e2e/README.md hold; no retry, no skip, no part of an axe scan left out.
3. **Room.** The browser suite runs close to its limit of 2,400 s and the acceptance limits are nearly full (16,195 of 16,200 s). Measure what this test adds (three runs alone). No limit is raised. Is its measured time not free inside 2,400 s, shorten the test, not another one. `minPassed` of `test:e2e` rises by the one test, after a run of the whole suite. Is a new entry in suites.json needed all the same, make its room by lowering the timeouts of suites far below theirs, each still at least 1.5 times its measured time, with the measurements in the report and a line in docs/DECISIONS.md; never `minPassed`.
4. **The combined diff.** Read S01 to S09 as one: two functions that do the same, a code that is thrown and never translated, a type written twice (`SiteRef`, `SiteSectionRef`), an export nobody uses, a text not from the catalog. Repair what is wrong. The report has `Plan changes needed:` for S11a to S13b.

## Done when

- `pnpm test:e2e e2e/sites.spec.ts` passes three times in a row; the report has the three times.
- The whole `pnpm test:e2e` passes once, in the background, within its limit; the report has the seconds and the number passed.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/db/test/sites-yes.test.ts` passes.
- `node tools/checks/e2e-gate.mjs` exits 0; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- Every server that was started is stopped; the report has `Verify: exit 0` and `Plan changes needed:`.

## For the reviewer

You did not see the work and try to break it. Would the browser test be red if the headers refused our own script, if the 404 were a 200, if the page came without a yes? Try each. Then read the combined diff yourself and name what two steps do in two ways. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S10.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S10.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S10.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S10: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Measuring (S11a, S11b), the attack review (S12), every document but docs/DECISIONS.md (S13b).
