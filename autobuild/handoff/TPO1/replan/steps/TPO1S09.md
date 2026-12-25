# TPO1S09 · Health of a sign-in and its notices

## Outcome

A dead sign-in is seen within a day at the latest, at once when a call or a renewal meets it, and everybody concerned is told once.

## Read

- autobuild/SPEC.md Q58.107; docs/design/part-58.md 7.3 ("Token", "Who is told"), case 16a
- packages/server/src/jobs/connections-oauth-refresh.ts (slices, budget, `again`); docs/HOWTO.md: "Add a job", "Add a schedule", "How to add a notification kind"
- packages/server/src/notifications/{kinds,notify}.ts; packages/server/src/connectors/oauth/store.ts lines 390 to 444; packages/server/src/experiments/staff-read.ts around line 53 (many recipients)
- packages/server/src/posts/channels/{down,store,list}.ts, posts/seams.ts
- docs/research/posts-sign-in.md: "Dead sign-in, lost page, missing right", "Listing"
- autobuild/reports/TPO1.proven.md, H-P1, H-P2, S-P3; their tests `refresh-admins.test.ts` and `token-races.test.ts` in autobuild/reports/TPO1.proven-tests.patch

## Owns

- packages/server/src/posts/jobs.ts, packages/server/src/posts/channels/{check,tell}.ts; one line in jobs/index.ts; packages/server/test/isolation-jobs/posts.ts
- two kinds in notifications/kinds.ts and their texts; the call of `channelsDown` in posts/transport.ts; the notice in posts/channels/down.ts, the note of 5806 in posts/channels/list.ts, `test` in posts/channels/store.ts, two points in posts/seams.ts; the notice in connectors/oauth/store.ts; packages/server/test/posts/health.test.ts

## Do not change

- The jobs of other modules; the kinds that exist.

## What to build

- **Job `posts.channels.check`**, feature `posts.core`. **Its period is 10 hours; design 7.3 and the first spec said daily**: a schedule's next run is its claim plus the period, and a claim whose process
  dies before it sent the jobs is not made again (`claimSchedules`; proven, H-P2), so a daily one would miss 24 hours. With one lost claim 10 hours give the next look after 20 h and leave four for a second question
  that is not answered at once (below); 12 hours would leave none (DECISIONS line: the period, against the "daily" of design 7.3 and Q58.107, and this reason). A channel is due when `checked_at` is older than 9 hours (with a price 19; none can have a channel yet, so whether that
  is often enough is an open point for TPO15), **an hour after a miss whose second question was not answered, or when its connection got a new sign-in since**. Oldest first. A tenant without channels costs one read.
- One run ends within 20 s: a call starts only when its own timeout and 2 s are left; `again` for the rest. No transaction is open during a call.
- It asks `accounts` once per connection, merges the pages (TPO1S06) and sets name, facts, **`parent_external_id`** (a place can move to another account, an Instagram account to another Page), `sign_in_ends_at` (the end of the refresh token, else of the access token when there is none to
  renew: LinkedIn without a refresh token ends after 60 days, and the warnings of 30 and 7 days count from that), `checked_at`. A channel in `sign_in_again` whose account is listed again becomes `active`. One with `comments_wanted` calls the list `onCommentsWanted` (empty until TPO6).
- It notes for each network whether it is configured (`post_network_note`), at most once an hour and process; `list` does the same.
- **An answer of the class `sign_in`, or a `not_sent` whose `error` has it** (the read of a Page's token comes first; TPO1S07) (as `deadSignIn` of TPO1S07d lets it through: never Meta's 190 with 492, never a missing right or throttling) **turns all active channels of that connection at once**, and only when the refused token is **still the stored one**: under the row lock neither
  `connected_at` nor `refreshed_at` is later than the `tokenSince` of the refused attempt (TPO1S01; the rule of `storedAfter` in connectors/oauth/refresh.ts). Not the generation read before the call: the sender may renew inside it, and our own
  renewal would look like a new sign-in for ever. Proven (S-P3): a 401 can arrive while a new, good token is already stored; without this comparison a good channel goes down. 403, 426, 429, 5xx, a timeout, `not_configured`, a switch, the ceiling or a missing feature change nothing. The three
  signals (check, refused renewal, a call through the door) all go through `channelsDown` with the connection.
