STATUS: DONE

The door in `main` refuses two of the 111 build fixtures of the 40 operations, both only for a managed account. `texts.ts` says when a text of an ad is longer than one of the two checks allows.

The files of the first run came back with `git apply --3way autobuild/failed/TADF2S04g.patch`. Since then only `merged.test.ts` changed, as the brief lists it, and one line was added to `docs/DECISIONS.md`.

## Done when

- Paper: the full verify was made once with the command of `TADF2-common.md`, section 3. `.tmp/tadf2-verify-TADF2S04g.log` ends `TADF2-EXIT 0`: 115,784 tests passed, 63 skipped by the suite itself. `node autobuild/steps/tadf2-checks.mjs paper TADF2S04g .tmp/report-TADF2S04g.md` was run on this report before it was copied.

Verify: exit 0

- `merged.test.ts`: one table with a line (door, ids with their kind, answer) for each of the 111 build fixtures; a missing or extra line or operation fails; copies with each id swapped and left out, the account swapped, another tenant's row, nothing given; managed and connected. The two `sendResults` lines with a lead id answer `ok`. Lead ids of 15 to 17 digits are read, wanted and passed, and another id is refused, also one that differs in the last digit only.
- `texts.test.ts`: each field at its limit and one more, in letters and emoji; compared with `@erp/ads` and `@erp/ads-text`; a planted other number fails.
- `node autobuild/steps/tadf2-checks.mjs tests .../merged.test.ts .../texts.test.ts`: `tadf2-checks tests: ok` (401 tests).
- `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 19 files, 4636 tests passed.
- `needs TADH TADK`, `untouched`, `types`, `scope TADF2S04g`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

The door refuses:
- `createPageInstagram/build` (`POST /3001/page_backed_instagram_accounts`): `staysInAccount` false, so refused for a managed row; a connected row passes. Expected (Q41.1550, 6); nothing calls it.
- `readPageInstagram/build` (`GET` of the same path): the same look, the same answer.
- Nothing else: `checkRequest` refuses none, and every other request passes its door when the ids it names are given and owned.
- Remark for the chain session, the other way round: `DELETE /3001/subscribed_apps` with the Page given and owned passes `checkAccount` and `staysInAccount`, managed and connected (run once by hand). The wire builds none.

Rule 14: nothing generic in this step

Not confirmed: none (no new request or answer was written).

Provides:
- `TEXT_LIMITS: { headlines: 255, descriptions: 255, primaryTexts: 1024 }` and `refuseTexts(ad: Readonly<Record<'headlines' | 'descriptions' | 'primaryTexts', readonly string[]>>): 'text_too_long' | null` in `packages/server/src/advertising/platforms/meta/texts.ts`.
- The table of ids by build fixture in `packages/server/test/advertising/platforms/meta/merged.test.ts`, for TADF2S09a's `objectIds`. `+page:3001` at `listLeads` stands in no request: it is the Page whose token the request is sent with. The door does not ask for the campaign of a new ad set of a goal without a Page; the binding names it all the same.

For the screens: a text of an ad that is too long for Meta is refused with `text_too_long` (headline and description 255, main text 1,024 characters); no procedure yet.

Deviations:
- The table has the kind `instagram` (the Instagram account, an identity of `createAdOnInstagram`), which the brief's list of kinds does not name.
- The manager's calls run through `sendManager` with `connected.ts` (`closedFor`, `noteWrongAccount`, `sendThrough`) and `fake.ts` (the manager's row) replaced in the test, because its look for a Page's token is private. Nothing is sent, no database is read.
- `git apply --3way` left the three files of the patch in the git index. Nothing was committed.

Skipped: none
