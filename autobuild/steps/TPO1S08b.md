# TPO1S08b · Reuse of an advertising sign-in, removing and revoking

## Outcome

A company with an advertising sign-in that suffices uses it for posting too, and taking a channel away never takes away a sign-in that something else uses.

## Read

- autobuild/SPEC.md Q58.105, Q58.108; docs/design/part-58.md 7.3 (Reuse, Taking away)
- packages/server/src/connectors/oauth/revoke.ts; connectors/store.ts, `removeConnection`; packages/server/src/procedures/connections.ts lines 107 to 117; connectors/uses.ts
- packages/server/src/posts/channels/{store,answer,connect,down,networks}.ts
- docs/research/posts-sign-in.md: "Taking a sign-in away"
- autobuild/reports/TPO1.proven.md, S-P1 and S-P2, with their test `revoke-reach.test.ts` in autobuild/reports/TPO1.proven-tests.patch; `grep -nE 'TPO1-F[12],' autobuild/FINDINGS.md`

## Owns

- packages/server/src/posts/channels/{reuse,remove}.ts; packages/server/src/connectors/oauth/revoke.ts; `removeConnection` in connectors/store.ts; `remove` in procedures/connections.ts
- `add` in posts/channels/store.ts: the connection it takes a channel off; packages/server/test/posts/{reuse,remove}.test.ts

## Do not change

- connectors/oauth/store.ts (TPO1S08c works there); existing tests of connections, OAuth and advertising; what `connections.remove` answers.

## What to build

