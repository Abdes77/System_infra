STATUS: DONE

The speaker speaks all 37 operations. Below, `PT` is `packages/server/test/advertising/platforms/meta`.

Done when:

- **Paper.** The full verify was run once with the command of `TADF2-common.md`, section 3: `.tmp/tadf2-verify-TADF2S04b.log` ends `TADF2-EXIT 0`
  ("verify: ok in 1670.3 s"). No code changed after it. `node autobuild/steps/tadf2-checks.mjs paper TADF2S04b .tmp/report-TADF2S04b.md`: ok.
- **The ten operations, and all 37.** `speaker.test.ts`, "speaks all 37 operations" and "%s passes the check" for each name of `allOperations`. `OPEN` is gone.
- **Errors.** `speaker-manager.test.ts`, "every error the wire can answer": every row of `cases/errors.json` is said by the speaker and read by `parse` of its
  operation, with the class and code of its row, and also the outcome. Left out are only the rows of our own refusals (`dsa_name_missing`,
  `our_name_missing`, `dsa_name_too_long`, `dsa_unclear`): nothing is sent there, so Meta answers nothing. A test holds that list exactly.
- **Faults.** `speaker-faults.test.ts`: the unchanged wire gives no finding. Each of the four faults, planted by `faultyWire` (and `faultyOperation` for the
  six extras), is found at exactly the operations that have a place for it. The fifth run plants each fault at each single place, a member of a request
  or one of an answer that the wire reads: about 700 plants in 99 rows of fault and operation, and none passes. Dropped pages: 11 lists,
  `listConversions` and `readSpendByCountry` among them; wrong units: 14 operations; renamed members and swapped ids: all 37.
