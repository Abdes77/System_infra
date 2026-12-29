VERDICT: pass

Independent review before the merge into main of TADL2, part 1 (tenant isolation and code that limits
money; docs/REQUIREMENTS.md section 12). Reviewed: `git diff origin/main HEAD` at 3c37a324b (merge
e60405ddd and the archive commit after it), without `autobuild/archive`. The reviewer saw none of the
work, changed no file but this one, committed nothing and ran no full verify.

Nothing has to be repaired before the merge. Two conditions go to the second half (N1, N3), because
they bind code that does not exist yet.

## 1. The merge

Sound. For each of the six conflicted files the merge was compared with both parents and with the merge
base 60cd040ec:

| File | Lines this branch added since the base | Lines main added | Lost in the merge |
| --- | --- | --- | --- |
| `.dependency-cruiser.cjs` | 1 | 13 | 0 |
| `packages/server/package.json` | 1 | 2 | 0 |
| `pnpm-lock.yaml` | 3 | 103 | 0 |
| `docs/DECISIONS.md` | 63 | 920 | 0 |
| `docs/HUMAN_TODO.md` | 3 | 20, and 1 line reworded (41-2) | 0 |
| `autobuild/FINDINGS.md` | 1 | 56 | 0 |

The one deletion `git` shows against this branch is main's own rewording of 41-2, which this branch
never touched. No conflict marker is left; the dependency rule file loads. Seven spec files changed on
both sides with the same text. The archive commit only renames into `autobuild/archive`.

Main's newer code meets nothing of this change badly:
- Since the base main changed neither `packages/server/src/advertising` nor `packages/ads-wire-linkedin`,
  so the door and the wire that this change edits are the ones it was written against.
- `@erp/money` (main): `currencyDigits` now also takes a code in lower case. The wire's table takes
  upper case only and refuses the rest with a `TypeError`: the stricter side is the wire, and
  `platforms/linkedin/currencies.test.ts` still finds the two tables equal, code by code.
- `ads-text` and this change each add one line to the server's dependencies and to the allowed imports;
  both are there.
- TADK (`packages/ads`) and the pure LinkedIn rules do not import each other yet.
- Keeper's repairs 5 (`no-eval` and others): the added files hold no `import()` with a computed
  argument, no `eval`, no `new Function`.

## 2. Isolation: the door at HEAD against main's

Method: both versions of `accounts.ts` and `reach.ts` were loaded side by side and asked the same
6,362,278 questions: every sample and every swapped form of `test/advertising/transport/requests.ts` at
all five platforms, each with other methods, queries, bodies, headers, hosts and foreign ids, and some
9,000 LinkedIn requests of my own (ties, drafts, uploads, pictures, lookups); each for a connected and a
managed row, with six sets of vouched ids and three answers of `accountOf`, and at the doors of
discovery and of the manager. `checkRequest` is the same file on both sides.

**What leaves now that main refused: one request.** `PUT
/rest/campaignConversions/(campaign:<urn>,conversion:<urn>)` for a managed row, in the one form of the
wire: host `api.linkedin.com`, no query, the two members in this order, a body whose text is exactly
what the path says, and both ids among the ids the caller vouched for with `owned` true. (A connected
row could already send it on main.) Nothing else opened, at any platform, at any door. Tried against it
and refused: a LinkedIn campaign or a rule of tenant B (`other_object`); ids in the body other than in
the path, in either direction, also with all four vouched (`not_listed`); a third member, a list,
another order, another kind of URN, another case, a second encoding, a query, a trailing slash,
`GET`, `DELETE`, `POST`, `PATCH`; no ids given (`no_account`); `owned` false; discovery and the
manager's door (`not_listed`).

It cannot reach another tenant's object, picture, Page or account, nor the manager's own, nor a
connected row from a managed one, as long as `owned` answers truthfully by kind. See N1.

**What is refused now that main let out** (1,542 kinds of request, all LinkedIn; 0 at Google, Meta,
Microsoft and TikTok, whose code paths are untouched):
- `DELETE` for a connected row with a query, with a body or at another host than the API's.
- `PUT` at LinkedIn's API that is not the tie, for connected and managed rows.
- An upload whose picture is not among the vouched ids, or whose address is in none of the five
  forms; for a managed row also an upload with a header no wire has.

