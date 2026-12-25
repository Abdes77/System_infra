# TPO1S07c · Pretended networks in the app

## Outcome

With `POSTS_FAKE=1`, on a developer's machine or in tests, a person can sign in to each network that has a connector (Facebook, Instagram, LinkedIn, Google Business) and the app sends to TPO9's pretended networks;
everything else (state, session, grant, tenant, door) is the real code. In production the variable does nothing.

## Read

- autobuild/SPEC.md Q58.114; packages/posts/src/stand-in/{index,network,wire}.ts (options, faults, `save`, `load`, `endToken`-like calls)
- packages/server/src/adapters/egress.ts (the file fake); packages/server/src/adapters/pdf.ts and push.ts lines 80 to 95 (the rule for "not in production")
- packages/server/src/advertising/transport/fake.ts (stays a seam of its own); tools/dev/stack.mjs lines 40 to 92, .env.e2e; `secretsEnv` in tools/dev/lib.mjs line 46: it alone gives `TENANT_SECRETS_KEYS`, to the client API, the worker and the seed. Set that key nowhere else, and leave the two `env:` lines of stack.mjs as they are (tools/dev/secrets-env.test.ts reads them)
- what TPO1S05, TPO1S07 and TPO1S14 reported under "Plan changes needed" or open points

## Owns