- **A living sign-in that no longer covers a page** turns **only that channel** to `sign_in_again`, reason `account_missing`. Three ways say so:
  - **a call for the channel is answered `account_missing`** (Meta's 190 with 492, or the Page's token left out), also as the `error` of a `not_sent` when the read of the Page's token was refused (TPO1S07): at once. `no_account` without `error` is less clear: it only queues the check for this connection now, at most once an hour;
  - **a complete `accounts` answer lists the account as `blocked`**: at once, except `not_verified`: Google says so during a mere review, so that is a note (`error_code`), the channel stays `active`;
  - **a complete answer does not list it, and the account itself, asked by its id (`facts` of its wire, through the door), is answered `not_found` or `account_missing`**. Both in the same run. **A missing right is no lost page**: only these two count. Meta's 10 and 200 to 299, and LinkedIn's or Google's 403, count as not answered, until the live check says what a lost page answers there. **A list that is short proves nothing**: developers saw Meta leave pages out for hours to
    days, and a list by position can skip a row (DECISIONS line). `facts` answers: not lost, the note goes. `facts` is not answered (5xx, timeout, throttled, a missing right, not sent) or the wire has none: **nothing is turned**, `error_code = 'account_missing'` as a note, and
    `again` after 3,600 s where the wire has `facts`; no new column.
  - An incomplete list (a page lost, an unreadable answer) counts for nothing. `test` does the same for every channel of its connection, and queues the check an hour later when the second question was not answered.
  - A test over `wireOf` fails for a network with a connector whose wire has `accounts` and no `facts`: so TPO10 to TPO12 bring it. `For the live check:`: what each network answers for a page the person has lost, asked by its id, and whether 492 comes with 190.
- **`posts.channel.lost`** in the change that turned them, to the admins and to who the list `channelAudience` names (TPO2: authors of planned posts): **one a person for each turn of a connection**, naming all
  its channels by id. Key `posts.channel.lost:<first channel turned>:<its version>`: lost twice is told twice. `notify` throws above 200 people, and a throw here would keep a dead channel active: at most 200, admins first. **`markRefreshFailed` hands all admins to `notify` in the same change**: proven (H-P1): with 201 of them it
  throws, nothing is marked, nobody is told, and every run asks the vendor again. **That notice gets the same cap of 200**, for every connector (TPO1-F3); the other callers named there stay as they are.
- **`posts.channel.ends_soon`** 30 and 7 days before: key `posts.channel.ends_soon:<id>:<end date>:<30|7>`; first seen with 5 days left: only the 7.
- A refused renewal sends `connections.oauth.failed` already. For a connection of a **posting** connector with a channel only `posts.channel.lost` goes out; a reused advertising
  connection sends both, since both stop (DECISIONS line). The hook of TPO1S08 may answer that it has told them.
- Seams for TPO1S09c in `postSeams`: `tellLost`, `checkPeriod`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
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
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S09.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- a sign-in dies one minute after a check and the next claim is lost: told within 24 hours of a moved clock
- 10 channels that answer after 6 s each: no run is cut off, all are checked, none twice
- the three signals at once on a sign-in with Facebook and Instagram: both channels turned in one change, nothing more leaves for either, one notice a person; killed before the commit: nothing, and one after the next run
- a page not listed: `facts` answers: unchanged, however often; `not_found` or `account_missing`: turned, told, in the same run; 500, throttled, a missing right: unchanged, asked again after an hour, then not found: turned; a wire without `facts`: unchanged; page two of the list lost: unchanged; `role_missing`: turned; `not_verified`: a note; a new sign-in that reaches one of two pages: only the other is turned
- Meta 190/492 on a call of Facebook's channel: only it is turned, Instagram's stays; codes 10, 200 and 4 there, LinkedIn 403 and 426, Google 403: nothing is turned; the read of the Page's token answered 190/463: all channels of the connection are turned, 190/492: only this one, code 200: none
- lost, signed in, lost again: two notices; at 31, 30, 29, 7 and 6 days: two, also for LinkedIn without a refresh token (60 days)
- 201 admins (H-P1): a refused renewal without any channel is marked, 200 are told, and three runs ask the vendor once; on a reused `meta_ads` with a channel, and on a channel lost by the check, the channel is down too and 200 are told
- 401, a renewal that succeeds, 401 again: turned; 401, then a new sign-in lands before the row lock, in both orders (S-P3): the channel stays `active`
- each other answer leaves the status unchanged and sends nothing; opening the list writes the row of 5806, once an hour at most

## Out of scope

- Planned posts and their authors (TPO2); the route of comments (TPO6); KPO11 (TPO1S09c).
