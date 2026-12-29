# TAS5S20 · One browser test of sharing, with its accessibility scans

## Outcome

Two people of different roles go the whole way in a real browser: one shares a screen by mail, the other opens the link from the mail,
signs in, and sees the screen without what they may not see; then the first takes it back. The same test scans the three screens for
accessibility, in both directions of writing. The accessibility suite stays inside its time limit, no limit moves, and no wait for a feature is added.

## Read

- `e2e/README.md`; `galleryFeatures` in `tools/e2e/reset.mjs` (how a workspace has a feature before the servers start, so that no test waits for it); `e2e/helpers.ts`, `e2e/ui.ts` (`messagesTo`, `emailedCode`), `e2e/a11y/scan.ts`, `e2e/a11y/email-settings.spec.ts`, `e2e/a11y/inbox.spec.ts` (scans at 390 px and in the right-to-left language; `chooseLanguage` of `e2e/pictures.ts`), `e2e/a11y/voice.spec.ts` (a page with a feature from `reset.mjs`)
- `apps/client/src/views/shared-screen.tsx`, `apps/client/src/views/settings/shared.tsx`, `packages/runtime/src/share/ShareScreen.tsx`, the group `sharing` of `packages/i18n/locales/en.json`
- `packages/server/test/assistant/fixtures/screens/every-block.json` (the shape of a screen and its blocks); `docs/HOWTO.md` "Skip or exclude a browser test" and the row of `node tools/accept/run.mjs --floor`

## Owns

- `e2e/a11y/shared-screens.spec.ts` (new); in `tools/e2e/reset.mjs` the two features of the workspace `globex`, and the sentence about them in `e2e/README.md`; in `tools/accept/suites.json` the number `minPassed` of `test:a11y`, written by `--floor --raise`; `docs/acceptance/suites.json` (written by `pnpm accept:run`)
- A fault the test finds in the screens of TAS5S18, TAS5S19 and TAS5S28 is repaired in their files (`apps/client/src/**` but the shell, `packages/runtime/src/share/**`, the group `sharing` of both language files), with a case in their tests

## Do not change

- Any other browser test, any limit, `e2e/helpers.ts`, `e2e/plan.ts`, the seed, the rest of `tools/e2e`, the entry of `test:e2e` in both `suites.json`. The shell and `packages/ui` (TUI01): a finding there goes under `For the chain session:` with its proof, and the step is `BLOCKED` when it cannot be closed on this side.

## Interfaces

**One file, one test, in `e2e/a11y/`**: `pnpm test:e2e` and `pnpm test:a11y` both run it, so the scans need no second sign-in. Title: `a shared screen: sent, opened by a colleague after sign-in, taken back`.

**The features without a wait.** `withPlan` waits twice until the server sees a new plan, up to a minute in all, which is most of the room this test has. So the workspace `globex` gets `assistant.screens` and `assistant.share` by override in `tools/e2e/reset.mjs`, before the servers start, merged into what the seed gave it, as `galleryFeatures()` does for `gallery` (make that function take the workspace and its features, no copy of it). `globex`, because its people have CRM roles and records, and because `e2e/members.spec.ts` and `e2e/signin.spec.ts` name every entry in Settings that a member of `acme` and of `gallery` has, and none may be edited here. No test of `globex` does so today: run its files once (below). Do not use `withPlan`.

1. `sales@globex.test` signs in and `me.get` lists both features. `test.setTimeout(120_000)`.
2. No page of the app makes a screen yet (TAS7), so the first share comes through the API: `call(page, GLOBEX, 'screens.share', …)` with `to: 'link'`, a list of companies and a figure that adds up the deals' amount, ids from `config.resolved`; the block that holds both has no text of its own, as a text would be one missing part more for the viewer. **This is the only call past the screens.**
3. The sender opens `/shared/<id>`: both blocks with values, no "not shown" text. "Share" by keyboard (Enter), "Live link", "Send by e-mail", `viewer@globex.test`, a title from `unique()`, a note; sent; "What you have shared" shows the share, its address and, in the end, "Sent".
4. The link out of the mail in the fake inbox, whole and unchanged (wait for it with `expect.poll`, 30 s; `runCron` with the host of `globex`), opened in a new browser context 390 px wide, not signed in: the sign-in page; the viewer's own address and code typed there; **then the shared screen**, at exactly `/shared/<id>` without a search string, with the typed title, "Shared by a colleague" (nobody in `globex` has a name; the name is proven in TAS5S18), the companies, "1 part of this screen is not shown to you.", and no figure; the page is not wider than the window. Nothing of the hidden block, its field's name or id is in the page's text or in the body of the answer to `screens.sharedGet`. No "Share".
5. The sender takes it back: first with the request to `screens.sharedRevoke` aborted (`page.route`, the path as `call` in `e2e/helpers.ts` builds it): the confirmation stays and says that the share may still work; then the route is lifted and it is pressed again. The viewer loads the page again: "This shared screen cannot be opened.", without the title.
6. `scanBoth` on four screens: the open form, one's own shares, the viewer's page at 390 px, the page that cannot be opened. 0 serious or critical findings. The open form and one's own shares are also set to 390 px, in both directions of writing: `scrollWidth` of the page is not above its `clientWidth`, and "Share" can be reached by scrolling inside the dialog. Only the size changes: no further sign-in and no further scan.

The shares left behind belong to nobody else's test.