- packages/server/src/posts/fake/** ; its one line in posts/wires.ts and where the gate is chosen; .env.e2e, .env.example, tools/dev/stack.mjs (its variables)
- packages/server/src/posts/channels/networks.ts and posts/upload-box.ts (only what they need to take the fake's hosts and rows); tools/e2e/reset.mjs (one line: it throws the state files away)
- tools/seed/gallery.mjs (`GALLERY_FEATURES`, and its comment, which says that `connectors.oauth` is left out) and the list in tools/seed/gallery.test.ts, which holds it key by key; what e2e/README.md says of `gallery` (its features `assistant.voice` and `settings.module` come from `galleryFeatures()` of tools/e2e/reset.mjs, after the seed, and stay there). tools/seed/index.mjs takes the list as it is
- packages/server/test/posts/fake.test.ts; e2e/posts-networks.ts (new)

## Do not change

- packages/posts/**; the checks of `connectors/oauth/**` and of `posts/transport.ts`: only the vendor's side is pretended. `advertising/transport/fake.ts`.

## What to build

- **On only when** `POSTS_FAKE` is exactly `1`, `APP_ENV` is `development` or `test`, and `VERCEL_ENV` is not `production`; read at each use. A missing or misspelled
  `APP_ENV` therefore refuses. **Refused means off with one error line**, not a process that will not start: nothing of a track may stop a hosted app
  (`autobuild/COORDINATION.md` section 7) (DECISIONS line). Then the networks say `not_built` (no wire yet: Meta and LinkedIn, TPO1S07d) or `not_configured`, or use the real vendor (Google Business with a client: its real wire), as if the variable were not there.
- **Sign-in**: `startOAuthFlow` is unchanged and gives the vendor's address. The fake puts, in the answer of the module's own `connect` only, the address of our own callback with
  the same `state` and a pretended code in its place, so the browser comes straight back. The token exchange, renewal and revoke **of connections of the three posting connectors** are answered by the pretended
  vendor behind the gate, with tokens of its own that can be ended. The address does not tell them from `google_ads`, `google_calendar`, `meta_ads` or `linkedin_ads`, and the client can be the same. So the fake answers **only when the code, refresh token or token has its own form**
  (`pretended-<connector>-…`, handed out by its own `connect` alone); every other request goes on to the gate unchanged, as if the fake were off. Else a developer's real calendar sign-in would be marked dead or written over.
- **It writes no value it did not invent**: the files below `.tmp/` hold method, address, account and operation of a request, never a header, a form body, a token, code or secret that came from outside.
- **Sending**: `wireOf` gives `pretendedWire(network)`, **for Google Business too, in place of the real `google`**: with the fake on no request goes to a host of Google's for posting. Its hosts are `<network>.pretended.invalid` and `upload.<network>.pretended.invalid` (packages/posts/src/stand-in/form.ts), so `hostsOf` adds the first, and the table of upload places (TPO1S07e) gets the row of the second, without the token, while
  the three conditions hold, and never else; TikTok, X and YouTube stay `not_built`. The fake also gives the reader of the account in its addresses (`?account=`) that TPO1S07d asks for. They are answered by the pretended networks behind the gate, after every check of TPO1S07.
- **`facts` for every pretended network with a connector**: `pretendedWire` has it only for Instagram, TikTok and X, but its network answers `GET /facts` for each. The fake adds the request and its reader for Facebook, LinkedIn and
  Google Business (packages/posts stays as it is): TPO1S09 asks it before it believes that an account is gone.
- The pretended vendor can sign in to LinkedIn **with and without a refresh token** (access token 60 days), and to Google with and without `refresh_token_expires_in` (access given for a time). `granted` answers for Meta with the names of `needs`, and can leave one out or refuse the question; at the others nobody asks it.
- The state survives between the processes of the local stack: one JSON file per network below `.tmp/`, read and written under a lock, thrown away by the reset of
  the browser suite.
- What browser tests steer (accounts of a person, a page without rights, a dead token, a lost answer) is `e2e/posts-networks.ts` over these JSON files, **no route**:
  `personMay(network, accounts)`, `endSignIn(network)`, `loseNextAnswer(network)`, `requestsOf(network)`. TPO1S15 uses these names. **Facebook and Instagram share one sign-in**: a token that is ended, by `endSignIn` of either or by a revoke, is dead at both, though each has a file of its own; TPO1S09 asks both, and one that still answered would bring a dead channel back.
- `.env.e2e` switches it on with invented client ids for the three connectors.
- **Posting is on in one seeded workspace**: `gallery` gets `posts.core`, `posts.facebook`, `posts.instagram`, `posts.linkedin`, `posts.google_business`, `connectors.core` and `connectors.oauth` by override, beside what it has (`connectors.core` is there already). With `connectors.oauth` the page of connections also asks and shows the sign-in of each row. Else every browser
  test would switch them and wait up to 30 s (`setFeatureOverride` in e2e/db.ts). Run the browser files that use `gallery` once (`grep -rl gallery e2e`) and look at what the new features change on their pages.
- The client app's bundle holds nothing of `@erp/posts/stand-in`: a check on the built files or on the import graph.

This step joins TPO1S05, S07, S07b and S14 for the first time: run a whole sign-in through both hops, then `accounts`, then one request. The report has the line
`Plan changes needed:` ("none", or what later steps must know).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S07c >> .tmp/verify-TPO1S07c.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07c.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S07c" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S07c.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S07c.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S07b; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07c: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Try to switch it on with every combination of the three variables that is not allowed. Is there an address or a header a browser can send that reaches the pretended side?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07c.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S07c.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- `POSTS_FAKE=1` with `APP_ENV` `production`, ` Production `, empty, unset, `prod`, `staging`, and `test` with `VERCEL_ENV=production`: off, the process starts, no pretended address and no token stored
- `facts` of a listed account answers for each of the four networks; of one the person has lost it is refused
- with the fake on, renewal and revoke of a real `google_calendar`, `google_ads`, `meta_ads` connection and of a `google_social` one with a real token reach the inner gate byte for byte; a marked real token on a `meta_social` connection is refused at the pretended network; no mark stands in a file below `.tmp/`
- `POSTS_FAKE` `0`, `true`, empty: off; with it on, advertising is not `available`
- a whole sign-in and one request for each of the four networks, with nothing at the real gate (spy); after `endSignIn('facebook')` Instagram's `accounts` with the same token is refused too
- the same state is seen by a second process; after `node tools/e2e/reset.mjs` no state file is left
- the client bundle is clean
- after the seed `gallery` has the seven features and no other workspace has one of the posting keys; the browser files that use `gallery` pass

## Out of scope

- The store and procedures (TPO1S06, TPO1S13); the live tools (TPO10, TPO11; Google's is there: tools/posts/live-google.mjs).
