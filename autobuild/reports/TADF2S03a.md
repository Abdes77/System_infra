STATUS: DONE

# TADF2S03a: the speaker, its frame, and reading

`PT` is `packages/server/test/advertising/platforms/meta`.

## Done when

- **The seven operations pass the check; the 29 others stand in `OPEN`.** `speaker.test.ts`, "the speaker of Meta":
  `listAccounts`, `getAccount`, `listIdentities`, `listObjects`, `getObject`, `findByMarker` and `findTargets` give no finding.
  Each of the 29 names in `OPEN` is run too and must still give one, so the list cannot go stale.
- **The check itself is proven.** A renamed member, a number as text (and a text as number), a dropped `paging.next` and an entry of
  `unheard.json` that stands in the request are each found, the last one also when the speaker itself keeps quiet about the member.
  Besides: an amount in a wrong unit, an error in another form, another account, a foreign id, an entry that names nothing,
  and faults planted in copies of the wire's operations (a member, an id, a unit, the next page).
- **Imports.** "the speaker shares no code with the wire" reads `PT/speaker.ts` and `PT/speaker/*.ts`: types only from
  `@erp/ads-wire-meta`; eight planted imports are each seen.
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts`: 134 passed, ok
- `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 8 files, 2644 tests passed. This ran just before the last edit, which replaced one
  sample text in `speaker.test.ts`; the full verify after it covers the folder again.
- `tadf2-checks` `free`, `untouched`, `types`, `scope TADF2S03a`: each ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (also before that last edit; the full verify ran them again)
- the full `pnpm verify`, first run, no failure:

Verify: exit 0

By hand, after the code was finished: five faults planted one at a time in the wire's files, each found, each undone from a copy (`untouched` ok, no change of the
wire package in `git status`): a field with another name in `fields`; `timezone_name` read from another member; a budget read as USD; the account's id
where the parent's belongs; `paging.next` ignored.

Rule 14: nothing generic in this step. The offset of a time zone comes from `Intl`.

Not confirmed:
- the status of an error. No page names one: 401 for 190 is the brief's, 500 for code 2 the fixture's, else 400 (error handling guide, opened 2026-12-24)
- the body of `http_500`: said empty
- `effective_status` `PENDING_PROCESS`, said for a campaign whose review is unknown: from the research document, in no enum of Meta
- a list without entries and without a next page is said as `{"data":[]}`, as in the fixture of `readPageInstagram`; the page on paging does not show it
- what the fixtures themselves mark as not confirmed: the unit of a budget and of `amount_spent` when read, 803 for an unknown object
- the text of an error that has no row in `answer.ts` is made up (`(#<code>) An error`)

Provides:
- `PT/speaker.ts`: `metaSpeaker(look: Look): Speaker`, `refusalOf(heard: Heard, look: Look): string | null`; types `Heard`, `Speaker`, `Json`, `Look`, `Money`
- `PT/speaker-check.ts`: `checkSpeaker(speaker: (look: Look) => Speaker, operations: ReadonlyMap<string, AnyOperation>, { unheard?, heardAs? }): string[]`,
  `HEARD_AS` (empty), `UNHEARD`, `lookOf(ctx: WireContext): Look`; types `HeardAs`, `Unheard`, `CheckedAgainst`
- `PT/speaker/request.ts`: `takeApart(request): Parts`, `refuse`, `members`, `idOf`, `isId`, `accountOf`, `listOf`, `sameNames`
- `PT/speaker/answer.ts`: `jsonAnswer`, `pageAnswer`, `errorAnswer(code, id)`, `amount(minor, money)`, `lastSecond(day, timeZone)`, `cannotSay`
- `PT/speaker/look.ts`: `Look`, `Money`, `Understood`, and `Hearer` and `Sayer`, the shapes of a part. A later part adds its hearer to `HEARERS` and its answers to `SAYERS` in `speaker.ts`; the Page rule
  gets its operations in `ACTS_ON_PAGE`, which is empty, so its branches for 190 and 200 are not tested yet (S04a)

For TADR:
1. `hear` needs `Look`: a request that names only an object says neither account nor currency nor zone. Q41.1503 gives `hear` the request alone.
2. `Heard` has no place for `fields`, for the states a list is narrowed to, or for `limit`. This speaker refuses other `fields` and states than those it answers; `limit` is read but not passed on, so the
   simulated platform chooses the size of a page by itself.
3. `findByMarker` is heard without its marker, because the wire compares by itself: the simulated platform must answer with all objects of that kind below the parent.
4. `WireStatus` has one word, `removed`, for archived and deleted. In a search by marker it is said as `ARCHIVED`; a deleted object must not be handed to the speaker there, as Meta never finds one.
5. `WireAccount` holds `spentMinor` only together with a cap. Without one the speaker says `amount_spent` `"0"`, which Meta would not; a run about the first cap of an account needs the real sum.
6. An error is a code alone: no wait, no field named. A rate error is said without the header of the wait until S04b.
7. The check needs the wire's operations and not only its fixtures, else a fault in the wire is not seen.

Deviations:
- **The size.** About 1,550 new lines of code and tests, where the common rules name about 770. The frame, seven operations, the check and the proofs of the check are all new; nothing belongs to a later step.
- `fields` and `effective_status` are taken more strictly than Meta takes them (reason in `docs/DECISIONS.md`).
- `Look` stands in `PT/speaker/look.ts`, a file the brief does not name, because the content of `types.ts` is going to be replaced.
- The check does more than asked: accounts and ids beside the input, members that are always there (from two recorded objects on), entries that name nothing.
- An id that a fixture sends as a bare number too long for JavaScript (`getObject/answer-bare-id.json`) counts as recorded text, as Meta's pages have it.
- An ad without a link has `creative` in a list and none when read alone, because the recorded answers are so.
- Error fixtures without an `error` of Meta in the body (such as a missing `success`) are not said: no code leads to them. None belongs to these seven operations.
- The wire's `src/` was opened only after the code was finished, to plant the five faults above; nothing was written from it.

Skipped: none
