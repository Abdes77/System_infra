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

- S04's reader planted nine faults in the real code; KWS26 found three as built and finds all nine now. Plant others than those in `autobuild/reports/TWS15S04.review.md`.
- Left on purpose: a plan named with the code of an offer that holds but cannot be paid for now has no card (W3, `docs/DECISIONS.md`).
- Documents, by the chain session's word of 2 January 2027: `docs/HUMAN_TODO.md` 12.4 (the lawyer's list) gets the question "Vanyre Group LLC in the US sells to people and companies in the EU: does it need a representative in the EU (GDPR article 27), and who? If yes, name and address go into the privacy notice before the owner's site is open to the EU." And 12.TWS15-1 gets the line that the site does not go online for the EU before that answer.
- Under "not in yet" of the closing report: `recordSiteStep` for signup, first use, payment, renewal and cancelling (Q45.1506 in `autobuild/specs/TWS15B/SPEC.md`). The head of `packages/server/src/sites/visits/steps.ts` says TWS15 calls it: make it TWS15B there.
