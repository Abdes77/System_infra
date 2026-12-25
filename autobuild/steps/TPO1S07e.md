# TPO1S07e · The sealed box of upload addresses

## Outcome

Addresses a network handed out for an upload have one place where they are checked, sealed and opened, bound to company, channel, target and the state of the preparation they belong to. Nothing is sent
in this step; TPO1S07b uses it.

## Read

- docs/design/part-58.md 7.2, "An upload to an address the network returned"; section 6, points 2 and 3
- packages/posts/src/wire.ts (`uploadOf`, `uploadHosts`, `Prepared`), limits.ts (`NOTHING_PREPARED`); packages/posts/src/stand-in/wire.ts lines 60 to 90 (the next step hangs on `addresses`); packages/posts/test/walk/meta.ts lines 125 to 165, others.ts lines 20 to 65
- packages/server/src/connectors/secret-box.ts; packages/server/src/connectors/send/request.ts (`addressParts`, `UploadPlace`); packages/server/src/advertising/transport/request.ts around line 26; packages/server/src/posts/seams.ts (TPO1S07d)

## Owns

- packages/server/src/posts/upload-box.ts; packages/server/test/posts/upload-box.test.ts; in packages/server/test/connectors/send/importers.test.ts a row for `posts/upload-box.ts` (from connectors/send `request.ts` alone, in the table of TPO1S01b) and the rule below

## Do not change

- packages/posts/**, packages/server/src/connectors/**; tables: TPO2 stores `prepared` (5813). Here the target is an id the caller names.

## What to build

- **A closed table of upload places**, one row for each network: host, start of the path with `/` at both ends, whether the token goes along. Rows now: LinkedIn `www.linkedin.com` `/dms-uploads/`, token; Facebook `rupload.facebook.com` `/video-upload/`, the token of the row's own Page (the Reel, which sends no bytes of ours). None for the others: TikTok and YouTube get
  theirs from their tracks. The wire's word is not enough: a wrong wire that names `evil.example` in `uploadHosts` would get a customer's file. The seam (`setPostNetworkForTests`, its member `upload`, TPO1S07d) and the fake of TPO1S07c hand in the row of a pretended network. `uploadPlaceOf(network)` gives `{ host, path, token }` or null, for TPO1S07b.
- **An address is good** when `addressParts` takes it and: at most 8,192 characters, no `{{`, no `%2e`, `%2f` or `%5c` in the **path** in either case (`addressParts` compares with the URL parser, which leaves `/a/%2e%2e%2fb` as it is; in the query they are allowed), the host is exactly one of the wire's `uploadHosts` **and** that of our row, and the path lies below
  the row's. So a host that is an API host too (YouTube's `www.googleapis.com`) is a place for uploads only below that path. Checked when received and again when opened.
- **`network` comes from the channel's row**, never from the caller of the door: by it both functions read `uploadHosts` from `wireOf(network)` and the row of our table. `sealPrepared(tenantId, { network, channelId, targetId }, done)` gives `{ done, box }`: `done` with `addresses` empty, and the box with `sealSecrets`, owner `post_target:<target id>:<channel id>`. Without the channel in it the box of a paused channel could be used through another one, with that one's token.
- **`done` and box are one value.** The box also holds the SHA-256 of that `done` (`addresses` empty, JSON with sorted keys at every level, since `jsonb` reorders them), under a name no address can have. Else a kill between two writes leaves a file "known" whose bytes never left, and two workers can end with the draft of one and the address of the other: the wrong draft goes public.
  So there is a box with **every** `prepared`, also without an address.
- `openPrepared(tenantId, { network, channelId, targetId }, done, box)`: **first, also with `box: null`, `secretsKeysProblem()`** (connectors/secret-box.ts): a problem is `not_available`, else a variable missing after a deploy would look like an attack at every upload, since `openSecrets` throws the same error for both. Then the copy of `done` with its addresses; `wrong_account` when the box does not open with usable keys or an address is not good; `prepared_mixed` when it opens and belongs to another `done`. `box: null` only with a `done` equal to `NOTHING_PREPARED`, else a `TypeError`, as is a `done` that comes with a filled `addresses`.
- `namesAddress(network, addresses, value)`: whether any text in a value, at any depth, holds one of the addresses, whole or as its path with query, **or any address at the network's upload place, also when it stands in no box**: host and start of the path of our row; without a row, any host of the wire's `uploadHosts`. A wrong wire that puts the address into
  `values` alone would else have it stored unsealed.
- Errors carry a code and no address. **Who may import it**: `posts/uploads.ts` and `posts/transport.ts` alone; the scan gets that rule, with plants in a procedure, a job and `posts/channels/store.ts`.
- `Plan changes needed:` has a line for TPO2: it stores `done` and box in **one** `commitChange`, by compare-and-set on the target; after `prepared_mixed` it begins anew from `NOTHING_PREPARED`, only while no `publish` was sent. And one for TPO10 and the tracks of TikTok and YouTube: each confirms or brings its row from the network's own page (`/video-upload/` stands only in a sample of packages/posts).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S07e >> .tmp/verify-TPO1S07e.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07e.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S07e" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S07e.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S07e.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S07 and TPO1S12; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07e: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Try to open a box with anything but its own company, channel, target and `done`, and to bring an address into it that leads elsewhere. Can a legal way of storing and reading back (`jsonb`, a retry after `lost`) make the digest differ?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07e.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S07e.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- refused when received: `http:`, port 8443, `user@`, a fragment, `127.0.0.1`, `[::1]`, `169.254.169.254`, `localhost`, `x.internal`, our domain, a tenant's domain, `uploadhost.evil.example`, capitals, a trailing dot, `/a/../b`, `/a/%2e%2e%2fb`, `/a/..%2Fb`, `/a/%2F%2Fevil`, a backslash, white space, `{{secret:oauthAccessToken}}`, 100 kB, the right host outside the row's path
- a wire whose `uploadHosts` names a host outside our table: nothing is sealed; one whose `uploadHosts` lacks our row's host: the same
- the box of another company, of channel C1 with C2 of the same company, of another target: `wrong_account`
- a new `done` with the box before it, with the box of an empty preparation, two answers to the same call with `done` of one and box of the other: `prepared_mixed`; null with any `done` but `NOTHING_PREPARED`, a filled `addresses`: `TypeError`; keys in another order, and a round through a `jsonb` column: opens
- `namesAddress` finds the address whole and as path with query, in `values`, `draftId`, an id and `url`; one that stands in `values` alone, with `addresses` empty, too, with a row and without; the public address of a post at LinkedIn (same host, other path) is not found
- `TENANT_SECRETS_KEYS` missing or malformed: `not_available`, with a box and with null; the same `done` for two networks is judged by the hosts of the one named
- the import rule finds its three plants; no error, printed with `cause` and `showHidden`, holds an address

## Out of scope

- Sending, `bytesOf`, reading answers (TPO1S07b); storing `prepared` (TPO2).
