# TPO1S06 · Channel store: what the network answers: found, add, test, limits

## Outcome

Only what the network lists at that moment becomes a channel, only what it lists again is ever active again, and an answer is written only for the sign-in it was asked with.

## Read

- autobuild/SPEC.md Q58.104; docs/design/part-58.md 7.3 (Connecting, Reuse, The adding person), section 8 (`posts.channels.*`, "Limits"), case 2
- packages/server/src/posts/{transport,channels/networks,channels/read}.ts; packages/posts/src/wire.ts (`FoundAccount`, `accounts`, `granted`)
- packages/server/src/connectors/oauth/store.ts lines 1 to 30 (the lock order) and 340 to 440 (`lockLeased`, `markRefreshFailed`), oauth/refresh.ts lines 94 to 180 (`storedAfter`; a living token is used although a renewal was refused); connectors/store.ts lines 95 to 190 and 640 to 680
- docs/research/posts-sign-in.md: "Listing", "What was granted"
- docs/HOWTO.md: "Write a test that runs beside the whole suite"

## Owns

- packages/server/src/posts/channels/{answer,store,found}.ts, packages/server/src/posts/limits.ts; packages/server/test/posts/channels.test.ts

## Do not change

- packages/server/src/connectors/** (its hooks come in TPO1S08); posts/transport.ts.

## What to build

Functions, all with the tenant's handle and an actor, all writes by `commitChange`; the procedures are TPO1S13's.

**`channels/answer.ts`: the one way a network's answer reaches a channel's row.** `add`, `test`, going on after a pause (TPO1S06b) and the check (TPO1S09) all use it; nobody writes a status from an answer beside it.
- **Asking**: every page of `accounts` and, at Meta, `granted`. What it gives back names the connection and `since`: the **earliest** `tokenSince` (TPO1S07) of all answers it rests on, each page and `facts` included; one of them null: null.
- **Writing**, inside a change: lock the connection `for key share`, then its `integration_oauth` row **`for update`** (two key shares do not wait for each other; this is what waits for `markRefreshFailed`, and it is the order of oauth/store.ts), then the
  channels **in the order of their ids**. Nothing is written, name and facts included, unless the connection is there, the channel still names it (in `add`: it is the named one), `since` is not null and `connected_at` is there and **not later than `since`**.
  Compared in JavaScript, as `storedAfter` does: `since` is cut to milliseconds, the column is not, so in SQL every token looks older than itself. A mere renewal (`refreshed_at`) does not matter here: it is the same person. With a written answer go `checked_at`, the moment **before** the question was sent, and `check_due_at`, 9 hours later (TPO1S09d).
- **To become `active`** besides: the connection is `active` **and `refresh_failed_at` is null**. A refused renewal comes 30 to 60 minutes before the token ends, and until then the network still lists everything: a listing does not undo the refusal; only a new sign-in does.
- Else it answers `stale`: the caller asks the network once more; stale again counts as not answered. A connection that is gone, disabled, without a sign-in or with a refused renewal: refused with `sign_in_again`, without a second question. A connection id whose row is gone counts as none.

**The functions:**
- **`found({ connectionId })`**: every page of `accounts`, for each network of that connector that is on; stores nothing. Texts of the network (`name`, `detail`) are
  cut to 200, control and bidi signs removed. An incomplete list says so. An empty page is no end while `next` is there.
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
  - **A `removed` channel comes back without its old promises** (DECISIONS line): `automatic` false, the three `consent_*` null, `comments` and `comments_wanted` false. The consent was a named person's for the channel of that time. **`org_unit_ids` stays**: a branch's channel must not come back open to all.
- **`test({ channelId })`** asks once; for a channel in `sign_in_again` it is the way back. A finished sign-in alone never makes a channel active: somebody without the page may have signed in. It asks `granted` as `add` does, and it answers for **every** channel of that connection, since a new sign-in can reach other pages
  than the one before. **Of these only those in `sign_in_again` become `active`**, when listed and allowed. `paused` ends only by going on with that very channel (TPO1S06b), `removed` only by `add`: `test` says what the network answers and leaves the status. Turning others down comes with TPO1S09.
- **Limits**: `posts/limits.ts` holds the default of `posts.channels`, 10; a plan's or staff's value for that key wins. Counted from the rows inside the change, under a
  lock of the tenant (after the connection's two rows, before the channels), removed ones not counted; never `checkQuota`. Later tracks add their limits to this file.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S06.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S06.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S06.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S06: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Try to get a channel for an account the sign-in does not list. Look at each await between asking the network and writing the row.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S06.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `add` refuses, without a row: an id not listed, one listed for the other network, one with a space, other case or percent-encoded, an extra `name` or `parentExternalId`, one that vanished after `found`, a list whose second page fails; a new request was seen each time
- a page listed twice, `role_missing` on page one and usable on page two, and the other way round: usable, one entry; an empty page with a `next` in the middle; a place under two accounts: one entry, the channel's parent stays
- in `sign_in_again` a sign-in without the page: the status stays; one with it: `active`; two channels on the connection and one page listed: only that one
- **a renewal refused with 50 minutes left on the access token**: then `test` and `add`: `sign_in_again` stays and nothing new is `active`; after a new sign-in `test` turns it `active`
- **a gate between the answer and the change**, each in both orders: a refused renewal; another person's sign-in; the connection disabled; removed; the channel moved to another connection: never a status, name or fact from the old answer, and the second question is asked with the new token; a mere renewal in between: written; Facebook and Instagram turned crosswise 50 times: no 40P01
- one lost, one paused, one removed (its row still names the connection), all listed: `test` of the lost one changes it alone; one paused whose connection was deleted, `add` on a new one: the channel names the new one and stays `paused`
- one of `must` is missing at Meta (own connector, and a `meta_ads` connection handed in directly): `permission_missing`, no active channel; only `business_management` missing: added; the question refused: added on `meta_social` when listed, refused when `blocked`, and refused on `meta_ads`; the question answered 500: refused, nothing written; LinkedIn and Google: 0 requests for `granted`
- 11 channels at once: 10 rows; with a value of 3 for the tenant: 3; a `removed` row with `automatic`, a consent, comments and two units, added again: all gone but the units
- a page name with markup, bidi signs and 60,000 characters is stored cut and clean, and stands in no audit row, event or log

## Out of scope

- `connect` and the unfinished sign-ins (TPO1S06c); who may see and use a channel, `set`, `pause` (TPO1S06b); reuse, removing (TPO1S08b); the check (TPO1S09).
