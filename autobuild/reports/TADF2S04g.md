STATUS: BLOCKED

The step's own files are built and their checks pass. Two things outside what the step may change keep it from being DONE:

1. **The door refuses two requests the brief did not list** (`sendResults` with a lead id), so by "Settled" the step is BLOCKED.
2. **The full `pnpm verify` ends with exit 1**: one test of `main` outside the track fails, also alone.

## What is missing, for the chain session

**A. `sendResults` with a large lead id (a step of the door, under its review).**
- Requests: `sendResults/build-lead-id` and `sendResults/build-lead-id-value`, as `build` writes them: `POST graph.facebook.com/v27.0/7700001/events` with `"user_data":{"lead_id":12345678901234567,...}`.
- Look: `checkAccount` at the tenant's door answers `unreadable`, managed and connected. `parsed` in `transport/accounts.ts` wants `JSON.stringify(JSON.parse(text)) === text`, and a number above 9,007,199,254,740,991 is not written back the same. `named` then also says `strange`, so `staysInAccount` is false. In `sendWire` this is `wrong_account` with an alarm for the tenant, and one such lead stops the whole batch.
- The wire takes lead ids of 15 to 17 digits and writes them as bare numbers (`results.ts`). Ids up to 9,007,199,254,740,991 pass, and the door then wants them vouched for (`merged.test.ts`, "the id of a lead").
- Why the planning run and `reach.test.ts` did not see it: they read the fixture's written `request`, where the id stands as `{"$int":"..."}`, not the request `build` returns.
- Either the door learns to read this one member, or the wire changes what it writes (not checked whether Meta takes the id as text). Neither is made here: the door and the wire are both "Do not change".

**B. `packages/server/test/advertising/transport/reach.test.ts`, "what the wires send stays in the account > meta: every request its wire really builds for an account".**
- Red in the one full run (1 of 115,741 tests) and red alone (1 of 200): `createPageInstagram/build.json: expected false to be true`.
- Cause: the test (TADH, in `main`) wants every `build` fixture of a wire to stay in the account but two of Microsoft and LinkedIn (`REFUSED`). This track's wire adds `createPageInstagram` and `readPageInstagram` (TADF2S02a, not in `origin/main`), whose path `page_backed_instagram_accounts` the door does not list (Q41.1552, 3: it stays out). It is red since the merge `ad9b315f9`, without this step's files.
- Smallest repair, if the path is to stay out: add `'meta createPageInstagram/build.json'` and `'meta readPageInstagram/build.json'` to `REFUSED` in that test. It is a test of the door outside "Owns", so it was not touched. The track cannot reach `main` green without it or a door entry.

## Done when

- Paper: the log is `.tmp/tadf2-verify-TADF2S04g.log` and ends `TADF2-EXIT 1` (see B). `paper` cannot say `ok` while verify is red; it was run on this report and asks only for the `Verify: exit 0` line and the log.
- `merged.test.ts`: done. One table, one line for each of the 111 build fixtures of the 40 operations (door, ids with their kind, answer); a missing or extra line or operation fails; copies with each id swapped and left out, the account swapped, another tenant's row, nothing given; managed and connected.
- `texts.test.ts`: done. Each field at its limit and one more, in letters and emoji; compared with `@erp/ads` and `@erp/ads-text`; a planted other number fails.
- `node autobuild/steps/tadf2-checks.mjs tests .../merged.test.ts .../texts.test.ts`: `tadf2-checks tests: ok` (396 tests).
- `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 19 files, 4631 tests passed.
- `needs TADH TADK`, `untouched`, `types`, `scope TADF2S04g`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: **exit 1** at `pnpm test` (B). Its typecheck, lint and check phases passed; 115,740 of 115,741 tests passed.

Verify: exit 1

The door refuses:
- `sendResults/build-lead-id`, `build-lead-id-value`: `checkAccount` (tenant) `unreadable`, `staysInAccount` false; managed and connected (A).
- `createPageInstagram/build` (`POST /3001/page_backed_instagram_accounts`), `readPageInstagram/build` (`GET` of the same path): `staysInAccount` false, so refused for a managed row only; a connected row passes. Known and expected (Q41.1550, 6), but red in `reach.test.ts` (B).
- Remark, the other way round: `DELETE /3001/subscribed_apps` with the Page given and owned passes `checkAccount` and `staysInAccount` (run once by hand). The wire builds none.
- Not refusals: `asksForPageToken` is true for `identityState`, `listIdentities` (2) and `requestIdentity`, not false for all as the brief says. None goes through the tenant's door; the manager's and discovery's own looks let them pass.

Not confirmed: none (no new request or answer was written).

Rule 14: nothing generic in this step

Provides:
- `TEXT_LIMITS: { headlines: 255, descriptions: 255, primaryTexts: 1024 }` and `refuseTexts(ad: Readonly<Record<'headlines' | 'descriptions' | 'primaryTexts', readonly string[]>>): 'text_too_long' | null` in `packages/server/src/advertising/platforms/meta/texts.ts`.
- The table of ids by build fixture in `packages/server/test/advertising/platforms/meta/merged.test.ts`, for TADF2S09a's `objectIds`. `+page:3001` at `listLeads` stands in no request: it is the Page whose token the request is sent with. The door does not ask for the campaign of a new ad set of a goal without a Page; the binding names it all the same.

For the screens: a text of an ad that is too long for Meta is refused with `text_too_long` (headline and description 255, main text 1,024 characters); no procedure yet.

Deviations:
- The table has the kind `instagram` (the Instagram account, an identity of `createAdOnInstagram`), which the brief's list of kinds does not name.
- The manager's calls run through `sendManager` with `connected.ts` (`closedFor`, `noteWrongAccount`, `sendThrough`) and `fake.ts` (the manager's row) replaced in the test, because its look for a Page's token is private. Nothing is sent, no database is read.
- The brief says "105 build fixtures"; there are 111 with TADF2S04h's.
- `merged.test.ts` states the two lead id refusals as the door's answer, so the test is green on what the door does today and fails when the door or the wire changes.

Skipped: none