Legitimate among it: nothing the wires send. The wire's only `PUT`s are the tie, the upload and the
manager's `requestIdentity` (manager's door, unchanged); `deleteDraft` has neither query nor body; the
upload sends `Authorization` and `Content-Type` only. All 76 build fixtures of the 28 operations and
the seven extras get the answers of the table in `platforms/linkedin/door.test.ts`. One thing can be
legitimate one day: an upload address in a sixth form (N2).

## 3. The edits to the existing transport tests

None weakens a check. Line by line (`git diff origin/main HEAD -- packages/server/test/advertising/transport`):

| File | Edit | Judgement |
| --- | --- | --- |
| `accounts.test.ts` 223-229 | The exception "an upload names no id, skip" is removed | Stricter: uploads now pass the general rule, named ids equal the sample's ids |
| `accounts.test.ts` 262-265 | One case `objects: []` gives `no_account` becomes three cases (`[]`, a foreign number, a foreign picture) that give `other_object` | Still a refusal, two cases more; the reason follows the rule. An upload without `objects` is still held to `no_account` four lines above |
| `accounts.test.ts` 628, 634-643 | Discovery is asked for an upload address of the right form (`not_listed`); a new test holds the old address `dms-uploads/x` to `unreadable` at all three doors | The old address is still refused and still tested |
| `door.test.ts` 248 | One line for `tieConversion`: `ok ok no_account no_account` | Addition |
| `reach.test.ts` 39-50 | `linkedin pageNames/build.json` joins `REFUSED` | Not an exclusion: line 107 asserts that every entry of `REFUSED` is refused for a managed row |
| `reach.test.ts` 850-869 | New test: an upload with our credential, four unknown headers refused | Addition; it first proves that the two earlier looks pass |
| `reach.test.ts` 940-947 | A `DELETE` with a body is refused by `account`, where it said `reach` | One look earlier; the new line still asserts that `staysInAccount` refuses it too |
| `reduces.test.ts` 32-38, 62-65 | The three `deleteDraft` fixtures count as removals; their number is asserted (3) | `reduces.ts` is unchanged and already said so; the fixtures are new. Every other built request must still be "not reducing" |
| `requests.test.ts` 60, 300 | `tieConversion` joins the operations; the skip for upload addresses is removed | Stricter |
| `requests.ts` 71, 498, 2918-2932 | The picture of an upload address is now swapped like any object; the tie sample is added | More attack forms |

The wire's own test edits were read too: they follow the new rules (real pairs of currency and digits
in place of bare digits, picture ids of the new form, the extras counted in) and drop no assertion.

## 4. Money

Sound. `ctx.currencyDigits` is read at one place only, `digitsOf` (`packages/ads-wire-linkedin/src/currencies.ts:33`).
Every amount written goes through `money` (`amounts.ts:24`): daily budget (`create.ts:104`,
`changes.ts:64`), bids (`bids.ts:37-48`), the group's total (`group-budget.ts:18`); the value of a
result through `results.ts:109`. Every amount read: budgets through `objects.ts:63` and `:144`,
figures through `figures.ts:123` and `:158` (before any row, so an empty answer with a wrong pair is
`unreadable`, not "nothing spent"). No other file touches an amount; `getAccount` gives no amount
(`cap` null, a test holds it). Probed with eight wrong pairs (wrong digits, unknown code, lower case,
`undefined`, text, a fraction, `NaN`): `setBudget`, `setBid`, `setGroupTotal`, `readFigures`,
`getObject` and `listObjects` of a campaign or an ad group throw `TypeError`.

The check cannot stop a pause: `setStatus` (paused and removed, all three kinds), `deleteDraft`,
`setEndDay`, `readState` and the read of an ad build and parse with every wrong pair. What it does stop
is the default read-back of a pause with `getObject`: see N3.

## 5. Production

Nothing of this is reached by a request in production.
- No binding is registered: `platforms/linkedin/` holds five files of pure rules and `live.json`, no
  `index.ts`, and nothing outside tests imports them.
- `sendWire` and `sendDiscovery` have no caller outside the transport's own files and tests.
- The only path from running code to the changed files is `cron.ts` -> `managers-job.ts` ->
  `managed.ts` -> `accounts.ts`, the manager's door. There the one changed line that runs is the read
  of an address below `www.linkedin.com/dms-uploads/`, which no manager call has.
- No flag is switched on (`advertising.linkedin` stays "off unless granted"), no migration, no new
  variable (`.env.example` and `ADS_PLATFORMS` unchanged), no new start-up need.

