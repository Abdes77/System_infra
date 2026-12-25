# TPO12S03b: No throw after a sending, and the method belongs to the path

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S03b`.

## Outcome

A second reading of TPO12S02c wrote 21 wrong readers and some 90 odd requests. The code of TPO12S03 has none of the harmful faults; but nothing would notice if it got one, or if TPO12S05 is built with one. After this step the recorded run and the tests notice, and `src/request.ts` writes only the requests Google is really asked.

## Read

- `autobuild/steps/TPO12-COMMON.md`; `packages/posts-wire-google/src/{request,accounts,post,errors}.ts`
- `packages/posts-wire-google/test/recorded/{run,run.test,requests}.ts`, `test/{request,accounts,post}.test.ts`; `## Errors` of `docs/research/posting-google.md`

## Owns

`packages/posts-wire-google/src/{request,accounts,post}.ts`, `test/recorded/{run,run.test}.ts`, `test/{request,accounts,post,account-of}.test.ts`; `docs/DECISIONS.md`. If a new case shows a fault in another file of `src/`, repair it there and say so in the report.

## Do not change

The paths under `protect` of this step. Nothing gets looser; no case goes.

## What is built

**1. `src/request.ts`: the method stands beside the path.** The map from the host to its paths names the methods each path is asked with: `/v1/accounts`, `/v1/accounts/<Id>/locations` and `/v1/locations/<Id>` `GET` alone; `…/localPosts` `GET` and `POST`; `…/localPosts/<Id>` `GET`, `PATCH`, `DELETE`. Anything else is a `TypeError` with fixed words. Today `del(PLACES_HOST, '/v1/locations/2002')` is written with the token's header, and it would delete the customer's profile; nobody calls it, and nobody shall be able to.

**2. `src/request.ts`: callers past the types.** Each a `TypeError` with fixed words, without `cause` and without anything of the input:

- `post` and `patch` with a body that is null, undefined or no object (a `PATCH` with a mask and no body may empty the text);
- a query that is no plain object (`Object.prototype` or null as its prototype): a `Map`, `URLSearchParams`, a list, `''` or a number is written as no query today, and a `pageToken` vanishes;
- a query whose member throws when it is read (a getter, a `Proxy`): one fixed sentence, never the thrown error itself;
- in a body, a member of a **list** that is undefined, a function or a symbol, and a `Date` that is none: they go out as null today. A member of an object that is undefined is left out, as before (the builders of TPO12S03 may use it).

**3. The recorded run** (`test/recorded/run.ts`), two new cases for every key:

| Case (its name behind the key) | What is asked |
| --- | --- |
| `no member of another kind makes it throw` | each member of each good answer, at every depth and in every list, one after the other: gone, `null`, `0`, `"x"`, `[]`, `{}`, `true`. The reader never throws; what it answers is `ok: true`, or an error of a known class with a code of `CODES` and a wait only on `later` |
| `Google's own errors are errors` | the rows of the table in `src/errors.ts`, written out here once more and not imported (a run that takes its table from the code sees nothing), each with `message` and `details[0].reason` `CUSTOMER_WORDS` and a `metadata` that holds them: never `ok: true` (but where `requests.ts` or the key says so already), the code stands in `CODES`, and `JSON.stringify` of the result holds none of these words in any spelling (`customer_words` too) |

Why the first matters: a `TypeError` of `publish` means "nothing was sent" to the caller. A `readPublish` that throws because `searchUrl` is missing would send a post again that already stands there.

If a key legitimately reads one of Google's errors as something else (404 at a create is `refused`, `place_gone`; a 404 at a removal stays `not_found`), that is still an error and fits the case as worded.

**4. Tests by hand.** An empty page may carry a token: that is a page, not an end.

- `test/accounts.test.ts`: `{"nextPageToken":"p2"}` and `{"locations":[],"nextPageToken":"p2"}` with two accounts open: `next` asks the **same** account with `places` `p2`; `{"accounts":[],"nextPageToken":"a2"}`: a step with `accounts` `a2`; a `nextPageToken` that is a number, a list or an object, on both levels: `unclear`; an address without `addressLines`, one that is null, and one whose `addressLines` is a text: read without a throw.
- `test/post.test.ts`: an answer `{"name":…,"state":"LIVE"}` without `searchUrl`, and with one that is no address: published, `url` null, no throw.

