# TPO1S18b · Leak test of posting

## Outcome

No token, no address that lets somebody act, and no word of a network is found where it does not belong, in any door of the module, whatever fails.

## Read

- packages/server/test/advertising/transport/leak.test.ts lines 99 to 179 and 769 to 877 (needles, sinks, every table, canary): **extend this way, write no new engine**
- packages/server/test/connectors/{needles,leak-support}.ts; packages/server/test/advertising/transport/support.ts
- packages/posts/src/wire.ts lines 30 to 100; packages/server/src/posts/{transport,uploads}.ts

## Owns

- packages/server/test/posts/leak.test.ts and helpers beside it (the advertising test stays unedited)

## Do not change

- Product code beyond a repair of a few lines in this track's own files, shown line by line in the report.

## What to build

- **Doors**: `sendForChannel`, uploads, the Page's token, `found`, `add`, `test`, `usable`, the check, connect and finish for the three connectors, remove with revoke.
- **Needles**, in all encodings the harness knows: access, refresh and Page token, app secret, what a form and a `basic` header make of it (`clientSecretValues` of connectors/oauth/flow.ts), its proof, the authorization code, verifier, state, an upload address and its path, the signed address of a picture, and that of a video, which stands in the header `file_url` of a Reel (TPO1S07f).
- **Sinks**: the event `posts.channel.lost` (ids and our code only), answers with all headers, errors with `cause` and `showHidden`, logs, reports, notices, the queue, the outbox, the change feed, and every table of both schemas, with
  `post_channels`, `integration_oauth`, `platform.post_*` proven live by a canary.
- **Failures**: refused, 401, 429, 500, a timeout at each point, every `EgressErrorCode` with a marked `call.path`, a throw inside each function of a wire, a database that refuses the write after the answer.
- **Words of a network**: its message, page name, `detail`, headers and `www-authenticate` each hold a mark, a `<script>`, bidi signs, 60,000 characters and
  `{{secret:oauthAccessToken}}`. The mark may stand in the answer of `found`, in `post_channels.name` and in the `name` of `list`, nowhere else.
- The pretended vendor puts a marked Page token into `accounts` although nobody asked: it is in no answer, no `facts`, no row.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S18b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Plant a leak of your own in each kind of sink (a log line, an audit row, a cause) and see it found; then take it out.
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S18b.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- every door by every failure by every sink: no needle
- the canary shows that each sink was really read
- a planted leak in three different sinks is found
- the marks of a network stand in the places named and nowhere else

## Out of scope

- The attack cases (TPO1S18), which come after this step.
