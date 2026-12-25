# TAS5S20 · One browser test of sharing, with its accessibility scans

## Outcome

Two people of different roles go the whole way in a real browser: one shares a screen by mail, the other opens the link from the mail,
signs in, and sees the screen without what they may not see; then the first takes it back. The same test scans the three screens for
accessibility, in both directions of writing. The browser suite stays inside its time limit, and no limit moves.

## Read

- `e2e/README.md`; `e2e/plan.ts` (`withPlan`) with `e2e/email.ts` (how a feature that is off everywhere is switched on for one test); `e2e/helpers.ts`, `e2e/ui.ts` (`messagesTo`, `emailedCode`), `e2e/a11y/scan.ts`, `e2e/a11y/email-settings.spec.ts`, `e2e/a11y/inbox.spec.ts` (scans at 390 px and in the right-to-left language; `chooseLanguage` of `e2e/pictures.ts`). Acme's seed now has the inbox and scheduling features and names for its people: `sales@acme.test` is "Marcus Feld" (`tools/seed/index.mjs`)
- `apps/client/src/views/shared-screen.tsx`, `apps/client/src/views/settings/shared.tsx`, `packages/runtime/src/share/ShareScreen.tsx`, the group `sharing` of `packages/i18n/locales/en.json`
- `packages/server/test/assistant/fixtures/screens/every-block.json` (the shape of a screen and its blocks); `docs/HOWTO.md` "Skip or exclude a browser test" and the row of `node tools/accept/run.mjs --floor` (line 633)

## Owns

- `e2e/a11y/shared-screens.spec.ts` (new); in `tools/accept/suites.json` the two numbers `minPassed` of `test:e2e` and `test:a11y`, written by `--floor --raise`; `docs/acceptance/suites.json` (written by `pnpm accept:run`)
- A fault the test finds in the screens of TAS5S18, TAS5S19 and TAS5S28 is repaired in their files (`apps/client/src/**` but the shell, `packages/runtime/src/share/**`, the group `sharing` of both language files), with a case in their tests

## Do not change

- Any other browser test, any limit, `e2e/helpers.ts`, `e2e/plan.ts`, the seed. The shell and `packages/ui` (TUI01): a finding there goes under `For the chain session:` with its proof, and the step is `BLOCKED` when it cannot be closed on this side.

## Interfaces

**One file, one test, in `e2e/a11y/`**: `pnpm test:e2e` and `pnpm test:a11y` both run it, so the scans need no second sign-in and no second switch of the features. Title: `a shared screen: sent, opened by a colleague after sign-in, taken back`.

1. `sales@acme.test` signs in; `withPlan` with the features `me.get` lists and `assistant.screens`, `assistant.share`. Everything below runs inside it. `test.setTimeout(240_000)`, as the other tests with `withPlan`: Playwright's own 30 s are over before the features are on.
2. No page of the app makes a screen yet (TAS7), so the first share comes through the API: `call(page, ACME, 'screens.share', …)` with `to: 'link'`, a list of companies and a figure that adds up the deals' amount, ids from `config.resolved`; the block that holds both has no text of its own, as a text would be one missing part more for the viewer. **This is the only call past the screens.**
3. The sender opens `/shared/<id>`: both blocks with values, no "not shown" text. "Share" by keyboard (Enter), "Live link", "Send by e-mail", `viewer@acme.test`, a title from `unique()`, a note; sent; "What you have shared" shows the share, its address and, in the end, "Sent".
4. The link out of the mail in the fake inbox, whole and unchanged (wait for it with `expect.poll`, 30 s; `runCron` if the job needs it), opened in a new browser context 390 px wide, not signed in: the sign-in page; the viewer's own address and code typed there; **then the shared screen**, at exactly `/shared/<id>` without a search string, with the typed title, the sender's name, the companies, "1 part of this screen is not shown to you.", and no figure; the page is not wider than the window. Nothing of the hidden block, its field's name or id is in the page's text or in the body of the answer to `screens.sharedGet`. No "Share".
5. The sender takes it back: first with the request to `screens.sharedRevoke` aborted (`page.route`, the path as `call` in `e2e/helpers.ts` builds it): the confirmation stays and says that the share may still work; then the route is lifted and it is pressed again. The viewer loads the page again: "This shared screen cannot be opened.", without title and name.
6. `scanBoth` on four screens: the open form, one's own shares, the viewer's page at 390 px, the page that cannot be opened. 0 serious or critical findings. The open form and one's own shares are also set to 390 px, in both directions of writing: `scrollWidth` of the page is not above its `clientWidth`, and "Share" can be reached by scrolling inside the dialog. Only the size changes: no further sign-in and no further scan.

