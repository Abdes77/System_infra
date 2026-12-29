STATUS: DONE

# TADBS13b · Harden: attack the wire and repair what gives way

## Done when

- **`hardening.test.ts` has a named case for items 1 to 8 and for every finding; none measures time.**
  84 cases in eight groups, `1. answers` to `8. freezing`. `node autobuild/checks/tadb-checks.mjs tests
  hardening.test.ts:20 conformance.test.ts:150 all:320`: `4112 tests passed`, `tadb tests ok`.
  Slowest cases alone: 727 ms and 491 ms (the two bombs, which must pass 64 MiB), 577 ms (personal data in
  every text of every input), 397 ms (placeholders), 351 ms (the 5,000 answers). Three cases had taken 1.5 to
  4 s and got smaller work.
- **Checks.** `changed`, `fixtures all`, `surface`, `kpi`, `wire`, `scope frozen` and `scope`: each printed
  `tadb … ok`. `kpi`: `KAD14: 31 of 31 operations with build, answer and error fixture; 9 confirmed, 22
  unconfirmed` and `Plain contact data: 0 in 560 requests`.
- `node tools/db/ensure.mjs && pnpm test packages/ads-wire-microsoft`: 26 files, 4112 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full verify, one run, green at the first try; nothing but this report was written afterwards:

Verify: exit 0
Verify time: 1690 s

**Undone, one at a time.** I took back the repairs of findings 1 to 11 and 13 to 15 in `src` (3 in each of its files, 10
through one of its notes, 11 through the deep freeze, the notes and `IMAGE_LIMITS`) and ran the package's tests each time: a case of
`hardening.test.ts` failed every time. Not proved this way: the other notes of 10, which the same case asks for by their words;
12, a sentence no test asks for; and 16 and 17, which are repairs of the test itself (I broke `src` instead and saw them fail).

Rule 14: nothing generic was written. `csv-parse`, `fflate` and `libphonenumber-js`, all installed, stay; the
random numbers of the test are the public algorithm mulberry32, eight lines written in the test. No search on npm or
GitHub, no new dependency, no copied file.

## Probed:

1. **Answers.** 5,000 from a fixed seed over all 31 operations: values of a wrong type at any depth, members taken
   out, doubled and added (`__proto__` and all lists of errors too), cut anywhere, a byte that is not UTF-8, HTML, 5,000 levels deep,
   a fault under 200, ten statuses. A judge written from the contract, not from the code, says when a change is
   certain. Also: HTML under each status 100 to 599 for each change; a message of 8 million characters; JSON 50,000
   levels deep (by hand 4 million); 2.6 million partial errors; `{}` with `trackingid` (conformance test). Findings 1 to 5, 14.
2. **Files.** Zip and GZip of 66 MiB of zeros with a false size, bytes given out counted; wrong size and sum; two
   files; a list that claims 65,535; the names `../../etc/passwd`, `__proto__` and a placeholder; a million columns, open quotes, a
   footer; a GZip of several members, with junk or half a member behind it. Finding 6.
3. **Account.** Ids that disagree in header, body and scope; the header twice in other case; a member twice, also with
   an escape in its name; 16 bad ids (line break, slash, `?`, placeholder, `__proto__`, Arabic digits, 20 digits) in the context and in
   every id of every input. Finding 7.
4. **Money and days.** 309 amounts from 0 to the greatest safe number in JPY, USD and KWD, compared by whole-number
   arithmetic on the text that is sent; negative, fraction, `NaN`, infinite; report sums; 29 February of a leap, a common
   and a century year; year's end; the nights of the time change in three zones; 90 days over year and time change. Nothing found.
5. **Placeholders.** In each text of each input and context, whole and added, in capitals and URL-encoded: address,
   headers and `secrets` stay the same or the input is refused. In the two download addresses in path, query, fragment, host and user part.
   Finding 8. Digits that are encoded too (`%25%37%42`) pass: the gate fills in only a literal `{{secret:`
   (`packages/egress/src/request.ts`), so no token can get there.
6. **Personal data.** E-mail, phone and both hashes, as they are, URL-encoded, in base64 and in capitals, in five
   members of partial errors and faults; a person's values in every text of every input, against message, stack and `cause`;
   the notes. Nothing found for personal data; finding 9 for a token.
7. **Contract.** Findings 3, 4, 10, 12, 13, 15. Held: `null` lists, unreadable campaigns, places not in force, intents
   that are not certain, `--` in `Spend`, `setTargets` without a wanted place.
8. **Freezing.** Every good fixture with frozen context and input; every object reachable from the exports; two
   requests and two answers that share nothing. Finding 11.
9. **The joining step.** I read `WIRE_NOTES` against the code sentence by sentence, looked for one thing done in two ways,
   and compared the promises of TADBS12b with the assertions. Findings 4, 7, 10, 13, 16, 17.

## Found:

