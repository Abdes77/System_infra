# TPO10S08b: review

Two problems found and corrected, both in `packages/posts-wire-meta/src/account-of.ts`, each with tests. Nothing else needed a change.

## Problems found

### 1. A list of the person behind another version or host was null, and null is sent there (medium, security)

The brief: a path that begins with `me` is a `TypeError` unless it is `accounts(page)` or `granted()` as this package writes them, "for null is what the sender lets through there, and the list without our `fields` answers the token of every Page". The guard asked whether the address begins with `https://graph.facebook.com/v27.0/` before it looked for `me`, so these were null (the builder names it under Deviations, "behind another host or version it stays null"):

- `https://graph.facebook.com/me/accounts?appsecret_proof=…` (no version; Meta answers it)
- `https://graph.facebook.com/v26.0/me/accounts?…`, `/V27.0/me/…`, `/v27.0/v27.0/me/…`
- `https://GRAPH.facebook.com/v27.0/me/accounts`, with `:443`, with a dot behind the host, with user info, with a backslash behind the host: all of them the same host to a sender that parses the address
- `/v27.0/m%65/accounts%ff` and `/v27.0/m%65/accounts;%ff`: one broken escape anywhere in the path made the whole path undecodable, and the `me` written as `m%65` beside it was not seen
- `/v27.0/3001/..%2Fme/accounts`, `/v27.0/3001/me/accounts`: `me` not at the start

Changed: `isOfPerson` is asked before the start of the address is compared. It reads the path by the platform's `URL` (the text itself when it is no address), undoes each escape by itself, and looks for a part `me` anywhere in the path (`ME`). All but the two lists as we write them is a `TypeError`. A request with `uploadOf` stays null, as the brief says. Only stricter: null became `TypeError`, nothing became an account. Line in `docs/DECISIONS.md`.

Tests added (`test/account-of.test.ts`, group `a path of the person`): 12 starts of the address times the three lists as we write them and three bare forms; 10 paths with `me` elsewhere or beside a broken escape; an upload there stays null; `/3001_me`, `/3001/mentions`, `/9101/home` are no such path. 21 of them failed on the builder's code.

### 2. The headers were not "exactly" ours for a sender that finds inherited or unlisted names (low, correctness)

`hasOurHeaders` compared `r.headers[name]` and counted `Object.keys`. So an inherited `authorization` beside an own `x-http-method-override: DELETE` gave an account (one name, and the value found through the prototype), as did our own header beside an inherited or a non-enumerable `x-http-method-override`. The brief: "no other name in any spelling".

Changed: every name a sender could find is collected (`Reflect.ownKeys` and `for in`), there must be exactly as many as ours, and each must be an own member of both with the same value. Headers without a prototype still pass.

Tests added (group `headers`): four such header objects, with and without a body, at both wires; headers without a prototype pass; `{ constructor: Object }` and its like are no header of ours (this last one came from my own change of the code that no test noticed, see below). Three failed on the builder's code.

## Checked and left as it is

- `readGranted`, `errorOf`, the line of the research page, the seven lines in `docs/DECISIONS.md`, `test/recorded/granted/error-two-states.json` (page, day, `confirmed: false` with its note, the shape of `answer.json`): as the brief says.
- Old tests that changed: only the ones the brief names; none looser. `reel.test.ts`: only `lookOnce` changed, no least number.
- No `request.json` changed; no path under "Do not change" was changed by the builder or by me. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed.
- A second copy: `isListOfPerson` writes the two lists by `get` again instead of calling `accounts` and `granted` (the import would go in a circle). The test "is null only as this package writes it" holds the two together. Left.
- Body names that pass by the brief's table (`^[a-z_]+$`) and that Meta reads itself: `suppress_http_code`, `callback`, `debug`, `metadata`. None names another account or request, and a reader takes `{"error":…}` in a 200 as `unclear`. Left; not in the brief's list.
- Rule 7: no file was copied; `THIRD_PARTY.md` needs no row.

## What I ran