**Time.** The room is what the newest whole run left: `timeout` of `test:a11y` in `tools/accept/suites.json` less `seconds` of its entry in `docs/acceptance/suites.json`, read **before** your own run writes that entry anew (the chain session took it before TAS5S18, on the code without this test). Write into the report `Room before: <timeout> - <seconds> = <s> s, <passed> tests`. **Aim at 60 s for this test**, the room the board gives one track (orders 124 and 132); above 60 s the seconds stand under `For the chain session:`, because the keeper has to grant them; above 90 s its gate is red. No fixed pause of your own; wait for what the page shows. To be cheap, in this order:
1. One browser session for each of the two people from the first step to the last: one sign-in each, no page opened a second time only to be scanned. Each of the four screens is scanned where the journey stands on it anyway.
2. One change of language for each screen: where the width at 390 px is measured too, it is measured in the same change (`scan` with `chooseLanguage` of `e2e/pictures.ts` in place of `scanBoth` and a second change), in both languages as above.
3. `runCron` at once in place of waiting for the next turn of the jobs.
A screen, a language or a width is never left out for time. Should `test:a11y` come out less than 25 s below its limit, make this test faster first; the other browser tests are not yours. Over its limit the suite fails and the step is `BLOCKED` with the ten slowest tests of the run and their seconds: no case is dropped and no limit is raised. `autobuild/CHAIN.md` ("Room in the acceptance time budget") wants 1.5 times the measured time for a limit that is set anew; this one is not set anew, and no gate asks for it. Under `For the chain session:` stands in every case what is left: `Room: test:a11y <s> s of <timeout>, <x> times`; and `Owed: minPassed of test:e2e is not raised for this test until a whole run ends in time`, because `docs/HOWTO.md` asks for both numbers.

**Before an axe scan** move the mouse off every button: the primary `Button` under the mouse can fall below the contrast axe asks for (TAS5-S19-1, a fault of the shared button that is recorded and not repaired here). Leave no rule and no element out of the scan for it.

**`test:e2e` is not run whole here.** On this machine it ran into its 2,400 s before this test existed (209 tests passed, none failed; `docs/acceptance/suites.json`, 25 December 2026, 16:42), so its entry is red whatever this step does. The limit is not raised, no test is left out and that entry is not touched (board, orders 124, 132 and 139). In its place: this test alone (here and in the gate), the other files of `globex` once (here), **every** test of the suite in the three parts GitHub runs (`node tools/e2e/shard.mjs 1/3`, `2/3`, `3/3`, each in its time; the acceptance TAS5S16r), and GitHub's own `e2e` on the pull request (the closing merge). The report says so in the words of the board: `test:e2e: not run whole locally`, never that the suite passed. So `minPassed` of `test:e2e` stays, and `node tools/accept/run.mjs --floor` stays red for that one line until a whole run ends in time.

## Done when

- `pnpm test:e2e e2e/a11y/shared-screens.spec.ts` passes twice in a row on a fresh database each, in at most 90 s, aimed at 60 s; the report has the line `Browser test: <s> s`.
- The test can fail: with `removed` not drawn, with the sign-in leading to `/`, and with take back doing nothing (three changes tried by hand and put back) it is red each time; the report has the line `Mutations: 3 of 3 red`.
- `pnpm accept:run --only test:a11y --strict` passes (about 9 minutes, in the background), then `node tools/accept/run.mjs --floor --raise`: it raises `minPassed` of `test:a11y` to the number that passed, which is above that of the entry before, and still ends with 1 because of `test:e2e`, the one line it may name. Nothing else in `tools/accept/suites.json` differs.
- The other files that sign in on `globex` pass once with its two features on: `pnpm test:e2e $(grep -rlE 'globex|GLOBEX' e2e --include='*.spec.ts' | grep -vE '^e2e/(second-factor|pwa|perf|extras)/|shared-screens')`. The report has the line `Specs on globex: <n> passed, 0 failed`. A file that is red only because of the new entry in Settings: `STATUS: BLOCKED` with its name, not a change of that file.
- `pnpm test:second-factor` passes once: it builds its database with the same `reset.mjs` and signs in on `globex`. The report has the line `Second factor: <n> passed, 0 failed`.
- `pnpm test tools/test/e2e-shards.test.ts` passes: the new file is in exactly one part.
- `node tools/checks/e2e-gate.mjs` passes: nothing skipped, retried or left out of a scan.
- No browser test but this one is new or changed. The report has the lines `Room before:` (above), `Suites: test:a11y <s> s of <timeout>` and `test:e2e: not run whole locally` with the reason.
- `Verify:` as in the last section.

## Out of scope

- A copy by mail in the browser (its PDF is proven in TAS5S12r, its form in TAS5S19, taking it back in TAS5S28), more roles (the 5,000 pairs of TAS5S13r), new product work.

## Rules for this step

- Rules 4, 8, 14 and 16 of `autobuild/RULES.md` hold. No new dependency, no variable, no change of a frozen file. `@playwright/test` and `@axe-core/playwright` are there; no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- Browser suites share ports and a database: one at a time, never beside `pnpm verify` or a part of the suite.
- Each choice this brief leaves to you: one line `- TAS5S20: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. **If you changed anything under `packages/` or `apps/`**: also one full `pnpm verify` to its end (90 to 100 minutes, in the background with the time limit of the call at 7200000 ms, output in a file; do not stop it before 115) and the line `Verify: exit 0 in <s> s`. If not, the line `Verify: no code changed since TAS5S28`. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report).
- **Reviewer:** ask first whether the test can pass with a wrong app. If you change anything under `packages/` or `apps/`, run the test and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
