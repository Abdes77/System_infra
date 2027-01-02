# TWS15: notes for the builders and reviewers of the steps to come

The briefs cannot be changed while a step is issued, and the script issues the next one at once. What came up since they were written stands here and counts with them. The session points each agent to this page.

## Every step

Do not run the whole `pnpm verify` on this machine (board order 1574: GitHub's whole run on the closing commit stands for it, and the session starts it). Run the checks of the step, the test files that name what you changed, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The report has a line that begins with exactly `Deviations:` and says that the whole verify was not run here.

## TWS15S03, from the builder of S02

- The part shows the cards in the order the loader gives them: the loader applies `items`.
- The address of signup is complete in `packages/server/src/sites/addresses.ts`, null without `APP_DOMAIN`. The line in the log for a missing `APP_DOMAIN` is still to be built. On `.localhost` names it is `http` with the port; everywhere else `https`.
- Staff may save a description under a language tag the schema of the data refuses (`sr-latn`). One such tag makes the whole value unread: the loader leaves that tag out.