- `pnpm test packages/posts-wire-meta`: 14 files, 2132 tests passed (2103 before the review).
- `node autobuild/steps/tpo10-checks.mjs step TPO10S08b`: `tpo10 step TPO10S08b: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`; `pnpm typecheck` in the package itself: exit 0. No full `pnpm verify`: only files of `packages/posts-wire-meta` and one line of `docs/DECISIONS.md` changed (`TPO10-COMMON.md` section 5).
- My own requests (a script outside the repository): about 60 by hand, and 320,000 generated ones (8 seeds, both wires each: starts of the address, ids, edges, members of the query, proofs, bodies as text and bytes, header objects with and without a prototype, `account`, `uploadOf`, `bodyOf`), through the guard of `ace1b0c61`, the builder's and the reviewed one side by side. No request that was null or a `TypeError` in an earlier guard gives an account in a later one, no account became another, and each account given was judged ours by a second reading with `URL`. Old, builder, reviewed: account three times 15,127; account, account, null 3,054 (the headers); null, null, `TypeError` 10,924 (`me`); account, null, null 29,753; account, `TypeError`, `TypeError` 2,853.

## Changes to the code to test the tests

25, one after the other, each restored (`git diff` showed only my corrections afterwards). 24 were noticed:

| Place | Test that failed |
| --- | --- |
| `readQuery`: a name twice allowed | `the query > a name twice is null` |
| `readQuery`: `{{` in a value allowed | `the query > a placeholder is null` |
| `namesOfBody`: without `written !== text` | `the names in a body > a member twice is no body of ours` |
| `seen`: `fields` outside a `GET` | `fields > stand in no request but a GET` |
| `hasOurHeaders`: without `Object.hasOwn(r.headers, …)` | `headers > ours, all inherited is null` |
| `hasOurHeaders`: without `for in` | `headers > an inherited method beside ours is null` |
| `hasOurHeaders`: `Object.keys` for `Reflect.ownKeys` | `headers > a method that a list of the names leaves out is null` |
| `hasOurHeaders`: without the count | `headers > no content-type with a body is null` |
| `seen`: without `hasOurHeaders` | `headers > a form with a body is null` (22 tests) |
| `isOfPerson`: without `unescaped` | `a path of the person > "/m%65/accounts" is refused` (20 tests) |
| `ME`: the builder's pattern | `behind the version twice both lists are refused` (8 tests) |
| `isOfPerson`: false for a text that is no address | `behind no scheme both lists are refused` |
| `isListOfPerson`: `bodyOf` allowed | `both lists with the bytes of a file are refused` |
| `isListOfPerson`: without the headers | `both lists with a strange header are refused` |
| `FORBIDDEN` without `asyncbatch` | `the query > asyncbatch is refused` |
| `FORBIDDEN` without `include_headers` | `the query > include_headers is refused` |
| body name `fields` allowed | `the names in a body > "fields" is null` |
| `UNSAFE` without `;` | `the query > a semicolon in a value is null` |
| any `appsecret_proof=` as the last member | `the query > another proof is refused` |
| `accounts.ts`: two states of one permission | `granted > is unclear for one permission that is declined and granted` |
| `errors.ts`: `sign_in` left beside `is_transient` | `is_transient > 102 with is_transient true` |
| `errors.ts`: `later` not left | `is_transient > leaves later, with its wait` |
| `request.ts`: another `content-type` | 116 tests |

Not noticed at first: `Object.hasOwn(ours, name)` taken out of my own `hasOurHeaders`, so that `{ constructor: Object }` passed as a header of ours. Test added (`headers > a member that every object has, with the value it has there, is no header of ours`); the change is noticed now.

## Read

`autobuild/steps/TPO10S08b.md`, `autobuild/steps/TPO10-COMMON.md`, `autobuild/reports/TPO10S08b.md`; the whole diff; `packages/posts-wire-meta/src/{account-of,accounts,errors,request,read}.ts` whole, and `account-of.ts` of `ace1b0c61`; `packages/posts/src/wire.ts`; `test/account-of.test.ts` whole, the changed parts of the other tests, `test/recorded/granted/*`, the head of `test/recorded/requests.ts`; `docs/research/posting-meta.md` (lines on `is_transient` and on `/me/permissions`). No page of Meta was opened: the step adds no fact that says `Confirmed: no` but the invented recorded answer, whose note says so.

## Files changed by the review

- `packages/posts-wire-meta/src/account-of.ts`
- `packages/posts-wire-meta/test/account-of.test.ts`
- `docs/DECISIONS.md` (one line at the end)
