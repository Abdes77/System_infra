# TPO12S02c: Hardening of requests, reading and the recorded run

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S02c`; besides `node autobuild/steps/tpo12-checks.mjs contract TPO12S02c` and `pnpm test packages/posts`.

## Outcome

A second, independent reading of TPO12S01b and TPO12S02 wrote wrong wires and odd inputs, and too many of them passed. After this step the recorded run and the contract's cases catch them, and the package refuses the inputs. From TPO12S03 on every reader is judged by this run: what it lets pass now nobody finds later.

## Read

- `autobuild/steps/TPO12-COMMON.md`; `packages/posts/src/wire.ts` lines 1 to 65 (`WireErrorClass`: "an unexpected 1xx, 2xx or 3xx")
- `packages/posts-wire-google/src/**`, `test/{errors,request,read}.test.ts`, `test/recorded/{run,run.test,requests}.ts`
- `packages/posts/src/stand-in/sending.ts` from `const HTML` on; `sayNothing` and `besideCases` in `contract-beside.ts` beside it; `packages/posts/test/stand-in/removed.test.ts`

## Owns

`packages/posts-wire-google/src/{errors,request,read,time}.ts`, `test/{errors,request,read}.test.ts`, `test/recorded/{run,run.test}.ts`; of `packages/posts` only `src/stand-in/{sending,contract-beside}.ts` and `test/stand-in/removed.test.ts`; `docs/DECISIONS.md`.

## Do not change

The paths under `protect` of this step. Nothing gets looser: a test that expected the old behaviour is turned to the new one only where this brief names it.

## What is built

**1. `errorOf`: only the status 200 is a success.** Today 201, 202, 204, 206 and 299 with an object give null. Each other 2xx is `unclear`, `unknown`, before its body is looked at, like a 3xx. This replaces rule 2 of TPO12S02b. No page of Google names the status of a good answer; should it be another one, every answer ends `unclear`, a person decides, and the live check shows it at once: the safe side. A comment says so. The test `%i without a member error is a success` keeps 200 alone.

**2. `src/request.ts`.** Every refusal is a `TypeError` with fixed words and without `cause`; the sentences of today stay as they are.

- **The path** must be a text (`typeof`), checked and written as that one text. Today an object with a `split` of its own passes the check and writes `@evil.example/…{{secret:oauthAccessToken}}` behind the host.
- **One map from the host to the paths it is asked with**, in the place of the sets of hosts, versions and words. It ties host, version and order of the words, and is shorter: `POSTS_HOST` `/v4/accounts/<Id>/locations/<Id>/localPosts`, also with `/<Id>`; `ACCOUNTS_HOST` `/v1/accounts`; `PLACES_HOST` `/v1/accounts/<Id>/locations` and `/v1/locations/<Id>`. Anchored at both ends; the form of an id comes from `src/read.ts`, where it stands once. `the paths of the research page` in `request.test.ts` then gives each path to its own host and refuses it at the two others; `/v1/accounts/1001` is asked by nobody and is refused.
- **A query value** is a text or a whole number. An object, a list, a function, `true` or a bigint is refused, not turned into text.
- **Limits:** the query at most 4,000 characters as written, the address 8,000 (`packages/ads-wire-linkedin/src/request.ts` has the same).
- **The body.** One sentence, `a body must be plain JSON of finite numbers, at most 20 deep`, for a loop, a `toJSON` that throws (its words may be a customer's), a bigint, `NaN` and the infinities (they would go out as null), and a nesting deeper than 20: ours have 5, and a fixed number does not hang on the engine's stack. An object of 50,000 levels gives the same sentence, never a `RangeError`.
- **The comment at the head** speaks of the server's gate as if it were there. For posts it is not: TPO1 builds it. Say what it must do (item 6).

**3. `src/read.ts`.**

- `pageToken` refuses what the builder would refuse: besides 2,048 units, more than 3,000 characters once encoded is `undefined`, thus `unclear`. A token of 2,048 letters fits; one of 1,024 emoji (12,288 characters) does not. The 1,000 left over hold the other members (under 100 today). It is refused at reading, not cut and not left to the builder: a list that ends early looks whole, and a throw at the next page comes too late.
- `webAddress(x, max = 2_048)`: null also for more than `max` characters, for `{{`, and for what nobody sees or what turns the direction: U+00AD, U+200B, U+202A to U+202E, U+2060, U+2066 to U+2069, U+FEFF, U+E0000 to U+E007F. The joiners and marks U+061C and U+200C to U+200F are refused unless a sign that is no ASCII stands beside them (not one of themselves): Persian words and joined emoji need them, `checkPost` lets such a link pass, and a post must not pass the check and fail at sending.
- `max` is there for the picture: its signed address carries the file's name, encoded twice, and 200 Chinese characters alone make over 3,200. TPO12S03 asks with 8,000.
- **IP addresses and ports stay allowed**; a comment says why: the package opens no address. Google fetches the picture, a reader's browser opens the link, a shop may run on port 8443, and `checkPost` takes both. Whoever opens such an address on our server does it through `packages/egress`, which judges the host it really reaches.

**4. `src/time.ts`:** `instantOf` throws `not an instant in the years 0000 to 9999`, never its input, and refuses what is no number (`null` is 1970 today).

**5. The recorded run** (`test/recorded/run.ts`). New cases for **every** key, whatever `emptyIs` and `emptyOnly` say; `unclear` always means without a throw:

| Case (its name behind the key) | What is asked |
| --- | --- |
| `a good body with status <n> is unclear` | now also 201, 202, 204, 206; for each status every good answer and `{}` |
| `a 4xx without Google's error is unclear` | 400, 401, 403, 404, 409, 410, 429, each with `''`, HTML, `null`, `[]`, `{}`, `{"error":null}`, `{"error":"gone"}` |
| `Google's error under another status is unclear` | 200, 500, 502, each with 404 `NOT_FOUND`, 401 `UNAUTHENTICATED`, 429 `RESOURCE_EXHAUSTED`, once with its own `code` and once with the status sent |
| `a 200 that is no object is unclear` | `""`, `0`, `false`, `[]`, `null`, `{}` with HTML behind it |
| `a word nobody named is unclear` | 400, 401, 403, 404, 409, 429 with `error.status` `CUSTOMER_WORDS` and the right `code` |

- **Every code**, read or recorded, stands in `CODES` of `src/errors.ts`; the form alone lets Google's word in small letters pass. The made-up codes `lost` and `other` of `run.test.ts` become `unknown` and `gone`.
- **A good answer has the status 200**, the variants too; a recorded error with any status but a 4xx (408 excepted) is `unclear`. So `a good answer of status 400 passes` turns round, and its helper `lost` believes 200 alone.
- **The request:** a text body equals `JSON.stringify` of what was read from it, with every digit kept (this finds a member given twice, blanks, another spelling), and bytes are read strictly, a BOM kept; each name and value of the query equals its own `encodeURIComponent`; the request and its headers are plain objects (`Object.prototype`) whose own members can all be listed, so that no inherited or hidden header passes.
- **What the run cannot see:** a builder that ignores its arguments and writes the recorded address as a fixed text. The comment at the head says so, and who sees it: the test of each building step with an account, a place and a post that are not the recorded ones (TPO12S03, TPO12S05), and `test/whole.test.ts` (TPO12S06b) for every builder at once.

**6. A body may hold `{{secret:…}}`** (decision of TPO12S02): the words of a customer are neither refused nor changed. A test holds it for a text and for a name. The report has, for the gate that does not exist yet:

`For TPO1:` the gate for posts fills placeholders **for Google in headers only, and for no network in a body**. A customer can write `{{secret:oauthAccessToken}}` into a post; a gate that filled bodies would print the company's access token on its public profile. `packages/egress/src/request.ts` fills address and headers and leaves bodies alone: use it, and test it with exactly this text in a body.

**7. The contract's cases** (`packages/posts`, our own addition of TPO12S01b). `NEARLY_EMPTY` gets `{}` with 202, 206, 302, 403, 404, 408, 500, and 200 with `""`, `0`, `false`, `{"error":{"code":500}}`, `{"name":"x"}`, and `{}` with HTML behind it. It is added in the first case alone, `answers beside the sending that say nothing`; today both cases ask it, and a failure has the wrong name. Off by default: without `removedIsEmpty` every wire meets exactly the answers it met before, under the same names.

**8. What a second reading of TPO12S02b proved** (it planted 71 mistakes in `src/errors.ts`; these stayed green). The classes stay as they are; the tests of `test/errors.test.ts` close:

- **The table is closed.** One test (a loop inside it, not a test for each pair) goes over every status 400 to 499 with every word of google.rpc.Code and with `DELETED`, `UNAUTHORIZED`, `CUSTOMER_WORDS`, in a body that repeats the status: only the pairs of the table are anything but `unclear`. Today a row `429 UNAVAILABLE` as `later` (a post sent twice) or `410 NOT_FOUND` as `not_found` could be added and nothing would be red.
- **`readAnswer` never asks the reader when there is an error.** With a reader that would take the body: 400, 404, 409, 429 with a good body, 404 `NOT_FOUND`, and 200 with a good body that also has a member `error`; the result is exactly the error of `errorOf`, and the reader was not called. The recorded run's case `a good body with status <n> is unclear` asks 400, 401, 403, 404, 409, 410 and 429 too.
- A wait stands on no row but `later`: 400 and 401 with `retry-after` too. The word is compared as it stands (`"NOT_FOUND "` is `unclear`). `details` that is one object, and a `quota_limit_value` directly on the detail, are no quota of 0.
- **One change in `src/errors.ts`:** `retry-after: 0` (also `00`) gives `retryAfterMs: null`, not 0: a sender that takes 0 at its word asks again at once, for as long as the network says so; null leaves it to its own growing pause.

## Done when

- `test/recorded/run.test.ts` plants one mistake after the other in a right reader or builder; the names of the tests hold these words in square brackets (the gate looks for them), and each names the case that falls: `[status alone]`, `[other 2xx]`, `[4xx with an empty object]`, `[scalar as empty]`, `[throws at null]`, `[gone under 200]`, `[gone under 500]`, `[foreign word as refusal]`, `[foreign word as code]`; `[member twice]`, `[BOM]`, `[blanks]`, `[raw query]`, `[inherited header]`, `[hidden member]`. The nine readers are planted in the made-up removal, where `{}` is good. Lists of falling cases are written out in full; no `toEqual` becomes a `toContain`.
- `test/errors.test.ts`: 201, 202, 204, 206 and 299 with `{}`, with `{"name":"x"}` and with a member `error` are `unclear`, `unknown`.
- `test/errors.test.ts` holds item 8; each of its mistakes was planted once and seen red (a list in the report).
- `test/request.test.ts`: each point of item 2, none of whose thrown texts holds a planted customer's word, a property name or an address; 20 levels pass, 21 do not; the longest query passes, one character more does not.
- `test/read.test.ts`: item 3 (each sign alone in the host and in the path, the Persian word and the joined emoji taken, 2,048 and 2,049 characters, `max`, a port and an IP address taken); 2,000 generated tokens (fixed seed; letters, `=`, `é`, emoji, up to 2,100 units): every one that `pageToken` takes is written by `get` beside `readMask` and `pageSize` with ids of 128 signs; `instantOf` with a text, null, `NaN` gives the fixed words.
- `test/stand-in/removed.test.ts`: a loose wire for each of the 13 new answers falls, and in that one case only (the names of the failing cases, written out); a wire that believes a bare 404 after a removal falls in the other case; every pretended wire without the member passes as before.
- `docs/DECISIONS.md` has `- TPO12S02c: …`: only 200 is a success (over TPO12S02b), the page token at its limit, IP addresses and ports, the two lengths of an address, `retry-after: 0` as no wait, and that chain E (TPO9) and the other tracks need do nothing.
- The report has the line `For TPO1:` of item 6, and `For TPO9:`: `checkPost` has no limit for the length of an address, Google's wire refuses a link or `redeem_at` over 2,048 characters, so an issue for it would tell the author earlier.
- The report has `For TPO2:`: a 401 also comes when an access token has merely run out (about every hour), and the wire cannot tell that from a sign-in that was withdrawn. The sender renews the token once and asks again before it treats `sign_in` as a lost sign-in; a retry after `later` without a wait uses its own growing pause.
- The gate's commands exit 0; the package's tests stay under 30 s; `Rule 14: nothing generic in this step`.

## Out of scope

`src/json.ts`; the builders and readers of the steps to come; the member `sent` of `errorOf` (TPO12S05); any other file of `packages/posts`; the gate itself (TPO1).

## Review

As section 5 of the common file. Write three wrong readers and three wrong requests of your own that the brief does not name, and put them through the run. Plant in `src`: 206 as a success, the path written by `${path}` without `typeof`, the token limit counted before encoding, `NEARLY_EMPTY` in both cases again. Then compare the old and the new run case by case: is anything asked less than before?
