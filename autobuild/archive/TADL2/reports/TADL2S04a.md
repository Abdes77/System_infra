STATUS: DONE

# TADL2S04a: the speaker hears

All files are under `packages/server/test/advertising/platforms/linkedin/`.

## Done when

1. **Every `build*` fixture is heard as its input, but for the three lists; none is left out.** `hear.test.ts`, "as its own input, but for the three lists": `checkSpeaker(subject)` gives `[]` over all 72 `build*` fixtures of the 35 operations (28 and 7). An operation without a fixture, and a fixture folder without an operation, are problems of the check too (tested).
2. **Broken readers and broken lists are found.** "the check finds a broken reader": a dropped member (`endDay`), a number as text (`dailyMinor`), a kinder refusal (two kinds); besides these a wrong or missing account, a wrong id, a missing Page. "the check finds a broken list": a path that is sent (six, in the address and the body, as text, money and instant), an entry that changes nothing, a wrong expected value (the phone's rule on the e-mail), an unknown rule; and each path of `unheard.json` that is left out.
3. **A malformed request of each kind makes `hear` throw.** The table `BAD` in `hear.test.ts`: wrong methods, wrong and missing headers, members no page has, required ones missing, decimals, ends, tokens, and the rest of the form; each with the text of the refusal. Also, for every fixture with a JSON body, each member dropped, renamed, given another type and changed, and each parameter of each address: nothing goes unnoticed but the texts and page sizes named in the test (`FREE`, `SIZE`) and the end of `listLeads` (below).
4. **`EXTRAS` equals the names of `linkedinAds`**: "knows the seven extras by the names the wire has".
5. **`pnpm test packages/server/test/advertising/platforms/linkedin`**: 2 files, 277 tests, all passed.
6. **`For TADR:`** below.
7. **Gate.** `tadl2-checks.mjs free`, `fixtures TADL2S04a`, `scope`, `clean`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `report` and `verified` read this file, so they were not run by the builder.

Verify: exit 0 in 1699.7 s

The full `pnpm verify` under the shared lock, after the last change of code, tests and `docs/DECISIONS.md`: 1581 test files passed, 26 skipped; 62898 tests passed, 48 skipped.

Types in tests: checked with a config below `.tmp/` that extends the server's and includes the folder: no error.

Rule 14: no search. The speaker must be our own reading of LinkedIn's requests, apart from the wire's code. Used: `@erp/money` (decimals of a currency), Node's `crypto` and `util`. Nothing copied, no dependency added.

Pages opened: on 23 December 2026, `li-lms-2026-11`: `lead-sync/lead-sync-schema`, `integrations/ads/account-structure/create-and-manage-campaigns` (its last 2,329 characters, with the batch update, were not read), `integrations/ads/advertising-targeting/ads-targeting`. For every other form the source is `docs/research/advertising-wire-linkedin.md`.

Provides: test code only
- `speaker-types.ts`: `Heard`, `Speaker`
- `speaker/hear.ts`: `hear: Speaker['hear']`; `SAME_REQUEST: Readonly<Record<string, string>>`
- `speaker/restli.ts`: `refuse(why): never`, `unasked(why): never`, `members(x, what, required, optional?)`, `restValue(text): RestValue`, `readAddress(url): { path, query }`, `idIn(x, kind, what)`, `moneyIn`, `budgetIn`, `rangeIn`, `lastDayOf`, `dayIn` and smaller ones
- `fixture-check.ts`: `checkSpeaker(subject: Subject): string[]` (empty when all is right), `buildFixtures(folder: URL): BuildFixture[]`, `spotsOf(root, path): Spot[]`, `RULES`, the types `Subject`, `Lists`, `Changed`, `Alike`. The part for `hear` is the generator `hearProblems`; S04b adds its own for `say` to `checkSpeaker`

For TADR: what its frame (`shared/speaker-check.ts`) must know
- `SAME_REQUEST = { readState: 'getObject', 'manager.findAccounts': 'listAccounts' }`: these requests are the same bytes. The check hears the fixtures of the first under the second name; a run that asks for the first gets `Heard.operation` of the second, so `say` and the simulated platform must take both.
- `unheard.json` `{ operation: [path] }`: `.` goes into objects, `[]` into every element of a list. The members are removed from the input before the comparison. A path that no fixture's input has fails; so does one whose value stands in the request (as text, in capitals, as money with 2 or 3 decimals, a day as an instant or a record), unless another fixture with another value of the member has the same text at that place.
- `changed.json` `{ operation: [{ path, rule, reason }] }`: the rules are the closed list `RULES`; each gets the value, its owner, the whole input and the `ctx`. Shorter paths are applied first; entries of one depth all see the values of before. An unknown rule and an entry that changes nothing in any fixture fail.
- `alike.json` `{ operation: [{ path, groups, reason }] }`: `groups` is a list of groups (one reason, many groups); a value of a group is expected as the group's first.
- `Heard.input` leaves out the unheard members, and has `null` for `conversionId` when `sendResults` sends no event. `bytes` is `{ "$base64": … }`.
- The check also takes `malformed: { wrong, request }[]`, which the fixtures cannot give, and compares `accountId`, `managerId` and `objectIds` with the input and the `ctx`.
- `Heard` has no place for the end of the time range of `listLeads`: the speaker only checks that it is after the start. A wire that asked for too short a time would not be found.

Deviations: from the brief
- `changed.json` has more than the window's `to`, `email` and `phone`, because these inputs do not arrive as they are: `from` and `cursor` of `readFigures`, `query` of `findTargets` where LinkedIn cannot search, and `results`, `conversionId`, `valueMinor`, `currency` of `sendResults`. `alike.json` also has the languages (`[]` is English) and the categories without a field at LinkedIn.
- The speaker also throws for what LinkedIn would take but no input of ours says (`Nobody asks for it: …`), so that a mistake of the wire is not heard in silence. It is therefore stricter than LinkedIn in places, for example for a member LinkedIn has a default for.
- The lists are also confirmed by the real wire in `hear.test.ts`: another value of each unheard path gives the same request (four paths take one value only and the wire throws for others), and each group of `alike.json` gives one request.
- `test/fixtures.ts` of the wire is not used: `fixture-check.ts` reads any platform's folder itself.

For the reviewer:
- The wire sends `findTargets` for places with an empty text as `q=adTargetingFacet`; LinkedIn's table gives `locations` the typeahead only. The speaker refuses it; the wire was not changed.
- LinkedIn's page of the form's fields marks `state` as read only, and the wire sends `state: PUBLISHED` (question 2 of the research document, still open). The speaker takes it, as the fixture has it.
- Not heard as given, and in no fixture, so in no list: age limits between LinkedIn's ranges (30 to 40 is heard as 25 to 54; tested), names over 200 bytes (cut by the wire), a start day before today, a second headline or primary text (not sent).
- What needs a clock is not refused: a start that has passed (`DATE_TOO_EARLY`), events older than 90 days.

Ran beside the other builder: five short runs of this folder's tests between 03:17 and 03:29 while TADL2S06a's full verify was running, against the contract's rule of one at a time. Its log ends with `EXIT 0`.

Skipped: none. Nothing was sent to LinkedIn.

Size: 0 + 2935 (test code: speaker 1318, check 424, types 24, `hear.test.ts` 1169; JSON not counted). Over the estimate of 770: 35 forms are each read member by member.
