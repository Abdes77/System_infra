# TPO12S06b: Every builder, foreign ids, broken answers

## Gate

As `TPO12-COMMON.md` section 4, with step `TPO12S06b`; besides `node autobuild/steps/tpo12-checks.mjs kpi` and `… facts`.

## Outcome

Every request names its own place and no other, whatever ids come in (Q58.1207), and every reader survives whatever comes back. The wire is one piece, without seams of the steps that built it.

## Read

- `autobuild/steps/TPO12-COMMON.md`; `packages/posts-wire-google/src/**` and `test/**`; `packages/posts/src/wire.ts`
- `docs/research/posting-google.md`: `## Errors`, `## States`

## Owns

`packages/posts-wire-google/**`; `docs/research/posting-google.md` (corrections with page and day); `docs/DECISIONS.md`. The run over recorded answers may be changed only to make it stricter.

## Do not change

The paths under `protect` of this step.

## What is built

- `test/whole.test.ts`: one list of every builder, made from `Object.keys(google)`, so that a member nobody listed fails. For each request: https, a host of `hosts`, `secrets` exactly `['oauthAccessToken']`, no `account`, the same bytes twice, `accountOf` the place's id (null for `accounts` alone). Then every id argument taken from a foreign place, one at a time (`externalId`, `parentExternalId`, the post): a `TypeError`, or a request that names our own place. Each request changed by hand (another segment, a second place, an encoded slash) never yields our place for a foreign one. `facts` has no account in its address: a foreign parent changes nothing there. The 11 keys cover every builder.
- In the same file, the wire and `checkPost` say the same: every combination of topic (missing and three), button (missing and three), a link or none, `redeem_at` or none, and `terms` on each topic, with days ahead: `prepare` throws exactly where `checkPost` finds an error. The one known difference, an offer or event that is over, is a test of its own on the wire's side.
- **The one thing the interface cannot carry** is the account in the address: a wrong `parentExternalId` beside the right place passes `accountOf`. A test shows it by name; `For TPO1:` says that it is stored with the channel from Google's own answer and never taken from a caller.
- `test/broken.test.ts`: for every reader 2,000 generated answers (fixed seed; good ones cut, bent, nested, retyped, with `__proto__`, null and empty in the place of every member of `needs`): no throw, no hang, a 5xx never but `unclear`, a success only with everything `needs` names; canaries planted in message, details, headers, plan, page and step stand in no error and in no thrown text; every code is in `CODES`. The contract watches codes too (`codes.ts`), but only for its own words and only in the answers it makes.
- Seams, repaired where you find them, each with a test: a member of `google` that is no plain function or object, or uses `this`; two helpers that do the same, a state read differently in `publish` and `look`, an export nobody uses, a comment that no longer holds.

**What a second reading of TPO12S05 found** (no answer that doubles a post; these are for this step):

- `errorOf(r, sent)`: a `sent` that is no object (null) throws today, and it must never throw; a `DELETE` whose address names no post of ours (`postAt` null), or a method that is none of the wire's, counts as done today. Each is `unclear`, `unreadable`.
- `readLook` and `readPublish` with a plan whose `account` is null or missing throw an error of the engine today: `unclear` (the place is read with `at`). A throw after a sending reads as "nothing was sent".
- `linkOf` in `src/look.ts`: of two addresses the one that holds the code as a whole wins, no letter or digit directly before or behind it (`c0de77`, not `c0de777`); without such a one, as today.
- Tests for mistakes that stayed green (24 of 85), each seen red once with its mistake planted; a list in the report:
  - a plan with a `sentAt`: a page wholly older than it still hands on `next`, and its entries are told;
  - an entry with our link that is `PROCESSING`, and one that is `REJECTED`: told, with state and link (the caller rests on exactly this);
  - `google.look`, `google.readLook`, `google.accounts`, `google.readAccounts` called as members with a step or page: the token arrives in the request and in the reading;
  - `edit` sends a text with blanks at both ends and one of 1,501 signs as they are; an answer whose `summary` is only the beginning of what was sent is `unclear`;
  - `offer.redeemOnlineUrl` that is a number, or an address that is not https, gives no link;
  - `at` comes from `createTime`, also beside another `updateTime`; `retryAfterMs` survives in `errorOf(r, sent)` and in `readLook`; a `PATCH` whose address is not ours is `unclear`;
  - the code in the middle of an address; 101 entries on a page; a list answered to a look by id; an event's title is no text of the post; a token on a page of 2 entries goes on.

## Done when

- The gate's commands exit 0; `kpi` prints `11 of 11 (100 %)`; the package's tests stay under 30 s.
- A planted fault in `src` for each of: a post of another place believed; another place believed by `readFacts`; `accountOf` with a pattern open at its end; `accountOf` believing the member `account`; Google's message put into a code; a member of `needs` not asked for: each is found by a test of this step (tried and restored; the report says which case fell).
- The report has a table: Q58.1201 to Q58.1207, the test that proves it, what is left to the live check.
- Lines `For TPO1:`, `For TPO2:`, `For TPO9:`, each at most eight lines, gathered from the reports so far and this one (`grep -h -A 8 '^For TPO' autobuild/reports/TPO12S0*.md`) and from the sections `## For TPO…` of the reviews (`grep -n '^## For' autobuild/reports/*.review.md`; that of TPO12S05 has four points for TPO2 about a removal answered 404, a look answered 404, pictures without words and an `at` that is null). `For TPO2:` says besides: `link` null also means an address that cannot be read (no https, too long), so it is no proof of a post without a link; the list tells posts of every age, so the caller filters by `at`; after a place has moved one post has two names, so posts are compared by place and last id, not by the whole text; `look`, `edit` and `remove` throw for a stored id of another place, and such a removal is done by hand.
- `Plan changes needed:` with the correction for TPO12S07 and TPO12S08, or `none`.

## Out of scope

New abilities; the pretended network and the caller (TPO12S06a, TPO12S06a2); a change of `packages/posts`.

## Review

As section 5 of the common file, with the eyes of an attacker who may choose every id and every answer. Write at least ten requests or answers of your own that the tests do not have.
