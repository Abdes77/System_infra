# TPO1S07 · Sending for a channel: the door

## Outcome

There is one door through which part 58 sends: it reads the channel, asks features, switch, status and seal, builds and checks the request with TPO1S07d, then hands it to the sender
of TPO1S01, and answers `answered`, `not_sent` with a reason, or `lost`.

## Read

- autobuild/SPEC.md Q58.106; docs/design/part-58.md section 6 "Removing for a company that has not paid", 7.2; section 9 cases 1, 3
- packages/server/src/posts/{requests,accounts,answers,wires,seams}.ts, channels/networks.ts (TPO1S07d); packages/server/src/posts/switches.ts (TPO1S10)
- packages/server/src/connectors/send/{send,token,seal,page,page-tokens,pacing}.ts with the members of TPO1S01b (`beforeRenewal`, `purpose`, `pageRefused`, `timeoutMs`); packages/server/src/advertising/transport/index.ts lines 85 to 200 (the order of the checks)
- packages/server/test/advertising/transport/support.ts, packages/server/test/isolation/advertising-transport.test.ts lines 670 to 940

## Owns

- packages/server/src/posts/transport.ts, packages/server/src/posts/channels/read.ts; one point in posts/seams.ts; packages/server/test/posts/{transport.test,support}.ts; the comment at the head of packages/posts-wire-google/src/request.ts, which says that no gate for posts exists (nothing else there)

## Do not change