A deploy does nothing beyond the usual install: the lock file gains one workspace link and no outside
package.

## 6. The dependency `@erp/ads-wire-linkedin` of `packages/server`

Outside tests it is imported three times, each `import type` (`platforms/linkedin/bids.ts:3`,
`errors.ts:3`, `start.ts:4`), in files nothing imports; `transport/accounts.ts:399` names it in a
comment only. So no code of it runs in the server today. No app lists it; `apps/client` and
`apps/portal` take `@erp/server` as types only. No client bundle can hold it.

## Findings

Faults that are in main today and are repaired here (the repository is public: number, area and
severity only):

| No. | Area | Severity |
| --- | --- | --- |
| R1 | Door, LinkedIn upload address (isolation) | medium |
| R2 | Door, LinkedIn `DELETE` for a connected row (isolation) | low |
| R3 | Door, LinkedIn `PUT` outside the listed call (isolation) | low |
| R4 | Door, headers of an upload with our credential (isolation) | low |
| R5 | Wire, whose right `manager.identityState` reports (isolation) | medium |
| R6 | Wire, currency and its digits (money) | medium |
| R7 | Wire, the picture named by an upload's answer (function) | low |

Open, none of them a repair before this merge:

- **N1, condition for part 2, MUST before a binding is registered** (isolation).
  `transport/accounts.ts:718-733`, `transport/reach.ts:311`. The door compares ids without their
  kind, as at every platform, and the tie names no account. With our manager's credential this is the
  first LinkedIn request where that matters: the tie passes when both numbers are the row's, whatever
  kind each is (`platforms/linkedin/door.test.ts:487-497` holds exactly this, and `docs/DECISIONS.md`,
  "TADL2S09 (review), for TADL2S05", says it). Smallest repair, in the step that writes `owned`: for
  `tieConversion` it answers true only when the first id is an ad group of the row and the second one
  of its conversion rules, each looked up by its kind; one test that a swapped pair and a number of
  another kind are refused. Not exploitable today: no caller, the feature off, and a tenant cannot
  choose a platform id.
- **N2, note** (function, fails closed). `transport/accounts.ts:401-409` and
  `packages/ads-wire-linkedin/src/images.ts` (`PICTURE`). The five forms of an upload address are
  `confirmed: false`, and only the first id of the path is compared; the file name and the query are
  LinkedIn's own and are not read. If LinkedIn hands out a sixth form, every upload ends in
  `wrong_account` at the door and `unreadable` in the wire: no picture goes up, nothing leaks. Smallest
  repair: none now; the live points `wire_uploadImage` and `image_state` of `live.json` settle it.
- **N3, condition for part 2, SHOULD** (money). `packages/ads-wire-linkedin/src/objects.ts:61-65`.
  The pause itself always leaves, but `getObject` of a group or a LinkedIn campaign throws under a
  wrong pair, so a pause read back with it stays unread. Smallest repair, as `docs/DECISIONS.md`
  ("TADL2S09a, for TADL2S11 and TADL2S13") already asks: `set_status` to `paused` and `removed`, and
  `pause-job.ts`, read back with `readState`; one test with a wrong pair.
- **N4, note** (function, fails closed; in main, not repaired here). Wire, the check of an upload
  address in a long-running process; low. It is board order 679, left to chain F as the last TADL2
  line of `docs/DECISIONS.md` says.
- **N5, note.** `pageNames` is refused for a managed row by design (`reach.ts:305-308`). The binding
  must not need it there; discovery sends it with the tenant's own sign-in.

## What was run

- The comparison of section 2 (scratch files outside the repository; main's two files taken with
  `git show`).
- `vitest run` of `transport/{accounts,reach,door,requests,reduces}.test.ts`,
  `platforms/linkedin/{door,currencies}.test.ts`: 7 files, 1,013 tests, all pass.
- `vitest run` of `packages/ads-wire-linkedin`, `packages/server/test/advertising/platforms/linkedin`,
  `packages/ads/test/plan-rules.test.ts`, `packages/money/test/currencies.test.ts`: 42 files, 4,375
  tests, all pass.
- Probes of the wire with wrong pairs of currency and digits (section 4), and of the tie and the upload
  with another tenant's ids (section 2).

Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) changed: none. Copied files:
none; `THIRD_PARTY.md` is unchanged.
