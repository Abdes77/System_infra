# TPO1S06 · Channel store: what the network answers: found, add, test, limits

## Outcome

Only what the network lists at that moment becomes a channel, only what it lists again is ever active again, and an answer is written only for the sign-in it was asked with.

## Read

- autobuild/SPEC.md Q58.104; docs/design/part-58.md 7.3 (Connecting, Reuse, The adding person), section 8 (`posts.channels.*`, "Limits"), case 2
- packages/server/src/posts/{transport,channels/networks,channels/read}.ts; packages/posts/src/wire.ts (`FoundAccount`, `accounts`, `granted`)
- packages/server/src/connectors/oauth/store.ts lines 1 to 30 (the lock order) and 391 to 542 (`lockLeased`, `markRefreshFailed`, `pauseRefresh`), oauth/refresh.ts, its head and lines 160 to 192 (`storedAfter`; a living token is used although a renewal was refused); connectors/store.ts lines 95 to 190 and 640 to 680
- docs/research/posts-sign-in.md: "Listing", "What was granted"
- docs/HOWTO.md: "Write a test that runs beside the whole suite"

## Owns

- packages/server/src/posts/channels/{answer,store,found}.ts, packages/server/src/posts/limits.ts; packages/server/test/posts/channels.test.ts

## Do not change

