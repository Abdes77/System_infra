# TPO1S07 · Sending for a channel: the door

## Outcome

There is one door through which part 58 sends: it checks features, switch, channel, account and host, then hands the request to the sender
of TPO1S01, and answers `answered`, `not_sent` with a reason, or `lost`.

## Read

- autobuild/SPEC.md Q58.106; docs/design/part-58.md 7.2; section 9 cases 1, 3
- packages/posts/src/wire.ts (the contract; it differs from design 7.2 and is the truth), packages/posts/src/index.ts, rules.ts (`price`)
- packages/server/src/connectors/send/index.ts; packages/server/src/advertising/transport/index.ts lines 85 to 200 (the order of the checks), and in connectors/send/ what TPO1S01 moved (`asksForPageToken`, the rule for `me/accounts`, `sendAsPage`, `isPageId`)
- packages/server/test/advertising/transport/support.ts, packages/server/test/isolation/advertising-transport.test.ts lines 670 to 940

## Owns

- packages/server/src/posts/{transport,wires}.ts, packages/server/src/posts/channels/{networks,read}.ts; packages/server/src/posts/seams.ts; packages/server/test/posts/{transport.test,support}.ts; the row for `posts/transport.ts` in the scan of TPO1S01
- packages/server/package.json, pnpm-lock.yaml and .dependency-cruiser.cjs: **`@erp/server` may not import `@erp/posts` today**. One dependency, one line `T('posts')`, and one rule: only
  `packages/server/src/posts/fake/**` and tests may import `@erp/posts/stand-in` (DECISIONS line)

## Do not change

- packages/posts/**, connectors/send/** (a gap there: report it and take the smallest change; `moved-golden.json` stays as it is and its test passes).

## What to build

**networks.ts**: per network its connectors (`meta_social`, and `meta_ads` for reuse, for Facebook and Instagram; `linkedin_social`; `google_business`; none yet for TikTok, X,
YouTube), its vendor key, its feature, `needs` (the permissions of design 3.1, by connector: the one list of them; TPO1S06 and TPO1S08b ask the network against it), and its hosts, read by one function
`hostsOf(network)`: a closed table, to which only the fake of TPO1S07c can add. State: `ready`, `not_configured`, `not_built`. **wires.ts**: `wireOf(network)`, empty until TPO10 to TPO12.

**transport.ts**, `sendForChannel(db, input)` with `{ actor, channelId, wire, op, plan?, request, features }`. `op` is a closed list of the operations of `PostWire` (`accounts`, `granted`, `facts`,
`prepare`, `publish`, `look`, `edit`, `remove`, `comments`, `figures`); another word is a `TypeError`. The server gives each its class of price in one table; the higher price holds for `publish`
unless the `SendPlan` in `plan` shows that no link is in it: never the caller's word. `features` is a function (TPO1S01) that reaches the renewal. A second door
`sendForSignIn(db, { actor, connectionId, network, wire, ask: 'accounts' | 'granted', page, features })` for a sign-in without a channel: it **builds the request itself** from
the wire, so no caller can say "this one names no account". In this order, before a slot is taken or a box is opened:

1. The features: `posts.core`, the network's, and those of the connection's connector (a reused `meta_ads` needs `advertising.meta`): `feature_off`. Nobody passes invented ones.
2. `isPostingOff`: `switched_off`. Asked again in `beforeAttempt` (TPO1S01), so after every wait for a slot and before the repeat.
3. The channel, read by the tenant's handle: missing `NOT_FOUND`; not `active`: its status is the reason. Its connection comes from the row, never from the call.
4. A **copy** of the request is checked and sent. `accountOf` gets a copy too; null, `undefined`, an empty text, a throw or anything but the exact `external_id` is `wrong_account`: not
   sent, the alarm (`ads_alarm_note` with the vendor key) and one log line with our ids only.
5. Hosts: exact, those of the wire **and** of our table. No `uploadOf` here (TPO1S07b).
6. At Meta no request may ask for a token: the rule of `asksForPageToken` and `fields` applies. The Page's token is read only for the row's `external_id` (Facebook) or
   `parent_external_id` (Instagram), `isPageId` checked, kept nowhere.
7. A network with a price: `not_sent`, `cost_unknown`, until TPO1S11 puts the reservation here.

Pacing: vendor key, priority `normal` always (`safety` is advertising's), pace key `post:<our channel id>`: ids of networks may be `*`, long, or equal to an advertising
account. A sign-in without a channel has `post:sign-in:<connection id>`. A 429 for one channel holds that channel, never the vendor (`noteRate` without an account is out of reach). App secret and cleaning take the client of the
**connection's connector**. At most 6,291,456 bytes and 15 seconds. An unexpected throw gives a fixed text without cause; an `EgressError` is never logged,
rethrown or stored, only its `code` (its `call.path` holds an address). An error code of a wire counts only when it fits `^[a-z][a-z0-9_]{0,39}$` and stands in our table, else `unclear`,
which is `lost`.

**Seams for tests**, `posts/seams.ts`: only X has a price and X has no connector yet, so without them nothing can test a price here. `setPostNetworkForTests(network, { connector, wire, hosts, price, vendor } | null)`, where
`vendor` is a key that has a rate, such as `meta`: the purposes of 5804 are `x` and `pictures`, and `takeSlot` throws for the key `x` until TPO15 gives it a rate. One company gets 4 calls a second at `meta`, so a test with many
calls sets its own `setPaceScopeForTests`. And
`postSeams`, a list of replaceable points by name with `setPostSeamsForTests(partial | null)`. Here the point `statusOf` (reads the channel's status); TPO1S08, S09 and S11 add theirs. Both setters throw
unless `APP_ENV` is `test`, as `setEgressForTests` does.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S07.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S07.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Fable, because this decides whose token a company sends with (tenant isolation). Write a wire that tries to send as another account and get it past the door. Is every check of the list made before **each** attempt or on something that cannot change?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with TPO1S07 and its commits.

## Done when

- per network a planted wire is `not_sent`/`wrong_account` with one alarm row, nothing at the gate, no slot, no opened box: B's account in address, body or both; only `account` set while the address names B's; an `accountOf` that throws, answers nothing or changes its request; another network's host, `host.evil.example`, a host in capitals
- A calls with B's channel or connection id, in capitals, or no id: `NOT_FOUND`, both tenants unchanged
- `sendForSignIn` with A's own `google_calendar`, `http` or `meta_messaging` connection: refused, no token at the gate
- A's channel gets 429 with a day's `retry-after`: advertising of A and B still sends, and the only hold is `post:<id>`; a 429 on `accounts` leaves other companies' `found` and advertising untouched
- the switch goes off during a wait for a slot, and between a 401 and the repeat: nothing more is sent
- a planted wire asks `me/accounts` without `fields`, with `access%5Ftoken`, or `fields` twice: nothing is sent
- a priced `x` through the seam passes `takeSlot` and is `not_sent`, `cost_unknown`
- `sendWire` on a `meta_social` connection stays `wrong_account`; LinkedIn or Google posting on `linkedin_ads`, `google_ads` is refused

## Out of scope

- Uploads (TPO1S07b), the pretended networks (TPO1S07c), reservations (TPO1S11), turning a channel (TPO1S08, S09).
