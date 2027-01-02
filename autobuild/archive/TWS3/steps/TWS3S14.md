# TWS3S14 · End to end in a browser, and the seams put right

## Outcome

One browser test takes real visitors through a real site: asked, not asked, refused, tracked, forgotten; the admin sees the figures. What does not fit between S01 and S13 is repaired.

## Read

- autobuild/SPEC.md in full; the parts "Deviations", "For the chain session" and "Plan changes needed" of the reports TWS3S01 to TWS3S13 and of their reviews
- `git diff --stat 213ab6694f`, then the files of packages/server/src/sites/consent and visits, packages/site/src/client and render/consent.tsx
- e2e/README.md, e2e/sites.spec.ts, helpers.ts, db.ts (`setFeatureOverride`, `removeSite`); tools/dev/stack.mjs near line 189 and tools/dev/lib.mjs (`siteEnv`); tools/accept/suites.json (`test:e2e`)
- whichever of the tracks TWS8, TWS2, TWS10, TWS17 is in this branch (`ls packages/server/src/sites`): its tests that use `fakeVisitors`

## Owns

- e2e/site-visits.spec.ts (new), e2e/db.ts and helpers.ts (additions); tools/dev/stack.mjs, lib.mjs: the site app gets `CLIENT_COUNTRY_HEADER=x-test-country`; tools/accept/suites.json (`minPassed` only, up)
- repairs in the files S01 to S13 own, each with a case that failed before, where a case can show it; the consent cases of item 4; docs/DECISIONS.md (end)

## Interfaces

From the steps before: two seams from S08 and its review. (1) A yes given by hand when only the SCRIPT sees the browser signal (an extension without the header `Sec-GPC`) is stored as an ordinary `yes`, which the next page takes back, so such a person can never agree; Q45.303 says that a yes by hand wins. Let the script say so with one field of `POST /_s/c`, have the server store `yes_over_signal` and the cookie say `over`, and write the field into "Contracts". The field may only lead to that stricter-marked yes, never turn a refusal into anything. (2) These were fixed without a real browser: question open, link followed, yes given there, back button: ONE view; a yes pressed while a no is on its way: a new view. Try both in the browser test.

From the steps before: The six tables of S02 have a foreign key to `sites`: the browser test that leaves rows in them adds them to the deletion of a website in e2e/db.ts, before `sites`.

1. **First** see that Chromium takes a `__Host-` cookie with `Secure` on `http://<name>.sites.localhost:3103` (it counts as a safe origin). If not, the report says so and the stack serves the test another way; the cookies' names and attributes are never changed for a test.
2. **The test**, on one seeded tenant with names of its own (`unique()`), the site made through the API as in sites.spec.ts; a visitor is a browser context with the header `x-test-country`:
   - `SE`: the question is there and has no focus; before anything is touched the browser holds **no** cookie and no storage, and the site app was asked for pages, files and `where` alone; the first touch brings the ticket; "Refuse": one cookie, no beacon, no question on the next page; the footer link opens it again, "Accept": two cookies with their attributes; pages, a part scrolled to, a link; after the fold (the worker's own job, waited for by its result) the visit and the sums are in the database.
   - two tabs: a no in one while the other has something to tell: nothing more leaves; back in history after a no: nothing leaves.
   - `US`: no question; tracked with the basis `not_asked`, the first page view in the database although the page was left after one second; the same browser seen from `SE` on the next page: `where` first, no `view` before it, the question; the footer link refuses; every row of the visitor is gone and it holds on the next page.
   - no country: asked. `navigator.globalPrivacyControl` with `Sec-GPC: 1`: nothing at all, from `US` too; then the footer link and "Accept": tracked, also on the next page.
   - without JavaScript: the footer link, `/_s/c`, yes, then no, by the buttons alone; and no, the browser's Back, yes: asked once more, then the yes holds.
   - the admin's page *Website visitors*, if S13 was built, shows these visits, passes axe, and *Forget a visitor* works for a lead with an outcome (made by the form of TWS8 if it is here, else in the database by a helper).
   - the browser reports no refused style, script, font or picture anywhere.
   No fixed pause: the times kept are known (switch and pointer 10 s, feature 20 s, reader 60 s). The room of the suite is spent (2,331 of 2,400 s before main's newer tests): measure what the test adds, run waits side by side, raise no limit, shorten no other test.
3. **Read as one**: two functions that do the same, a code thrown and never translated, a constant written twice (times, cookie names, patterns), an export nobody uses, a comment that is no longer true, a text not from a catalog. On purpose: `site_presentation_only` in the mode `pages`; the keys of the three lists in `siteSeamKeys`; the same rule in the script and in the server (`standing`, `asksHere`); every place that takes the locks, against the one order of the spec.
4. **Tracks that are in this branch** and keep a trace of a visitor: their consent cases run once more against the real visitor instead of `fakeVisitors` (a case added beside, none taken away), and their job takes the visitor's lock first; if it does not, that is said under "For the chain session:". For a track that is not here: one line there that it does so itself.

## Done when

- `pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts` passes three times in a row; the report has the times.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/site tools/dev` passes; `node tools/checks/e2e-gate.mjs` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Plan changes needed:` for S15 to S21. Every server is stopped.

## For the reviewer

You did not see the work and try to break it. Read the browser test and this step's repairs, not the whole track again (S17 does that): would the test be red if a beacon went out before the yes, if the refusal did not hold, if the header were ignored? Try each. Is each repair one, or does it move the fault?

## Out of scope

Measuring (S15, S16), the attack (S17), documents (S19).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S14: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): **From 2 January 2027, order 1574:** a whole green run of GitHub on the commit that closes TWS3S12 stands for `pnpm verify` and the package tests; the gate of TWS3S13 asks GitHub for it (autobuild/handoff/TWS3/github-green.sh) and does not close before. Here runs only `KPIS=1 bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, the KPI commands of these steps. Instead of: `bash autobuild/handoff/TWS3/after-review.sh TWS3S14 TWS3S15 TWS3S12`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
