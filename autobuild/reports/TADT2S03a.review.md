# Review of TADT2S03a

Five problems found and mended, all in our test folder; no frozen contract file changed. `TTK` is `packages/server/test/advertising/platforms/tiktok`.

## Found and mended

1. **High: a "Done when" item did not hold.** The broken speaker "the day in UTC" was reported as found for another reason: the test also replaced the currency, and only the yen figures failed. With the zone alone changed, `checkPart` found nothing, because every fixture account with an end day lies west of UTC, where the mistake reads back as the same day. `checkPart` now says each answer with an end day once more for an account in Asia/Tokyo. The seven broken speakers now change one thing each, and each test names the problem it expects. "A missing next page" had been found partly by breaking an array.
2. **Medium: kinder than TikTok on states** (`secondaryStatus`, `TTK/speaker-read.ts`), against the lists of TikTok's page 1737174886619138:
   - a removed object with a reason for its rejection was said with that reason, so the wire read it as paused;
   - a paused, approved object was said to be in delivery, so its approval stayed visible; TikTok has one status and says `DISABLE`;
   - any text in `reviewReasons` was said as a status;
   - `CAMPAIGN_STATUS_AUDIT`, `CAMPAIGN_STATUS_AUDIT_DENY`, `CAMPAIGN_STATUS_REVIEW_PARTIALLY_APPROVED`, `CAMPAIGN_STATUS_CREATE` and `AD_STATUS_CREATE` are not on that page.
   Now each kind has its own words. A `limited` campaign throws, since TikTok has no word for it.
3. **Medium: `primary_status` was read and then ignored.** `STATUS_NOT_DELETE` still gave removed objects, so a wire that sent it would have passed. The answer now follows the word.
4. **Low: a path with `..` was accepted**: `/open_api/v1.3/../v1.2/campaign/get/` was heard as v1.3 (`TTK/speaker-request.ts`). The path is now read as it was sent.
5. **Low:** the page size when none is asked is 20 for `/identity/get/` (page 1740218420781057), not 10.

Each has a test in `TTK/speaker.test.ts`, except number 5. Added there too: the page number heard for five fixtures. `cursor` is in `unheard`, so the check would not notice a wrong page.

## The three files that later steps changed

None of the above is mended by TADT2S03b or TADT2S04. `fixture-check.ts` and `speaker-request.ts` are changed here; `speaker.ts` is not. I merged these changes with commit 5889ac128 in a temporary folder, since deleted: no conflict, and all speaker tests of the three steps passed.

## Checked

- 14 requests of the wire with one thing changed, against TikTok's pages (page 0, page sizes above the limit, `BC_AUTH_TT` without its Business Center, two keywords, a missing `promotion_type`, a filter or dimension of another level, an unknown metric or field, a renamed filter, a text for a list): 13 refused. The 14th, `STATUS_NOT_DELETE`, is allowed by TikTok and is problem 3.
- No code of the wire is repeated, beyond the form of the wire's identity ids, which the value itself has. Nothing copied, so no row in `THIRD_PARTY.md`. No secrets.
- Correction to the builder's report: the list of `primary_status` is on page 1737174886619138. It has six more words; the stand-in refuses those, which is stricter than TikTok.

## Left as it is

- The frame did change for a later step: TADT2S04 needed a header, a body size and a counter. That is done there.
- A query member named `__proto__` is dropped without an error. The wire cannot send it.

## Commands

- `node autobuild/steps/tadt2-checks.mjs` with `free`, `types`, `contract`, `scope TADT2S03a` and `tests TTK/speaker.test.ts` (42 tests): exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify` was not run, as contract section 1 says for a reviewer.

Changed after the full run: `packages/server/test/advertising/platforms/tiktok/fixture-check.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-read.ts`, `packages/server/test/advertising/platforms/tiktok/speaker-request.ts`, `packages/server/test/advertising/platforms/tiktok/speaker.test.ts`, `docs/DECISIONS.md` (one line)
