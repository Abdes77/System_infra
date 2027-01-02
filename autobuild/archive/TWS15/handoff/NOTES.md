# TWS15: notes for the builders and reviewers of the steps to come

The briefs cannot be changed while a step is issued, and the script issues the next one at once. What came up since they were written stands here and counts with them. The session points each agent to this page.

## Every step

Do not run the whole `pnpm verify` on this machine (board order 1574: GitHub's whole run on the closing commit stands for it, and the session starts it). Run the checks of the step, the test files that name what you changed, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The report has a line that begins with exactly `Deviations:` and says that the whole verify was not run here.

## TWS15S03, from the builder of S02

- The part shows the cards in the order the loader gives them: the loader applies `items`.
- The address of signup is complete in `packages/server/src/sites/addresses.ts`, null without `APP_DOMAIN`. The line in the log for a missing `APP_DOMAIN` is still to be built. On `.localhost` names it is `http` with the port; everywhere else `https`.
- Staff may save a description under a language tag the schema of the data refuses (`sr-latn`). One such tag makes the whole value unread: the loader leaves that tag out.

## TWS15S05

`main` with TWS3 (consent and visits on the websites) is merged while or after this step is built, before it is closed. What the draft says about personal data must stay true with and without `sites.tracking`: the built-in texts of the part `legal` say it; the draft adds nothing of its own about cookies or counting.

## TWS15S06, from the earlier reviews

- S04's reader planted nine faults in the real code; KWS26 found three as built and finds all nine now. Plant others than those in `autobuild/archive/TWS15/reports/TWS15S04.review.md`.
- Left on purpose: a plan named with the code of an offer that holds but cannot be paid for now has no card (W3, `docs/DECISIONS.md`).
- Documents, by the coordinator's correction of 2 January 2027 (orders 983 and 1679): the owner himself decides legal points, he is not sent to a lawyer, and he has been asked about this one already, so no document asks him again. `docs/HUMAN_TODO.md` 12.4 and 12.TWS15-1 say of the representative in the EU, in plain words: what GDPR article 27 asks (one sentence), the risk without one, our suggestion (name a representative service in the EU before the site is open there, and put its name and address into the privacy notice), and that until he answers the site stays closed for the EU. Read the article's text before writing what it asks; no guess.
- Under "not in yet" of the closing report: `recordSiteStep` for signup, first use, payment, renewal and cancelling (Q45.1506 in `autobuild/specs/TWS15B/SPEC.md`). The head of `packages/server/src/sites/visits/steps.ts` says TWS15 calls it: make it TWS15B there.

## TWS15S06: what is decided (2 January 2027, 15:55 UTC)

The independent price review is done: `autobuild/archive/TWS15/reports/TWS15prices.review.md`, accept with conditions, no must finding. `main` with TWS3 is merged. Do not review again; do this, lean, in this order:

1. **Finding 1 (load), repaired now and not left for later.** All statements of the plans' reading on the platform database, of the whole process and of every section and site, go through one place with one slot, so that one platform connection of the website process always stays free for the other companies' websites (`doorPool` in `sites/door` is the pattern). Who waits for the slot is under the same deadline as the reading. Test it as the reviewer measured it: `platform.trial_offers` locked, a page with two different `plans` sections asked again and again, and another company's site, with nothing kept in the process, answers 200 each time. The test fails with the old code.
2. **Finding 2:** a test that two different `plans` sections on one page do not share a reading; it fails when the key of the shared reading is a fixed value.
3. **The low findings:** a test for the entitlement in the key of kept pages; `DEPLOY_MODE` set means no link to signup (signup refuses everybody there). The other two stay as they are and get a line in `autobuild/FINDINGS.md` (TWS15-F1: a visitor who joins a slow reading can see a price up to 2.5 s old, signup refuses to start at it; TWS15-F2: only a person notices `PLAN_PRICES_MODE` of the other mode, check after each release).
4. **KWS2** once more (the joined code has more parts of a page), **KWS26**, **K1** and **K2**, each with `--gate`. `packages/server/test/signup` and `test/billing` are not changed.
5. **Documents**, as the brief and the notes above say; `docs/BUILD_REPORT.md` gets the track, with "not in yet": tests of prices and tokens (TWS15B), the steps after the website (`recordSiteStep`, TWS15B), the owner's postal address, the representative in the EU.
6. The merge itself was repaired in two places outside the track's folders, see that they are right: `tools/seed/templates.mjs` leaves out `templates/sites` (without it `pnpm seed:templates` stopped), and the key list and titles joined with TWS3's.
