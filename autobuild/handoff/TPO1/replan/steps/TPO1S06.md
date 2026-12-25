# TPO1S06 · Channel store: connect, found, add, test, limits

## Outcome

A company can sign in, see what the person may post for, and make channels of it. Only what the network lists at that moment becomes a
channel, and only what it lists again is ever active again.

## Read

- autobuild/SPEC.md Q58.104; docs/design/part-58.md 7.3 (Connecting, Reuse, The adding person), section 8 (`posts.channels.*`, "Limits"), case 2
- packages/server/src/posts/{transport,channels/networks,channels/read}.ts; packages/posts/src/wire.ts (`FoundAccount`, `accounts`, `granted`)
- packages/server/src/connectors/oauth/start.ts (`back`), connectors/store.ts lines 95 to 190 and 640 to 680 (locks, input errors)
- docs/research/posts-sign-in.md: "Listing", "What was granted"
- docs/HOWTO.md: "Write a test that runs beside the whole suite"
- autobuild/reports/TPO1.proven.md, S-P5, S-P6, S-P7; their test `oauth-start.test.ts` in autobuild/reports/TPO1.proven-tests.patch

## Owns

- packages/server/src/posts/channels/{store,connect,found}.ts, packages/server/src/posts/limits.ts; packages/server/test/posts/channels.test.ts

## Do not change

- packages/server/src/connectors/** (its hooks come in TPO1S08); posts/transport.ts.

## What to build

Functions, all with the tenant's handle and an actor, all writes by `commitChange`; the procedures are TPO1S13's.

- **`connect({ network })`** makes a connection of the network's connector and starts the sign-in with `back: 'post_channels'`. It takes the starter's own
  connection that never got a token before it makes a new one; at most 5 unfinished ones per network, else `unfinished_limit`. When the start fails
  (`oauth_state_limit`, `not_configured`) no new connection is left behind. Proven today: 30 of 30 unfinished connections stay (S-P7), and after twenty starts by one
  member a colleague is refused and the colleague's connection stays behind (S-P6). The limit of twenty live states a company stays; `connections.start` of other connectors is not changed. With the pretended networks on, the answer's address goes through the
  function of posts/fake/ that TPO1S07c wrote for it; nothing else here knows of them.
- **`connect({ channelId })`** signs in again on the channel's own connection when that is of our connector. **On a reused advertising connection, or with none, it
  makes a connection of our own connector**: a new sign-in there would put another person under advertising (DECISIONS line). The channel is not touched yet.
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
  - A channel that exists for this account (also a `removed` one) gets the
  new connection and becomes `active`; so a new connection reaches the old channel. Lock the connection row (`for key share`) first, then the channel.
- **`test({ channelId })`** asks once; for a channel in `sign_in_again` it is the way back: `active` **only when the network lists this channel's account for the token there
  is now**. A finished sign-in alone never makes a channel active: somebody without the page may have signed in. It asks `granted` as `add` does, and it answers for **every** channel of that connection, since a new sign-in can reach other pages
  than the one before (another person, or at Meta another choice of pages in the dialog): those that are listed and allowed become `active`; turning the others down comes with TPO1S09.
- **`unfinished`**: signed-in connections of our connectors without a channel, with their id and network.
- **Limits**: `posts/limits.ts` holds the default of `posts.channels`, 10; a plan's or staff's value for that key wins. Counted from the rows inside the change, under a
  lock of the tenant, removed ones not counted; never `checkQuota`. Later tracks add their limits to this file.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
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
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S06.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `add` refuses, without a row: an id not listed, one listed for the other network, one with a space, other case or percent-encoded, an extra `name` or `parentExternalId`, one that vanished after `found`, a list whose second page fails; a new request was seen each time
- a page listed twice, `role_missing` on page one and usable on page two, and the other way round: usable, one entry; an empty page with a `next` in the middle; a place under two accounts: one entry, the channel's parent stays
- in `sign_in_again` a sign-in without the page: the status stays; one with it: `active`; two channels on the connection and one page listed: only that one
- one of `must` is missing at Meta (own connector, and a `meta_ads` connection handed in directly): `permission_missing`, no active channel; only `business_management` missing: added; the question refused: added on `meta_social` when listed, refused when `blocked`, and refused on `meta_ads`; the question answered 500: refused, nothing written; LinkedIn and Google: 0 requests for `granted`
- `connect({ channelId })` on a reused `meta_ads` connection leaves its box, `connected_by` and version as they were
- 11 channels at once: 10 rows; with a value of 3 for the tenant: 3
- S-P7: 30 broken starts by one person leave 1 connection of a network; by six people 5, and the sixth gets `unfinished_limit`
- S-P6: after twenty live states of one member a colleague's `connect` answers `oauth_state_limit` and leaves no connection; another company can start
- a page name with markup, bidi signs and 60,000 characters is stored cut and clean, and stands in no audit row, event or log

## Out of scope

- Who may see and use a channel, `set`, `pause` (TPO1S06b); reuse, removing (TPO1S08b); the check (TPO1S09).