- packages/server/src/connectors/** (its hooks come in TPO1S08); posts/transport.ts.

## What to build

Functions, all with the tenant's handle and an actor, all writes by `commitChange`; the procedures are TPO1S13's.

**`channels/answer.ts`: the one way a network's answer reaches a channel's row.** `add`, `test`, going on after a pause (TPO1S06b) and the check (TPO1S09) all use it; nobody writes a status from an answer beside it.
- **Asking** is for **one network** of a connection, under that network's name: every page of its `accounts` and, at Meta, `granted`. Facebook and Instagram share a sign-in, but the door asks the feature, the switch and the wire of the network named, and its list holds that network's accounts only: an answer, a switch or a missing feature judges **no channel of the other**.
  Before the first question it reads `id`, `status` and `version` of the channels it is about (in `add`: of this account, perhaps none). What it gives back names the connection, the network and `since`: the **earliest** `tokenSince` (TPO1S07) of all answers it rests on, each page and `facts` included; one of them null: null.
- **Writing**, inside a change: lock the connection `for key share`, then its `integration_oauth` row **`for update`** (two key shares do not wait for each other; this is what waits for `markRefreshFailed`, and it is the order of oauth/store.ts), then the
  channels **in the order of their ids**. Nothing is written, name and facts included, unless the connection is there, the channel still names it (in `add`: it is the named one), `since` is not null and `connected_at` is there and **not later than `since`**.
  Compared in JavaScript, as `storedAfter` does: `since` is cut to milliseconds, the column is not, so in SQL every token looks older than itself. A mere renewal (`refreshed_at`) does not matter here: it is the same person. With a written answer go `checked_at`, the moment **before** the question was sent, `check_due_at`, 2 hours later (TPO1S09d), **and `sign_in_ends_at`**, by one function from the two locked rows: `refresh_ends_at`; else, when the connection holds no refresh token, `expires_at`; else null. So a sign-in that a person at Google gave for three days shows its end at once, not at the first check.
- **To become `active`** besides: the connection is `active` **and `refresh_failed_at` is null**. A refused renewal comes 30 to 60 minutes before the token ends, and until then the network still lists everything: a listing does not undo the refusal; only a new sign-in does. **A renewal that is only paused is none** (`pauseRefresh`: `refresh_retry_at`, `refresh_tries`, `refresh_refused_since`; the vendor refused our client, or with a code nobody listed): `refresh_failed_at` stays null, the token lives, and the channel becomes `active` as usual. When the pause ends in a mark, TPO1S08's hook turns it.
  **And the channel's own `status` and `version` are still those read before the first question** (no row then: none now): a dead token or a lost page met by another call in between changes neither `connected_at` nor `refresh_failed_at`, and nothing else would show it. Else **this channel is `moved`**: its status stays, name and facts are written; in `add` nothing is.
  `version` rises with each change of status, also to `active`, with `set`, and with a dead sign-in (TPO1S09); **what an answer writes beside the status (name, facts, `checked_at`, `check_due_at`, `sign_in_ends_at`) never raises it**, so a look in between moves nobody.
- When the connection's own condition fails, the whole answer is `stale`. **`add`, `test` and going on ask once more after `stale` or `moved`**, with everything read anew; a second time counts as not answered, and a person presses again. The check (TPO1S09) asks once more after `stale` only: a `moved` channel stays as the other call left it until the next look. A connection that is gone, disabled, without a sign-in or with a refused renewal: refused with `sign_in_again`, without a second question. A connection id whose row is gone counts as none.

**The functions:**
- **`found({ connectionId })`**: every page of `accounts`, for each network of that connector that is on; stores nothing. Texts of the network (`name`, `detail`) are
  cut to 200, control and bidi signs removed, trimmed. **No empty `name` ever goes into a row or a list** (a wire answers `''` for an account without one, and cleaning can empty it): one function gives in its place the cleaned `detail`, else the account's id, cut to 200; a channel that has a name keeps it. The table takes an empty name on purpose (5808): it is this function that keeps it out, and
  TPO1S03's line in DECISIONS, "TPO1S06 stores it", is replaced (DECISIONS line). `parentExternalId` `''` is null; an entry whose own id has not 1 to 300 characters is left out. An incomplete list says so. An empty page is no end while `next` is there; **a `next` that was already followed, or more than 200 pages, ends the question as an incomplete list**, for everybody who asks.
  **Merge all pages before judging**, in one function that `add`, `test` and TPO1S09 use too: LinkedIn lists a page once per role and Google a place under several accounts. One account is one entry, usable when **any** of its rows is
  usable, else `blocked` with the first reason; among several parents the one the channel has stays, else the first.
- **`add({ connectionId, network, externalId })`** asks the network **again**, compares the id sign for sign, and takes name, parent and facts from that fresh
  answer alone. Refused: not listed, listed for another network, `blocked`, an incomplete list, **and a permission that is missing**: **at Meta only** (`needs` of networks.ts, TPO1S07d)
  `granted` is asked with this token: one of `must` is missing: `permission_missing`; one of `wanted` is missing: one log line, no refusal. Why at all, when Login for Business gives all or nothing: a right can be withdrawn or run out later, and a reused
  `meta_ads` was made with another configuration. At LinkedIn and Google nobody can untick one: not asked.
  - **Not answered** (`unclear`, `later`, not sent): refused for now as with an incomplete list, nothing written, a second press asks again. It never means "missing".
  - **Meta refuses the question itself** (`refused`, `not_found`: no page says that a system-user token may ask it): on our own `meta_social` `add` and `test` then rely on the **listing**: the account stands there and is not `blocked`, which at Meta means that the
    Page's own `tasks` hold `CREATE_CONTENT`; our configuration gives its permissions all or none. One log line with our ids. A reused `meta_ads` stays `permission_missing`: its configuration is advertising's, and the own sign-in is the way (DECISIONS line). Report it as `For the live check:`.
  - A channel that exists for this account gets the new connection, so a new connection reaches the old channel. From `sign_in_again` and `removed` it becomes `active`; **a `paused` one stays `paused`**, the answer says so, and only going on with it (TPO1S06b) ends the pause.
  - **A `removed` channel comes back without its old promises** (DECISIONS line): `automatic` false, the three `consent_*` null, `comments` and `comments_wanted` false, **all in one statement**: 5808 lets the three stand only together. The consent was a named person's for the channel of that time. **`org_unit_ids` stays**: a branch's channel must not come back open to all.
- **`test({ channelId })`** asks once for **each network that has a channel on this connection**; one network not answered does not hold up the other, and the answer says which. For a channel in `sign_in_again` it is the way back. A finished sign-in alone never makes a channel active: somebody without the page may have signed in. It asks `granted` as `add` does, and it answers for **every** channel of that connection, since a new sign-in can reach other pages
  than the one before. **Of these only those in `sign_in_again` become `active`**, when listed and allowed. `paused` ends only by going on with that very channel (TPO1S06b), `removed` only by `add`: `test` says what the network answers and leaves the status. Turning others down comes with TPO1S09.
- **Limits**: `posts/limits.ts` holds the default of `posts.channels`, 10; a plan's or staff's value for that key wins. Counted from the rows inside the change, under a
  lock of the tenant (after the connection's two rows, before the channels), removed ones not counted; never `checkQuota`. Later tracks add their limits to this file.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S06 >> .tmp/verify-TPO1S06.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S06.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S06" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S06.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S06.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S06c and TPO1S06b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S06: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Try to get a channel for an account the sign-in does not list. Look at each await between asking the network and writing the row.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S06.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S06.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `add` refuses, without a row: an id not listed, one listed for the other network, one with a space, other case or percent-encoded, an extra `name` or `parentExternalId`, one that vanished after `found`, a list whose second page fails; a new request was seen each time
- a page listed twice, `role_missing` on page one and usable on page two, and the other way round: usable, one entry; an empty page with a `next` in the middle; a `next` that comes again, and one without end: an incomplete list after at most 200 requests; a place under two accounts: one entry, the channel's parent stays
- in `sign_in_again` a sign-in without the page: the status stays; one with it: `active`; two channels on the connection and one page listed: only that one; Facebook and Instagram on one sign-in, `test` of either: both asked, both `active`; Facebook switched off: Instagram alone; `sign_in_ends_at` after `add` and after `test`: LinkedIn with a refresh token its end, without one that of the access token, Google with a named end that one, without it null
- **a renewal refused (`invalid_grant`) with 50 minutes left on the access token**: then `test` and `add`: `sign_in_again` stays and nothing new is `active`; after a new sign-in `test` turns it `active`; a renewal that is paused (`invalid_client`) in the same place: `add` and `test` make it `active`
- **a gate between the answer and the change**, each in both orders: a refused renewal; another person's sign-in; the connection disabled; removed; the channel moved to another connection: never a status, name or fact from the old answer, and the second question is asked with the new token; a mere renewal in between: written; **the channel turned to `sign_in_again` by SQL (with `version`)**: the old answer does not make it `active`, only a second one asked after the turn does, and with a turn after that one too it stays; `set` in between: one more question, then `active`; name and `checked_at` written in between: no second question; Facebook and Instagram turned crosswise 50 times: no 40P01
- one lost, one paused, one removed (its row still names the connection), all listed: `test` of the lost one changes it alone; one paused whose connection was deleted, `add` on a new one: the channel names the new one and stays `paused`
- one of `must` is missing at Meta (own connector, and a `meta_ads` connection handed in directly): `permission_missing`, no active channel; only `business_management` missing: added; the question refused: added on `meta_social` when listed, refused when `blocked`, and refused on `meta_ads`; the question answered 500: refused, nothing written; LinkedIn and Google: 0 requests for `granted`
- 11 channels at once: 10 rows; with a value of 3 for the tenant: 3; a `removed` row with `automatic`, a consent (all three columns, else 5808 refuses the plant), comments and two units, added again: all gone but the units
- a page name with markup, bidi signs and 60,000 characters is stored cut and clean, and stands in no audit row, event or log; `''`, spaces or bidi signs alone: `detail`, without one the id; the same answer for a channel that has a name leaves it

## Out of scope

- `connect` and the unfinished sign-ins (TPO1S06c); who may see and use a channel, `set`, `pause` (TPO1S06b); reuse, removing (TPO1S08b); the check (TPO1S09).
