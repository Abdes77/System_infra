# TPO1S09 · What an answer turns

## Outcome

A dead sign-in or a lost page turns the right channels at once, whichever signal meets it, and nothing else ever turns a good channel.

## Read

- autobuild/SPEC.md Q58.107; docs/design/part-58.md 7.3 ("Token"), case 16a
- packages/server/src/posts/channels/{answer,store,down,tell}.ts, posts/transport.ts; packages/server/src/connectors/oauth/refresh.ts lines 94 to 102 (`storedAfter`)
- docs/research/posts-sign-in.md: "Dead sign-in, lost page, missing right", "Listing"
- autobuild/reports/TPO1.proven.md, S-P3; the test `token-races.test.ts` in autobuild/reports/TPO1.proven-tests.patch

## Owns

- packages/server/src/posts/channels/check.ts; the call of `channelsDown` in posts/transport.ts; `test` in posts/channels/store.ts, the comparison for a dead token in posts/channels/answer.ts; packages/server/test/posts/health.test.ts

## Do not change

- packages/server/src/connectors/**; the notices of TPO1S08c. The job is TPO1S09d's.

## What to build

- **`checkConnection(db, { actor, connectionId, tell, until, signal })`** in `check.ts` looks at one connection; the job (TPO1S09d) calls it for each that is due. Before **each** of its calls (every page, `granted`, `facts`) it looks whether the call's own time (5 s for a read, the table of TPO1S07) and 2 s are left before `until`; if not, it stops, and that is a miss. A call can take longer
  than its own time (a renewal, a slot, a repeat): one that is still out 2 s before `until`, or at `signal`, is not waited for, and the miss is written then. It asks `accounts` once, merges the pages (TPO1S06) and sets name, facts, **`parent_external_id`** (a place can move to another account, an Instagram account to another Page), `sign_in_ends_at` (the end of the refresh token, else of the access token when there is none to
  renew: LinkedIn without a refresh token ends after 60 days, and the warnings of 30 and 7 days count from that). **Everything it writes from an answer goes through answer.ts** (TPO1S06): another sign-in, a disabled connection or a moved channel since the question: nothing is written. A channel in `sign_in_again` becomes `active` by the function of `test`, **`granted` at Meta included**: what `test` refused for a missing permission the check does not give back. `paused` and `removed` stay. **It alone writes `checked_at` and `check_due_at`, after every outcome, in all channels that still name the connection** (how much later: TPO1S09d); these two columns do not need the comparison of answer.ts. As answered count a written answer, a `sign_in` for the stored token (also when no channel was left to turn), `not_configured`, a switch and a missing feature; everything else is a miss,
  also a `sign_in` that turned nothing because the token is no longer the stored one, an incomplete list, a second `stale`, and a second question (`facts`) not answered. It answers `'answered'` or `'missed'`. One with `comments_wanted` calls the list `onCommentsWanted` (empty until TPO6).
- **An answer of the class `sign_in`, or a `not_sent` whose `error` has it** (the read of a Page's token comes first; TPO1S07) (as `deadSignIn` of TPO1S07d lets it through: never Meta's 190 with 492, never a missing right or throttling) **turns all active channels of that connection at once**, and only when the refused token is **still the stored one**: under the locks of answer.ts neither
  `connected_at` nor `refreshed_at` is later than the `tokenSince` of the refused attempt, compared as there (a refused token says nothing about a renewed one; a missing page does, so there `connected_at` alone counts). **`tokenSince` null says nothing about a stored row** (the request carried no token, or one of no connection): it turns nothing. Nor does `address_gone`, the 401 of an upload without a token. Not the generation read before the call: the sender may renew inside it, and our own
  renewal would look like a new sign-in for ever. Proven (S-P3): a 401 can arrive while a new, good token is already stored; without this comparison a good channel goes down. 403, 426, 429, 5xx, a timeout, `not_configured`, a switch, the ceiling or a missing feature change nothing. The three
  signals (check, refused renewal, a call through the door) all go through `channelsDown` with the connection; whom to tell (tell.ts) is read before the change and handed on as `tell`.
- **A living sign-in that no longer covers a page** turns **only that channel** to `sign_in_again`, reason `account_missing`. Three ways say so:
  - **a call for the channel is answered `account_missing`** (Meta's 190 with 492, or the Page's token left out), also as the `error` of a `not_sent` when the read of the Page's token was refused (TPO1S07): at once. `no_account` without `error` is less clear: it only asks for a check of this connection now (`wantCheck`), at most once an hour;
  - **a complete `accounts` answer lists the account as `blocked`**: at once, except `not_verified`: Google says so during a mere review, so that is a note (`error_code`), the channel stays `active`;
  - **a complete answer does not list it, and the account itself, asked by its id (`facts` of its wire, through the door), is answered `not_found` or `account_missing`**. Both in the same run. **A missing right is no lost page**: only these two count. Meta's 10 and 200 to 299, and LinkedIn's or Google's 403, count as not answered, until the live check says what a lost page answers there. **A list that is short proves nothing**: developers saw Meta leave pages out for hours to
    days, and a list by position can skip a row (DECISIONS line). `facts` answers: not lost, the note goes. `facts` is not answered (5xx, timeout, throttled, a missing right, not sent) or the wire has none: **nothing is turned**, `error_code = 'account_missing'` as a note, and
    where the wire has `facts` a new look in an hour (`wantCheck`).
  - An incomplete list (a page lost, an unreadable answer) counts for nothing. `test` does the same for every `active` channel of its connection, with a new look in an hour when the second question was not answered.
  - **`wantCheck(tx, { connectionId, afterSeconds })`** writes `check_due_at` of the connection's channels; TPO1S09d lets it queue the job too.
  - A test over `wireOf` fails for a network with a connector whose wire has `accounts` and no `facts`: so TPO10 to TPO12 bring it. `For the live check:`: what each network answers for a page the person has lost, asked by its id, and whether 492 comes with 190.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S09.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S09.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S09.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S09: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Let the three signals arrive at once, and kill the process at each await. Is there an error of ours or of the network's servers that turns a good channel?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the three signals at once on a sign-in with Facebook and Instagram: both channels turned in one change, nothing more leaves for either, one notice a person; killed before the commit: nothing, and one after the next look
- a page not listed: `facts` answers: unchanged, however often; `not_found` or `account_missing`: turned, told, in the same run; 500, throttled, a missing right: unchanged and `check_due_at` in an hour, then not found: turned; a wire without `facts`: unchanged; page two of the list lost: unchanged; `role_missing`: turned; `not_verified`: a note; a new sign-in that reaches one of two pages: only the other is turned
- Meta 190/492 on a call of Facebook's channel: only it is turned, Instagram's stays; codes 10, 200 and 4 there, LinkedIn 403 and 426, Google 403: nothing is turned; the read of the Page's token answered 190/463: all channels of the connection are turned, 190/492: only this one, code 200: none
- renewed without `pages_manage_posts`: `test` refuses, and the check leaves it `sign_in_again`
- 401, a renewal that succeeds, 401 again: turned; 401, then a new sign-in lands before the row lock, in both orders (S-P3): the channel stays `active`; the check asked with one person's token and another signs in before it writes, with the page and without it, and the channel moves to another connection: nothing is written
- every outcome writes both columns: `sign_in` with all channels already `sign_in_again`, with a token renewed meanwhile, `not_configured`, a switch, a missing feature, a second `stale`; `until` reached before page two, and a call that is still out then: a miss, written before `until`, no further request
- each other answer, `sign_in` with `tokenSince` null and `address_gone` among them, leaves the status unchanged and sends nothing

## Out of scope

- The job, what is due, unused sign-ins, the look before asking (TPO1S09d); the notices themselves (TPO1S08c); planned posts and their authors (TPO2); the route of comments (TPO6).
