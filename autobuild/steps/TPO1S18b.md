# TPO1S18b · Leak test of posting

## Outcome

No token, no address that lets somebody act, and no word of a network is found where it does not belong, in any door of the module, whatever fails.

## Read

- packages/server/test/advertising/transport/leak.test.ts lines 90 to 170 and 760 to 870 (needles, sinks, every table, canary): **extend this way, write no new engine**
- packages/server/test/connectors/{needles,leak-support}.ts; packages/server/test/advertising/transport/support.ts
- packages/posts/src/wire.ts lines 30 to 100; packages/server/src/posts/{transport,uploads}.ts

## Owns

- packages/server/test/posts/leak.test.ts and helpers beside it (the advertising test stays unedited)

## Do not change

- Product code beyond a repair of a few lines in this track's own files, shown line by line in the report.

## What to build

- **Doors**: `sendForChannel`, uploads, the Page's token, `found`, `add`, `test`, `usable`, the check, connect and finish for the three connectors, remove with revoke.
- **Needles**, in all encodings the harness knows: access, refresh and Page token, app secret, what a form and a `basic` header make of it (`clientSecretValues` of connectors/oauth/flow.ts), its proof, the authorization code, verifier, state, an upload address and its path, the signed address of a picture.
- **Sinks**: the event `posts.channel.lost` (ids and our code only), answers with all headers, errors with `cause` and `showHidden`, logs, reports, notices, the queue, the outbox, the change feed, and every table of both schemas, with
  `post_channels`, `integration_oauth`, `platform.post_*` proven live by a canary.
- **Failures**: refused, 401, 429, 500, a timeout at each point, every `EgressErrorCode` with a marked `call.path`, a throw inside each function of a wire, a database that refuses the write after the answer.
- **Words of a network**: its message, page name, `detail`, headers and `www-authenticate` each hold a mark, a `<script>`, bidi signs, 60,000 characters and
  `{{secret:oauthAccessToken}}`. The mark may stand in the answer of `found`, in `post_channels.name` and in the `name` of `list`, nowhere else.
- The pretended vendor puts a marked Page token into `accounts` although nobody asked: it is in no answer, no `facts`, no row.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S18b >> .tmp/verify-TPO1S18b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S18b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S18b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S18b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S18b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S09b and TPO1S15; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S18b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Plant a leak of your own in each kind of sink (a log line, an audit row, a cause) and see it found; then take it out.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S18b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S18b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- every door by every failure by every sink: no needle
- the canary shows that each sink was really read
- a planted leak in three different sinks is found
- the marks of a network stand in the places named and nowhere else

## Out of scope

- The attack cases (TPO1S18), which come after this step.