**5. Three small faults of TPO12S03**, found by a second reading of it:

- `src/post.ts`: `media: [undefined, picture]`, `[, picture]` and `new Array(1)` go out without a picture. No picture means `media.length === 0`; an entry that is no object is a `TypeError`.
- `src/post.ts`: the day `0000-01-01` is sent as `year: 0`, and a date without a year is another thing. `eventOf` refuses the year 0000.
- `src/accounts.ts`: a `title` of blanks alone makes the page `unclear`, like an empty one.

**6. Mistakes that stayed green** (73 were planted in `src/{accounts,post,account-of}.ts`, 40 were seen by nobody). The code is right; each gets a test, seen red once with its mistake planted:

`test/accounts.test.ts`
- two pages of accounts, each account with **one** page of places: the token of accounts survives the walk (`accounts: step.places === null ? null : step.accounts` loses every account from the 21st on, and the list looks whole);
- exactly 20 accounts with a token on a page: read, all 20 walked, then the next page (`>=` for `>`, in both places; the 20th left out);
- `metadata.canOperateLocalPost` true without `hasVoiceOfMerchant` is `not_verified`; a place without address lines keeps postal code and town in `detail`; `readFacts` with the name in another case is `unclear`.

`test/post.test.ts`
- `readPublish` for `locations/71`: names of `locations/7`, `/711`, `/171` and `Locations/71` are `unclear`;
- the whole body of an offer with a picture, an event with a picture, an event with the button `call`, an event without a button (no `callToAction`);
- with `linkCode` set, `https://Shop.Example.com`, `https://shop.example.com/a/../b` and one without a path stand in the link, in `redeem_at` and in the picture's address sign for sign, and nothing is added;
- the text `Cafe\u0301` (not composed), a text and a `code` with blanks at both ends, `pt-BR`: as handed in; `heading: ' '` and `terms: ' '` are refused;
- the thrown texts are searched for a planted word in the text, `heading`, `code`, `terms`, both days and `alt` too;
- an offer that began last week and ends next week goes out; a 403 with the quota of 0 stays `not_approved`.

`test/account-of.test.ts`, one row each: the host, `Accounts`, `locations` and `localPosts` in other cases; `accounts/-`, `accounts/..`, `accounts/x%2Fy` before a good place; `locations/-`; lower-case hex and `+` in a value of the query. Where the brief of TPO12S03 does not settle a row, the narrower reading counts: null.

## Done when

- `test/request.test.ts`: every method at every path of the map, the 6 allowed pairs written and all others refused; each point of item 2; no thrown text holds a planted word.
- `test/recorded/run.test.ts` plants, each named in square brackets with the case that falls: `[throws at a missing member]`, `[throws at another kind]`, `[reason as code]`, `[gone at any 404]` (a reader that takes Google's 404 for done). Lists of falling cases are written out in full.
- Item 5 has a test for each point. Each test of items 4 and 6 was seen red with its fault planted in `src/accounts.ts` or `src/post.ts` or `src/account-of.ts` (for item 4: token dropped at an empty page; the token read without `pageToken`; `lines.join` without a look; `searchUrl` read without a look), then the file restored: a list in the report.
- `docs/DECISIONS.md` has `- TPO12S03b: …`: the method belongs to the path; the year 0000 is refused.
- The report has `For TPO1:`: `accountOf` answers null alike for the two addresses of `accounts` and for everything it does not know, so the gate sends a request without a place only when it built it with `accounts()` itself; and tokens that go round in a ring (a, b, a) are walked for ever, for only the token just used is refused: the caller of `accounts`, and TPO2 for the look, stop after a fixed number of steps and then say "not read to the end". `For TPO9:`: `checkPost` takes the day `0000-01-01`.
- The gate's commands exit 0; the package's tests stay under 30 s; `Rule 14: nothing generic in this step`.

## Out of scope

`packages/posts`; `src/look.ts`, `src/change.ts` (TPO12S05); `webAddress` (a direction mark beside an unseen sign is taken; `checkPost` refuses it before, so nothing passes the check and fails later).

## Review

As section 5 of the common file. Write three wrong readers of your own for the look, the change and the removal (TPO12S05 comes next) and put them through the run. Compare the old and the new run: is anything asked less than before?
