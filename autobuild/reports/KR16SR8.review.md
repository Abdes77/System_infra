# Keeper repairs 16, SR-8 (cookie names): the independent review

Reviewed by an agent that did not see the work, in three looks. First look: `git diff 2f9a8e85bc sr8-local` at
`2b515dd786` (the two test files of an earlier piece, `packages/server/test/portal/link-attacks.test.ts` and
`packages/server/test/request-path/service-unavailable-signin.test.ts`, were left out). Second look: the
repairs up to `58d11716ee` (no changeover any more; `cookieNamesStage` and `soundCookies`; a session cookie
of a name of before is cleared when seen and never read). Third look: `git diff 58d11716ee 72d37a5ab4` (the
trimming walks once from each end; the names of before are taken out of the request; `no-store` beside the
clear; tests for the sign-in routes, the staff app's clear and a very long header; one clause of the threat
model).

This file names areas, severities and verdicts only. The steps, the evidence and the suggested repairs went
to the chain session and are not written here, because the repository is public and findings are open.

## Verdict after the third look

**Yes, it may land.** Finding 14 is repaired: every part of `soundCookies` and `cookieValues` looks at each
character a fixed number of times, and the time measured grows with the length for every shape tried (long
runs of blanks in names and values, many pairs, many different names, many of one name, many names of
before, names that are no token, the count and the joining). Findings 15, 16 and 17 are repaired. Nothing
else moved: the one source file changed is `packages/server/src/middleware/host-cookie.ts`, the comparison of
the four readers was run again over some millions of made-up headers with the names of before among them,
and the frozen clause is untouched. Two notes are left (19 and 20); neither stands in the way.

### Verdict after the second look (for the record)

No, not yet: finding 14 (medium) stood in the way. The high finding of the first look was repaired, the
changeover was gone and with it findings 2, 3, 5, 6, 7 and 8, and nothing of a device is wiped because the
names of before no longer count.

## Findings of the first look

| # | Area | Severity then | State now |
| --- | --- | --- | --- |
| 1 | How the server tells a cookie of ours from one that is not (client, workspace and staff app; the session and every other cookie of the sign-in) | high | repaired; tests fail when the stage is taken out of any of the three apps, and when any of its three rules is |
| 2 | What the time of the changeover leaves open, for whom and for how long | medium | gone: there is no changeover |
| 3 | What an answer does with cookies of the name of before that did not count | medium | gone with it; the clear that is left cannot be turned against anybody |
| 4 | What the tests hold | medium | repaired |
| 5 | How long the changeover lasts for the staff app | low | gone |
| 6 | On which answers the exchange is made, and for which values | low | gone |
| 7 | Two tabs at the moment of the exchange | low | gone |
| 8 | The portal's sign-in and sign-out routes and the exchange | low | gone; the clear reaches those routes |
| 9 | Documents | low | repaired |
| 10 | The browser's name of SR-6 under its name of before | note | unchanged; matters only if SR-6 was live before SR-8 |
| 11 | No browser suite runs with the prefixed names (the local stack keeps the bare ones) | note | unchanged |
| 12 | The wider path of the step, state and browser cookies (`/`), two of them sent across sites | note | unchanged; opens nothing |
| 13 | A rollback, or two builds serving at once | note | as `docs/RUNBOOK.md` says now |

## Findings of the second look

| # | Area | Severity | State |
| --- | --- | --- | --- |
| 14 | What the new stage costs for a header made for it; the stage stands in front of every limit, so this is a way to keep everybody out, not to get in | medium | repaired; measured again |
| 15 | What the tests hold: of fourteen planted faults eleven were noticed; three were not (where the stage stands in the client and in the staff app, and the clear in the staff app) | low | repaired: all three are noticed now |
| 16 | The clear on answers of the sign-in routes that name no rule for caches | note | repaired: such an answer now says that no cache may keep it |
| 17 | The residual in `docs/THREAT_MODEL.md` names one way another name of the domain can sign a person out; a second, of the same kind, keeps the person out until the browser's cookies are removed | note | written down |
| 18 | Other cookies of before (second factor, trusted device) lie unread in browsers until they end | note | unchanged |
| 19 | The test of the very long header: with the fault it guards against put back, it does not fail but runs for a very long time | note | open; a shorter header would fail within seconds |
| 20 | The line that tells caches to keep nothing beside the clear can be taken out without a test failing (the answers tried carry that rule already) | note | open; no harm |

## The frozen contract

`docs/contracts/tenancy.md` (§6.1 and §6.7, sha256 `9d43ea26…dc329`): the record line in `docs/DECISIONS.md`
and `tools/contract-frozen.json` are in order (`node tools/checks/frozen.mjs`: ok). Judgement: **the clause
is exact and the code holds it.** The prefix, its attributes and the purpose ("so that no other name of the
domain can set it") are met in all three apps; the new sentence on which cookies are not read says what the
stage does (one phrase, "such a name", reads best as "a name with the prefix", which is what is built). The
names of before are no part of the clause any more, rightly. The third look changed nothing of it.

## Documents

`docs/THREAT_MODEL.md`, `docs/DECISIONS.md`, `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`,
`docs/design/part-05.md` and the comments of `packages/server/src/middleware/host-cookie.ts` say what is
built.

## What was tried and held (second look)

- Around `soundCookies`: look-alike names before and after the name, first and last; the prefix in another
  case; percent-encoded and quoted names; values with quotes, commas, equals signs and bytes above ASCII;
  parts without a name or without a value; separators with and without spaces; two and more `Cookie` header
  lines through a real Node server; a folded header line; a header near the size limit. What the library's
  two readers, the framework's reader and ours each make of a header after the stage was compared over
  some millions of made-up headers: none read a cookie of our name that the host had not set, and none
  lost the host's own.
- No request reads a cookie without passing the stage: the three apps are the only servers, the stage is
  the first thing registered in each, the hosted entries wrap the same apps, and every server call of the
  library is given the request the stage made.
- Nobody is locked out by other software's cookies: names that are no token (with a colon, brackets or a
  space) are left out of what our code reads and the request goes on as the person's own.
- The clear: its name is the current name on no deployment (a plain-http local stack included), it removes
  only a cookie the host itself set, it is put on no answer a cache is told to keep, and the answer to a
  request with a name of before is word for word that of an ended session and of no cookie at all, on a
  procedure and on `get-session`.
- The device: an ended session empties the copy and keeps unsent changes sealed for the same person; only a
  sign-out the person asked for empties everything. The release is the first case, for everybody, once.