| # | Weakness | Repair | Case in `hardening.test.ts` |
| --- | --- | --- | --- |
| 1 | `parse` threw a `RangeError` for a message with one word of some 5 million characters (lists may have 8 MiB): the token pattern ran out of stack | `errors.ts` reads the first 65,536 characters of a text and drops the word at the cut | 1, "survives a message of megabytes" |
| 2 | A change was `ok`, and a list "none", with an error in a list nobody read: `NestedPartialErrors` beside `PartialErrors: []` and the reverse, `BatchErrors`, `EditorialErrors`, an `ApplicationFault` that is no object | `faultOf` knows which list the operation reads; an entry in another one is `unreadable` | 1, "takes an error in …" (7 cases) |
| 3 | `not_applied` though something may be done: a fault beside ids in `createKeywords` and `addNegativeKeywords`, beside ids of another form in `setTargets` and `createPhone`, beside a `CustomerId` or an unreadable `AccountId` in `createAccount`, beside the list of a `PUT` | the class stays, the outcome is `unknown`; one function, `holdsNothing`, decides what counts as nothing | 7, "says unknown when an id stands beside …" |
| 4 | Two ids for one object counted as done; keywords and phone already asked for the exact number | `createdId` takes exactly one | 1, "does not take one of two ids …" |
| 5 | Cutting personal values from texts of full length: 350 long addresses with 350 long messages took 12 s | the last character is compared first | 1, "looks for a value at the end …" (counts comparisons) |
| 6 | 64 MiB of commas, 64 KiB packed, blocked the process for 58 s with 1.1 GB: `csv-parse` counts the text between commas, not the commas | `readTable` refuses a line over 65,536 bytes before the parser sees it (now 1 ms) | 2, "does not hand a line of more than 64 KiB …" |
| 7 | An object kind such as `__proto__` gave a request to the address `undefined/undefined`; `setStatus` refused it | `objects.ts` refuses it with `not_supported` | 3, "makes no address of a kind …" |
| 8 | `https://xn--a.blob.core.windows.net/…` passed; `accountOf` then threw the platform's error, which carries the whole link, and the link is a key | `downloadRequest` also asks `URL.canParse` | 5, "an address that a URL parser cannot read …" |
| 9 | A short token (the developer token) that Microsoft repeats in a message stayed in it | cut out by the name in front of it | 6, "a short token is cut out …" |
| 10 | Refusals no note named: the form of a marker in the four creates, an amount too large, a body over 262,144 bytes, a goal name with half a character | the notes say so | 7, "refuses nothing the contract allows without a word in the note" |
| 11 | A caller could change `IMAGE_LIMITS` and so lift the limit of the next upload; `wire`, its `hosts`, `WIRE_NOTES` and both side operations were open too | all frozen, in depth | 8, "gives out nothing …", "keeps its limits …" |
| 12 | The notes did not say what an unplaced error means | sentence in the note of `sendResults` | none: a text only |
| 13 | A partial error that names none of several results gave each of them `not_applied`, though the others may be applied; a repeat of results with only hashes could count twice | outcome `unknown` with more than one item; two fixtures corrected, each with its row | 7, "says unknown for an error that names none …" |
| 14 | `listConversions` silently passed over a goal without a readable kind or status | `unreadable` | 7, "listConversions does not pass over …" |
| 15 | `createAccount` sent any text as currency, for an account that can never be unlinked; `createConversion` refused it | refused (`bad_currency`), noted | 7, "refuses an account in what is no currency" |
| 16 | Conformance: "leaves its input as it was" compared with an input that had been through `build` already, so an ordering of it went unseen | compares with the file read anew | `conformance.test.ts`; seen red with a `build` that reorders its words |
| 17 | Conformance: a read could answer `ok` to cut JSON, a list or `null` under 200 | must be an error for all but the two files | `conformance.test.ts`; seen red with `Accounts` read from no object |

**Looked at and left:**

- `findByMarker` reads an ad of our kind with `FinalUrls: null` as "not ours", and a caller might then make a second ad. The fixture
  `findByMarker/answer-ad.json` says so on purpose and no page contradicts it. For the live check: does Microsoft ever send this?
- A file within all limits can still hold the process for a while: 6 million tiny rows (64 MiB unpacked) about 10 s, 64 MiB of empty
  lines or of 64 KiB rows 3 to 5 s, 8 MiB of nested JSON 1.5 s. The limits are the design's; the caller should read files in a worker.
- A member that stands twice in an answer: `JSON.parse` keeps the last. `accountOf` guards our own requests against it; answers are not guarded.
- `createPhone` leaves the firm's own number in a message of Microsoft's: it is no customer's.

For the chain session: none.

## Deviations:

- Faults in earlier files of `src`, repaired there: `errors.ts`, `create.ts`, `keywords.ts`, `targeting.ts`, `call.ts`, `manager.ts`,
  `objects.ts`, `request.ts`, `results.ts`, `unpack.ts` (tests in the test file of each, `unpack.ts` in `report-file.test.ts`); `hash.ts` (its new
  test guards the result, the work is counted only in `hardening.test.ts`); `media.ts`, `index.ts`, `notes.ts` and the notes of
  `change.ts` (tests only in `hardening.test.ts`).
- Finding 2 goes beyond the settled list of TADBS04 for a fault under 2xx: that list stays, and what is new is `unreadable`, not a fault.
- Finding 4 is stricter than "an id at place 0" of TADBS06b: one id and no other.
- Corrected fixtures: `changes/cases.json` (two cases) and `sendResults/answer-error-without-index.json`, both by the contract's words on `outcome`,
  with rows in `CORRECTIONS.md`.
- Six lines in `docs/DECISIONS.md`.

Skipped: none. No live check belongs to this step.
