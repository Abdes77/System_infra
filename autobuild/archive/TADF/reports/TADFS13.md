STATUS: DONE

`packages/ads-wire-meta/test/harden.test.ts` (new, 206 tests, all tagged `harden:`) attacks all 31 operations with the inputs of the
fixtures, broken in one place at a time. Run once against the code as it was before this step, 64 of the 206 failed; after the repairs all pass.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s13` -> `tadf-checks cases s13: ok`
- `node autobuild/steps/tadf-checks.mjs kad14` -> `tadf-checks kad14 : ok` (31 of 31, 100 %)
- `node autobuild/steps/tadf-checks.mjs package` -> `tadf-checks package : ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- `node autobuild/steps/tadf-checks.mjs drift TADFS13` -> `tadf-checks drift TADFS13: ok`
- The full verify, run once on the finished code: `verify: ok in 1393.3 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: all tests of the package (29 files, 1,975 passed), `scope TADFS13` -> `ok`, `test/harden.test.ts` through `tsc` -> no error.

Findings: repaired, each with its test in `test/harden.test.ts` (the text after `harden:`) and the repair.

1. **An error beside a good status counted as "certainly not done".** `{"id":"5","error":{"code":100}}` with status 200, a redirect or no
   status was `not_applied`, though the change can have been made. The same held for a 4xx whose code could not be read. Tests: "an error of
   a known code beside status ...", "5,000 broken answers of ...". Repair in `src/errors.ts`: only a 4xx with a readable code is `not_applied`.
2. **803 with a status 5xx, or none, read as "does not exist"** in `getObject` and `getLead`. Test: "5,000 broken answers of getObject".
   Repair in `src/answers.ts` (`readOrAbsent`): null only with a status from 200 to 499.
3. **Ids in answers that are none were taken for proof:** `1.5e19` (digits lost), `["5"]`, `0`, over 20 digits. Test: "a bare id that lost
   digits ...". Repair: one `idOf` in `src/answers.ts`, also for leads and the lead notification.
4. **`01001` and `1001` were two accounts to us, and ids of any length passed.** Tests: "the id ... in every place of an id", "an id with a
   zero in front ...". Repair in `src/request.ts` (`digits`): 1 to 20 digits without a zero in front.
5. **An unknown kind of result (`refunded`) went out as a customer won; a consent of `denied` was sent; one broken result threw away the whole
   request.** Test: "a result with ... is refused alone". Repair in `src/results.ts`: `bad_kind`, `no_consent`, `bad_result`.
6. **`ctx.currencyDigits` that are not those of the currency** made budgets, bids, the cap and figures wrong by a hundred. Test: "digits that are
   not those of the currency ...". Repair in `src/money.ts` (`checkDigits`), used in `src/objects.ts` and `src/figures.ts`.
7. **No body was measured against 262,144 bytes** but that of images. Tests: "every text of every operation grown by ...", "thousands of
   places or interests ...". Repair in `src/request.ts`: a `TypeError`; an address over 16,384 characters throws too (that number is ours).
8. **A long row of blanks inside an e-mail or phone stopped the process:** the test with 200,000 blanks took 176 s, now under 2 s. Test: "a
   row of 200,000 blanks ...". Repair in `src/hash.ts` (`trimmed`).
9. **A next cursor equal to the one asked for** would be read for ever; an absent cursor or one that is no text asked for the first page or went
   out. Tests: "a next page that is the same page ...", "a cursor that is absent ...". Repair in `src/answers.ts` (`readPage`, `pageQuery`).
10. **Links with a name before the host, a `\`, a control character or a broken host** went into ads and videos. Test: "the link ... goes into no
    ad, video or lead form". Repair in `src/media.ts` (`webLink`), which `src/leads.ts` now uses too.
11. **Half a character (a cut emoji) went out in a body.** Test: "half a character in a text throws ...". Repair in `src/request.ts`.
12. **A broken header could name a wait of thousands of years.** Test: "a wait of years ...". Repair in `src/errors.ts`: one day at most.
13. **`createAd` with a phone and a video lost the web address** (settled by the orchestrator). Test: "a phone and a video throw and say why ...".
    Repair in `src/ad.ts`, `WIRE_NOTES`, `docs/DECISIONS.md`.

Tried, and no fault:
- Cursors with `&`, `#`, `..`, `%2F`, JSON with an account id, line breaks, placeholders: "the cursor ... stays inside its own part".
- `{{secret:...}}` in every text, id, cursor and link: "... puts no secret into address or header". It may stand in a body; the gate
  (`packages/egress/src/request.ts`) fills in placeholders in address and headers only.
- Huge, negative, fractional and unsafe amounts: "huge, negative, fractional ...", "the value ... refuses its result". A cap made of what
  `getAccount` read is never under what was spent, in every currency: "a cap made of ...".
- Clock changes, days without 00:00, Samoa's missing day, 29 February, the turn of the year, an `end_time` that is empty, 0 or past: the tests
  under "days". `9999-12-31` goes out as an ordinary last day; what is too far is the caller's rule.
- Refused, too old and good results together with equal keys: "refused, too old and good results together". If Meta counts two equal ones
  as one, all sent ones are `unknown`.
- `requestId` with a line break, a placeholder or 129 characters: "the requestId ... throws"; no other operation has the header.
- A special category with a city, a zip or a small radius: "... throws with every category". The wire cannot see that a campaign has a category
  when the ad set's input leaves it out; `WIRE_NOTES` now says so.
- Frozen inputs: "frozen inputs of ... are not changed, and two calls are equal", for all 31.
- With a lead form `finalUrl` is not sent, because Meta fixes the link (as the fixtures have it); `WIRE_NOTES` now says so.

Notices: none found. `src` was searched for "copyright", "@license", "SPDX", links to GitHub or GitLab and names of Meta's SDK. The only links
are to pages of developers.facebook.com, plus `https://fb.me/`, the link Meta wants in an ad with a lead form.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: `src/errors.ts` (findings 1 and 12), `src/request.ts` (findings 4, 7 and 11), `src/money.ts` (finding 6), with the
faults and tests above. All fixtures of all 31 operations still pass unchanged.

Changed test: `test/ad.test.ts`, "ad-call: a phone gives CALL_NOW with tel: ...", expected a call button on a video. That is what the brief now
forbids, so that line expects the `TypeError`.

Deviations:
- Q41.709 takes the greatest wait of the header as it is; more than a day now counts as a day. Meta's pages name windows of a minute, an hour and
  24 hours.
- `uploadImage` keeps its own check of 6,291,456 bytes; `postRequest` measures only bodies without a limit of their own.

For the chain session (outside the package): TADF2 must hand over `ctx.currencyDigits` from `packages/money`, and TADC only the kinds and
consents of the contract; anything else is now refused.

Skipped: none