Afterwards the plan is back (`withPlan` does it). The shares left behind belong to nobody else's test.

**Time.** Last reading: `test:e2e` 1,961 s of 2,400, `test:a11y` 402 s of 566 (`docs/acceptance/suites.json`; look there for a newer one); both are of 24 December and without main's `e2e/two-users.spec.ts` (nine tests) and `e2e/device/says-offline.spec.ts` (four), so `test:e2e` takes longer now, by how much is not measured. `test:a11y` has 164 s left: with 120 s of this test 44 s. This test takes at most 120 s, most of it the two waits of `withPlan` for the features. The suites grow by this one test and nothing else. No fixed pause of your own; wait for what the page shows.
Take the scans while the features are on anyway, and sign the sender in once. Should `test:e2e` come out above 2,280 s or `test:a11y` above 540 s, make this test faster first; the other browser tests are not yours. Then write under `For the chain session:` the reading and the ten slowest tests of the run with their seconds (from its output), so that the time is found there. Over 2,400 s (`test:a11y`: 566 s) the suite fails and the step is `BLOCKED` with that list: no case is dropped and no limit is raised.
**The room of `test:a11y`.** `autobuild/CHAIN.md` ("Room in the acceptance time budget") wants a limit that is set anew to be at least 1.5 times the measured time. The 566 s were set for 377 s; for 402 s they are 1.41 times already, so this test cannot keep that room, and no gate asks for it. The limit stays 566 all the same, and what gives way is the cost of this test. In this order, and all of it before the suites are run:
1. One browser session for each of the two people from the first step to the last: one sign-in each, one `withPlan`, no page opened a second time only to be scanned. Each of the four screens is scanned where the journey stands on it anyway.
2. One change of language for each screen: where the width at 390 px is measured too, it is measured in the same change (`scan` with `chooseLanguage` of `e2e/pictures.ts` in place of `scanBoth` and a second change), in both languages as above.
3. `runCron` at once in place of waiting for the next turn of the jobs.
A screen, a language or a width is never left out for time. Under `For the chain session:` stands in every case what is left: `Room: test:a11y <s> s of 566, <x> times`. Below 1.5 times, but inside the limit, the step is done and that line asks the chain session to find time in the slowest other tests of the suite, never in the limit.

## Done when

- `pnpm test:e2e e2e/a11y/shared-screens.spec.ts` passes twice in a row on a fresh database each, in at most 120 s; the report has the line `Browser test: <s> s`.
- The test can fail: with `removed` not drawn, with the sign-in leading to `/`, and with take back doing nothing (three changes tried by hand and put back) it is red each time; the report has the line `Mutations: 3 of 3 red`.
- `pnpm accept:run --only test:a11y,test:e2e --strict` passes (about 45 minutes, in the background), then `node tools/accept/run.mjs --floor --raise`, and `node tools/accept/run.mjs --floor` exits 0; both `minPassed` are higher than before (`test:a11y` 30 by this step's one test; `test:e2e` 199 by more than this step's test: main's nine of `e2e/two-users.spec.ts` and four of `e2e/device/says-offline.spec.ts` are not counted in the 199 yet, unless the merge raised it), nothing else in `tools/accept/suites.json` differs.
- `node tools/checks/e2e-gate.mjs` passes: nothing skipped, retried or left out of a scan.
- No browser test but this one is new or changed. The report has the line `Suites: test:e2e <s> s of 2400, test:a11y <s> s of 566`.
- `Verify:` as in the last section.

## Out of scope

- A copy by mail in the browser (its PDF is proven in TAS5S12r, its form in TAS5S19, taking it back in TAS5S28), more roles (the 5,000 pairs of TAS5S13r), new product work.

## Rules for this step

- Rules 4, 8, 14 and 16 of `autobuild/RULES.md` hold. No new dependency, no variable, no change of a frozen file. `@playwright/test` and `@axe-core/playwright` are there; no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- Browser suites share ports and a database: one at a time, never beside `pnpm verify`.
- Each choice this brief leaves to you: one line `- TAS5S20: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **If you changed anything under `packages/` or `apps/`**: also one full `pnpm verify` to its end (40 to 50 minutes, in the background; do not stop it before 60) and the line `Verify: exit 0 in <s> s`. If not, the line `Verify: no code changed since TAS5S28`. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report).
- **Reviewer:** ask first whether the test can pass with a wrong app. If you change anything under `packages/` or `apps/`, run the test and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