- `node autobuild/steps/tadf2-checks.mjs tests PT/speaker.test.ts PT/speaker-manager.test.ts PT/speaker-faults.test.ts`: ok.
  `T` (`pnpm test PT`): 14 files, 3324 tests passed.
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04b`: ok each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Verify: exit 0

Rule 14: nothing generic in this step

Not confirmed:
- The HTTP status of any error. Looked at on 25 December 2026: "Handling Errors", the error reference of the Marketing API, both pages on rate limits. The
  speaker follows the brief: the fixture's status, else 401 for 190, 403 for 200 to 299, else 400.
- What stands in the member `country` when Meta does not know it (page on breakdowns): the row then has no such member.
- That both lists of Pages can be read in one request, the members of a waiting request, and the name `access_status` for Pages of customers (guide on
  Pages, reference of `/{business}/client_pages`, which says that creating is not possible there).
- The form of the answers about hidden Instagram accounts and which token they need (guide "Set Up Instagram Accounts With Pages").
- The answer to setting the two European names, and how an account without them reads (reference of the ad account).
- When Meta answers a new video with `id` and when with `video_id` (reference of `advideos`, as in the research document).
- Which errors other than 80000 to 80014 come with `x-business-use-case-usage`. The page says "all API responses that are rate limited using the BUC
  logic"; the speaker writes the header for whichever code a wait is given with.
- Codes whose text stands on none of the pages opened are said as `(#<code>) An error`. Some texts are shortened (links and advice left out).

Provides:
- `PT/speaker.ts`: `metaSpeaker(look: Look): MetaSpeaker`; `MetaSpeaker extends Speaker` with `say(heard: Heard, result: Said): WireResponse`;
  type `Said` (`{ ok: false; code: string; retryAfterMs?: number | null }` beside the good result); `refusalOf` as before
- `PT/speaker/look.ts`, new and optional in `Look`: `clientPages?(managerId: string): { granted: readonly string[]; asked: readonly string[] } | null`,
  `isVideo?(adId: string): boolean`
- `PT/speaker/errors.ts`: `errorAnswer(code: string, heard: Heard, retryAfterMs?: number | null): WireResponse`
- `PT/speaker/manager.ts`: `hearManager`, `managerAnswers`; `PT/speaker/extras.ts`: `hearExtra`, `extraAnswers`
- `PT/speaker-check.ts`: `dayBegins(day: string, timeZone: string): number` is exported now
- `PT/faults.ts`: `type MetaFault`, `FAULTS`, `faultyWire(wire: AdsWire, fault: MetaFault): AdsWire`,
  `faultyOperation(operation: AnyOperation, fault: MetaFault): AnyOperation`, `plant(operation: AnyOperation, at: Planted): AnyOperation`,
  `placesInRequest(fault, request): Planted[]`, `placesInAnswer(fault, operation, ctx, input, response): Planted[]`, `interface Planted`

For TADR: one list, gathered from S03a, S03b, S04a and this step. Each point has its reason and the smallest addition that would settle it.
1. A request that names only an object says neither account, currency nor zone, so nothing with an amount or a day could be heard. Q41.1503: a speaker is
   made from a look, `(look) => Speaker`, with `account`, `owner` and `pageOf`. An archived or deleted object must keep its owner there.
2. `Heard` has no place for `fields`, for the states a list is narrowed to, or for `limit`. This speaker refuses other `fields` and states; the simulated platform
   chooses the size of a page. Q41.1503: one sentence that a speaker refuses what it cannot pass on, and `limit: number | null` in `Heard` if a run needs it.
3. The marker of `findByMarker` and of `findAccounts` is not in the request, because the wire compares by itself. Q41.1503: a sentence that the simulated platform
   answers with all objects of that kind below the parent, and with all accounts of the business.
4. `identityState` does not name the Page in its request, so the simulated platform cannot work out `state`. Q41.1503: for this operation the look gives both
   lists (`clientPages`), all of them; the speaker cuts them at 100, so `list_truncated` can happen. The value of `say` is not looked at.
5. `WireStatus` has one word, `removed`, for archived and deleted. In a search by marker it is said as `ARCHIVED`. Q41.1503: a sentence that a deleted
   object is never handed to the speaker there.
6. `WireAccount` has `spentMinor` only beside a cap; without one the speaker says `amount_spent` `"0"`, which Meta would not. Q41.1503: `spentMinor` in the look's
   account, for the run about the first cap.
7. `WireObject` does not say whether an ad shows a video, and its link then stands in another place. Q41.1503: `isVideo` in the look of Meta.
8. An error is a code alone. Q41.1503: `retryAfterMs?: number | null` beside `code` in the failed result of `say` (built here as `Said`). A blamed field
   has no place either; `field?: string` would settle that, and nothing needs it so far.
9. The runner must ask `refusalOf` before the simulated platform does anything, or a refused lead form would exist there. Q41.1503:
   `Speaker.refusalOf(heard): string | null`.
10. Meta answers `sendResults` as a whole, the output is an error per result. A differing count can only be read from the message of `count_mismatch`, and an error
    for some results only cannot be said. Q41.1503: a result of `say` for results that holds a count.
11. The speaker has no clock, so it cannot refuse an event that is too old or figures from too long ago. Q41.1503: `now` in the second argument of `hear`; until
    then the simulated platform judges the age.
12. A member that is absent from `Heard.input` is not known; it is not null. This holds for `kind`, `parentId`, `startDay`, `languages`, `strategy`, amounts, and for `billingId`
    of a new account on our credit line, which has no name in the request. Q41.1503: this sentence.
13. The amount of a new campaign's bid arrives with the ad set, as `bid.maxClickMinor`, also for a target. The cap is heard as the whole sum with
    `spentMinor` 0: it is set, never added. Q41.1503: a note per platform on what is heard elsewhere than it was put in.
14. `objectIds` of a new ad set or ad: the object it is made below, then the Page. Q41.1503: this order.
15. Values come back in the platform's own form: regions and cities without their country, places in the order countries, regions, cities, zips, points,
    `https://fb.me/` as the link of an ad with a form. Q41.1503: this sentence.
16. `listLeads` asks for the Page's token although Meta's guide is wider (Q41.1551, 1); `getLead` and the Instagram operations ask for none. No addition needed.
17. The check needs the wire's operations, not only its fixtures, or a fault in the wire is not seen. Q41.1504: `checkSpeaker(speaker, operations)`.
18. Fixtures do not show every amount or list: with them alone a wrong unit passed in `listAccounts`, `getObject`, `findByMarker` and `findAccounts`, and a lost page in
    `identityState`. Q41.1504: a check may say answers of its own beside the fixtures (`PROBES` here), or each such operation needs a fixture with an amount.
19. The four faults should be planted at every member, not at one. Q41.1504: this sentence; `plant` and the two `places...` functions show a way.
20. What the check cannot see: a `findByMarker` or `findAccounts` that no longer compares the marker (it needs a world with other objects, TADF2S12), and whose
    a changed object is, because `lookOf` gives the same owner for every id (TADF2S13). It is written at the top of `speaker-check.ts`. For `findAccounts` a
    test in `speaker-manager.test.ts` shows the comparison.

Deviations:
- **The size.** About 1,300 lines in six new files and about 600 changed ones, a little above the 1,600 of the brief.
- `PT/speaker/errors.ts` is a file the brief does not name. The errors moved there from `answer.ts`, with the texts of Meta's pages for most codes of the table.
- An existing test changed: `speaker.test.ts` said that `unreadable` cannot be said. `cases/errors.json` has a row for it, so it is now said as a success with
  `{}`; the test names three other words that cannot be said, and a new one covers `unreadable`. For `readPageInstagram` it still throws, because an empty answer
  means there that the Page has no such account.
- The status follows the fixture of the same operation, so 200 is said with 400 by `getAccount` and with 403 by `setBudget`. Code 2 alone keeps the 500 of its fixture
  everywhere.
- `media_agency` and `partner` are held to their one word too, for the same reason as `end_advertiser`.
- The speaker says a new video as `video_id` when the id ends in an even digit, so that both forms Meta lists occur.
- `dayBegins` is repaired for a clock that changes between midnight in the zone and in UTC. Cases: `Pacific/Auckland` (three days), and `America/Santiago`, where a day can
  begin at one o'clock.
- The check gained rules and lost none: the status, the wait and the form of its header, the business (before, any id of the input passed as the business),
  `unreadable` answers, and the answers of `PROBES`.
- `PT/fixtures.ts` needed no repair.
- Choices are recorded in seven lines at the end of `docs/DECISIONS.md`.

Skipped: none