- packages/posts/**, connectors/** (what the door needs there came with TPO1S01b; another gap: report it and take the smallest change; `moved-golden.json` stays as it is and its test passes). What TPO1S07d decided is used, not written again.

## What to build

**Two doors, and neither takes a request, a wire, a host or a list of features from its caller.**
- `sendForChannel(db, { actor, channelId, ask, features: 'now' | 'removal' })`: every operation but `accounts` and `granted`.
- `sendForSignIn(db, { actor, connectionId, network, ask })`, a sign-in without a channel: `accounts` and `granted` only. The connection's connector must be one of the network's.
- **`features`**: the door reads the tenant's features itself, at the start and again at each renewal (the function TPO1S01 asks for). `'removal'` means the features before the read-only policy (`featuresForRemoval`, which TPO2 registers; none registered: as `'now'`). It is taken for `remove`, and for `look`,
  **which the design allows only when it looks for a removal** and which can only read; with any other operation it is a `TypeError`: else a job posts for a company in `restricted`.
- `answered` carries `error`: what the wire's `errorOf` says, passed through `answers.ts`; an `errorOf` that throws is `lost`. Callers use this one, never the wire's own word. What `prepare` and `publish` answer beyond that, and that the door reads them itself, comes with TPO1S07b. `prepare` that answers null (nothing left to prepare): the answer is `ready`, nothing leaves.
- **Every `answered`, and a `not_sent` with `error`, carries `tokenSince`** (from `afterAttempt`), of `accounts`, `granted` and `facts` too: TPO1S06 writes an answer only for the sign-in it was asked with. Null when the request carried no token.
- **`not_sent` carries `error` too when the read of the Page's token was refused.** The sender says why through `pageRefused(status, code, subcode)` (TPO1S01b). The door maps it with `pageRefusal` (TPO1S07d); a dead one is the signal `sign_in` with the `tokenSince` of that attempt (`afterAttempt` with `purpose: 'page_token'`; that of an `answered` comes from the one with `request`). A `not_sent` without `error`, such as `sign_in_again` for a channel's status, never turns anything.

**The order, before a slot is taken or a box is opened:**

1. **The channel first**, read by the tenant's handle: missing `NOT_FOUND`. **A network whose state (networks.ts) is not `ready`** is `not_sent` with that word, `not_configured` or `not_built`, without the alarm, before its wire is compared; so is one whose connection's connector has no client (`gateSecrets` would throw in the middle of the call). **Network, vendor, hosts, price, pace, feature and switch are those of the row** (at `sendForSignIn`: of the named network), never the wire's. The wire is `wireOf(row.network)`, and its `network` must be the same: else `wrong_account` with the alarm. Facebook and Instagram
   share connector and hosts, so without this the switch of the other one would be asked.
2. Features: `posts.core`, the network's, and those of the connection's connector (a reused `meta_ads` needs `advertising.meta`): `feature_off`.
3. `isPostingOff(tenant, row.network)`: `switched_off`.
4. The channel's status: not `active`: the status is the reason. Its connection comes from the row, never from the call.
5. The seal of the vendor, by `mayLeave` (connectors/send/seal.ts): `platform_stopped`, before any token is read or renewed.
6. The request, built and checked by TPO1S07d; a **copy** is checked and sent. `not_offered` (the wire lacks the operation), `not_buildable` (it threw while it built) and `bad_text` are `not_sent` with that word, without the alarm. Whatever else it refuses is `wrong_account`: not sent, the alarm (`ads_alarm_note` with the vendor key) and one log line `posts.wrong_account` with our ids only.
7. Hosts: exact, those of the wire **and** of our table. A request with `uploadOf` is refused here (TPO1S07b).
8. **Whose token, and which hosts: the host of the request decides.** At `graph.facebook.com` and `rupload.facebook.com` every request of `sendForChannel` goes through `sendAsPage`, every one of `sendForSignIn` through `sendThrough`, and no request may ask for a token: after `checkRequest` the rule of `asksForPageToken` holds, for `accounts` and `granted` that of
   `isPlainMetaRead`. At any other host of our table (at Meta only the seam and the fake of TPO1S07c add one) neither rule holds and `sendThrough` sends. `checkRequest` gets the request's own host alone. `Call.hosts` of a `sendAsPage` holds `graph.facebook.com` beside it: the sender reads the Page's token there with the same hosts, and without it the gate's refusal ends as a throw. The Page's token is read only for the row's `external_id` (Facebook) or
   `parent_external_id` (Instagram), `isPageId` checked, kept nowhere.
9. A network with a price: `not_sent`, `cost_unknown`, until TPO1S11 puts the reservation here.

**Asked again, because minutes can pass** (a renewal, a slot, a 401), never from memory:
- **Before every renewal**, the first and the one after a 401: the door gives `connectionSource` the member `beforeRenewal` (TPO1S01b) with points 2 to 4, the switch last; the sender asks the seal itself right before it, and both only when a request to `/token` is about to leave. So none leaves for a paused channel, a switch that is off or a sealed vendor. A throw or no answer within 2 s: no renewal, not sent.
- **In `beforeAttempt`** (TPO1S01), so before each attempt, the repeat and the reading of a Page's token included: the channel's row (`statusOf`: still `active`, the same connection and `external_id`, else `channel_changed`), then **the switch last**; the sender asks the seal itself right before it. A throw or no answer within
  2 s: not sent. For a sign-in without a channel its connection stands for the row. TPO1S11 puts the reservation between the two.
- Nothing is waited for between the switch's answer and the gate, and the reader counts an answer's age from the start of its read (TPO1S10): so nothing leaves later than ten seconds after a switch was set.

**What the sender wants** (import from connectors/send/index.ts; its head says what a caller does itself, in which order):
- The start is `mayLeave(vendor, closed)`: `closed` is points 2 to 4, the seal comes after it. Then `checkRequest(rules, request)`: its `TypeError` (a repeated header, a method override, another content type than JSON) ends like point 6, `not_sent`, `wrong_account` with the alarm, never as a throw. JSON bodies only, but for its `upload` place (TPO1S07b).
- A `Call` needs `tenantId`, `vendor`, `paceKey`, `hosts`, `request`, `connector` (the connection's), `secrets` (`oauthAccessToken`, at Meta `appSecretProof` too) and `name` (`{ text: 'posts', log: 'posts' }`), beside the two hooks. **Posting gives no `fake`**: its pretended networks stand behind the gate, after every check (TPO1S07c).
- LinkedIn's `x-restli-method` passes only in the pairs of `RESTLI_METHODS` (connectors/send/request.ts), which has no `BATCH_GET`: `Plan changes needed:` tells TPO11.
- `bodyLimit` is 262,144 here and `bodyPolicy` is left out. The word `maxRequestBytes` stands in no file of this step, nor in a comment: `packages/server/test/adapters/max-request-bytes.test.ts` reads the sources (TPO1S07b).

Pacing: vendor key, priority `normal` always (`safety` is advertising's), pace key `post:<our channel id>`: ids of networks may be `*`, long, or equal to an advertising
account. A sign-in without a channel has `post:sign-in:<connection id>`. A 429 for one channel holds that channel, never the vendor (`noteRate` without an account is out of reach). App secret and cleaning take the client of the
**connection's connector**. An unexpected throw gives a fixed text without cause; an `EgressError` is never logged,
rethrown or stored, only its `code` (its `call.path` holds an address).

**How long a request may take** (DECISIONS line): the door's own table by operation, never an argument of its caller: **5 s for reads** (`accounts`, `granted`, `facts`, `look`, `figures`), the sender's 15 s for everything else, a new operation included. A check has 20 s for several reads, and at 15 s only one could start. It goes into `Call.timeoutMs` (TPO1S01b).
It holds for each attempt, and for the read of a Page's token that goes before a read. The door exports the time of an operation for who counts its time (TPO1S09).

The point of `postSeams` here is `statusOf` (reads the channel's row). One company gets 4 calls a second at `meta`, so a test with many calls sets its own `setPaceScopeForTests`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S07 >> .tmp/verify-TPO1S07.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S07" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S07.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S07.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S07e and TPO1S12; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This decides whose token a company sends with (tenant isolation). Write a wire that tries to send as another account and get it past the door. Is every check of the list made before **each** attempt or on something that cannot change? **TPO1S07d is yours too**: read its commits (`git log --oneline --grep '^TPO1S07d'`), when it was reviewed nothing sent yet: is there a request whose account our reader misses?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S07.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- with the real `google` and its recorded answers (packages/posts-wire-google/test/recorded/) at the gate: `accounts`, `facts`, `publish`, `look`, `edit`, `remove` leave at its three hosts with the token in the header alone, and its answers come back in our classes. Through the seam with vendor `meta` and a host of its own: `GET /accounts` and a request for a channel leave, with no read of a Page's token; at `graph.facebook.com` a channel's request has that read before it, a sign-in's has none, and `me/accounts` with `fields` passes
- a network without a wire: `not_built`; one without a client, also for a reused `meta_ads`: `not_configured`; `facts` on a wire without it: `not_offered`; at the real `google` a text with `{{secret:oauthAccessToken}}`: `bad_text`, an offer that is over: `not_buildable`: each time no alarm, no throw, nothing at the gate; a wire of another network planted in the registry, Instagram's under `facebook` and the other way round, one of the two switched off or without its feature: `wrong_account`, one alarm, nothing at the gate; the same through `sendForSignIn`; the switch and the feature asked are the row's
- what TPO1S07d refuses is `not_sent`/`wrong_account` with one alarm row, no slot, no opened box; another network's host, `host.evil.example`, a host in capitals: the same; a wire that asks `me/accounts` without `fields`, with `access%5Ftoken`, or `fields` twice: nothing is sent; a header twice, `x-http-method-override`, a form as content type: the same, no throw
- A calls with B's channel or connection id, in capitals, or no id: `NOT_FOUND`, both tenants unchanged; `sendForSignIn` with A's own `google_calendar`, `http` or `meta_messaging` connection, LinkedIn or Google posting on `linkedin_ads`, `google_ads`, or Google posting on one of the connector `google_business` (TADQ's; its row planted by SQL while that is not here): refused, no token at the gate; `sendWire` on a `meta_social` connection stays `wrong_account`
- **the channel is paused, or the switch goes off**: during the renewal, during the wait for a slot, between a 401 and the repeat: 0, 0 and 1 requests of the call at the gate; before a renewal that is due, and between a 401 and its renewal: also 0 at `/token`; a `statusOf` that throws or hangs: nothing is sent
- a seal, and a token that ends in 3 minutes: 0 requests, `/token` included; `'removal'` with `publish`, `prepare` or `edit`: `TypeError`, nothing at the gate; with `remove` it reaches the renewal; a feature taken between the start and the renewal: no renewal
- A's channel gets 429 with a day's `retry-after`: advertising of A and B still sends, and the only hold is `post:<id>`; a 429 on `accounts` leaves other companies' `found` and advertising untouched
- `accounts`, `granted` and `facts` answered 200, and after a renewal inside the call: `tokenSince` is that of the token that went out; the read of the Page's token answered with code 190/463, code 190/492, status 200 without the field, code 200, code 10, status 500: `not_sent` with `sign_in` and `tokenSince`, `account_missing` twice, `permission_missing` twice, no `error`; no second request leaves
- a read that hangs ends as `lost` after 5 s, each of the five (at Meta the read of the Page's token before it answers; when that one hangs it is `not_sent`, `paced`, after 5 s); `publish` that hangs after 15 s; a time handed in by the caller changes nothing; a priced `x` through the seam passes `takeSlot` and is `not_sent`, `cost_unknown`

## Out of scope

- Uploads (TPO1S07b), the pretended networks (TPO1S07c), reservations (TPO1S11), turning a channel (TPO1S08, S09).