- **`usableConnections(tenant, network)`**: for Facebook and Instagram a `meta_ads` connection. **The network is asked** (`granted` through `sendForSignIn`) against `needs` of networks.ts; the stored
  `scopes` prove nothing (Meta's are empty). One of `must` missing or declined, an unreadable or an empty answer, or a question Meta refuses means not offered (TPO1S06). `add` asks the same question again (TPO1S06), so this list is only the offer. Nothing is
  copied from one box to another. A channel on it works only while `advertising.meta` is on; the list then says `feature_off`.
- **`remove({ channelId, rev })`** and `removePreview`: the channel becomes `removed` through `channelsDown`, from any status (the table of TPO1S08). In the same change `automatic` becomes false (the list `onAutomaticOff`), the three `consent_*` null, `comments` and `comments_wanted` false, in one statement (5808 lets the three stand only together); `org_unit_ids` stays (as TPO1S06 at `add`). **Only a connection of a posting connector is ever deleted or revoked**, decided by its
  connector, and only when no other channel uses it: a reused advertising connection stays exactly as it is (DECISIONS line). Removing twice answers the same. `removePreview` has places for the
  numbers TPO2 and TPO6 fill.
- **A sign-in no channel uses does not stay.** `add` that takes a channel off a connection of a posting connector treats the old one as `remove` does, in the same change, both connections locked in the order of their ids before anything else. **After the locks the channel is read again; when it names another connection than the ones locked, the change is given up and begun anew**: else two `add` at once leave a sign-in nobody uses. **`remove({ connectionId })`** takes away a connection of a
  posting connector that no channel names (`unfinished`, or one that never got a token); one in use is refused, one of advertising is `NOT_FOUND`. TPO1S09d calls the same function for those left 7 days; design 7.3 names no time (DECISIONS line). Without this Google is never asked again: each forgotten sign-in counts as "another connection".
- **Neither removal asks for the network's own feature, nor a network but for the revoke** (TPO1S13).
- **Decided under the lock, revoked after the commit.** Under `for update` of the connection: is it still used? **Counted by a query of its own in this change**: every channel that names it, `sign_in_again` and `paused` too. Not by `connectionUses`: it reads in a transaction of its own, so its answer can be old. This holds only while whoever writes `post_channels.connection_id` locks the connection's row first: look at each such place. If not, open its token into memory, delete the connection in the same change, commit, and only then ask
  the vendor to revoke. Revoking first, as `connections.remove` does today, would leave a dead sign-in when a second `add` lands in between and the connection is kept. When the process dies
  after the commit, or the vendor does not answer, the grant lives on: the audit row of the change already says `revoke: after_commit`, and answer and preview name the place where a person ends it.
  A renewal can be on its way at that moment: the vendor has given a new token that nobody will store, and answers 200 to a revoke of the old one. **When a lease runs at the removal, the answer names the place and never says `ok`** (harmless at Google; TPO10 and TPO11 must know it).
- **The place, by vendor**: Google `https://myaccount.google.com/permissions`. Meta: our app under Business settings, Integrations, Connected apps, in words, since its pages name no address; **Meta has no revoke of ours at all** (no `revokeUrl`), so this is always the answer there,
  and because posting and advertising are one app, `removePreview` says that removing it there ends advertising too. LinkedIn: no revoke either, the person's privacy settings, in words; the exact place is a `For the live check:` line.
- **Whether to revoke**: only when this tenant has no other connection of the same vendor. **The same vendor means: the `tokenUrl` of both definitions has the same host**, never a list of keys: today `google_ads`, `google_calendar` and our `google_social`; a new connector of Google is in it by itself, such as TADQ's `google_business`, whose sign-in our revoke would end too although it has no `revokeUrl` of its own (it is only counted, never asked for one). Two clients can stand in two projects of Google, which we cannot see; then a grant is kept that could have ended, and the page is named (DECISIONS line). Disabled ones count. The question is
  asked under the lock and once more right before the request. Else the page is named.
- **`connections.remove`** always revokes today (proven, S-P1), and Google's page says that its revoke removes all scopes given to the **project**, for all its clients (not tried live), so removing `google_ads` would kill `google_social`. It skips the revoke **only when
  another connection of that vendor stays and one of the two is of a posting connector**; the audit row then records the kept grant (`revoke: kept`). For every other connector nothing changes (DECISIONS line: the
  spec names only channels). Take the pretended vendor of `revoke-reach.test.ts`, whose `/revoke` ends all tokens of the person.
- **Not repaired here, and not to be claimed** in the report, a DECISIONS line or a comment: `google_ads` beside `google_calendar`, or two `google_ads`, without a posting connection (TPO1-F1), and one person
  signed in at two companies, for posting connectors too (TPO1-F2: it needs a decision and a live check). The rule looks at one tenant only. The report repeats both as `Open points:` with their numbers.
- `For the live check:`: Google says that a revoke "might take some time" to have full effect: whether a sign-in made right after a removal is hit by it.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S08b >> .tmp/verify-TPO1S08b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S08b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S08b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S08b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S08b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S08c; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S08b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Look for a way in which advertising or a calendar loses a sign-in, and for one in which a token is thrown away here while nobody is told that it lives on at the vendor. TPO1-F1 and TPO1-F2 are known and stay open: no finding against this step, but the report must not say that they are repaired.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S08b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S08b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the only channel on a reused `meta_ads` removed: connection, box, `integration_oauth` unchanged, `sendWire` still answers; two channels, one removed: the secrets stay
- a channel removed from `active`, `paused` and `sign_in_again`: `removed`, one audit row, `onChannelDown` once, `automatic`, consent (planted with all three columns, as 5808 asks) and comments gone, `connection_id` null (the table does not ask for it), its units as they were
- a channel on C1, a new `connect` and `add` to C2: C1 and its box are gone, 0 requests to `/revoke`; then the channel removed: C2 gone, one request; a sign-in without `add`, `remove({ connectionId })`: gone; one in use, one of advertising, one of another company: refused, unchanged; that `add` and a removal of either connection at once, 50 times: no 40P01, no active channel without a connection; a channel on C1, `add` to C2 and to C3 at once, 50 times: one of the two is left, and no other connection without a channel
- `remove` of the last and `add` of a second channel at once, 50 times: never an active channel without a connection, and **after a kept connection 0 requests to `/revoke`**
- the process is killed between commit and revoke: the audit row says so; the vendor times out: the removal stands; a lease runs: the place is named
- stored scopes full but one missing at the network: not offered; stored empty and all there: offered; the network answers 500: not offered
- `removePreview` and the answer name the right place for each of the three vendors; Meta's says that advertising ends too, when an advertising connection of Meta is there; `google_social` beside each of `google_ads`, `google_calendar`, a second and a disabled one: 0 requests to `/revoke`, whichever of the two is removed; alone, and beside a `linkedin_ads`: 1; beside a connector `google_business` that the test defines as TADQ's will be (Google's `tokenUrl`, no `revokeUrl`, a feature of advertising): 0
- `google_ads` beside `google_calendar` without a posting connection: still 1 request to `/revoke`, as today (TPO1-F1 stays open)

## Out of scope

- Notices (TPO1S08c), the check, and taking unused sign-ins away by itself (TPO1S09d).
