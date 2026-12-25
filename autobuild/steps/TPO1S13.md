# TPO1S13 · Procedures posts.channels.*

## Outcome

The app can call what the steps before built: `posts.channels.*`, each with its feature, its right, its texts, its isolation case and its row in the permission matrix.

## Read

- docs/design/part-58.md section 8 (the rows of TPO1), 14.1 (`can`, `blocked`); autobuild/SPEC.md Q58.104
- packages/api-contract/src/contract/connections.ts and packages/server/src/procedures/connections.ts (form, and the rule below); connectors/uses.ts; docs/HOWTO.md: "Set `effect` on a new procedure"
- packages/server/src/posts/channels/*.ts; packages/server/test/isolation-inputs/connections.ts, types.ts; packages/permissions/test/matrix/part-07c.test.ts lines 1 to 60

## Owns

- packages/api-contract/src/contract/posts.ts and its line in contract/index.ts; packages/server/src/procedures/posts.ts and its line in procedures/index.ts; the texts `posts:` in packages/i18n/locales/en.json (last, after `assistant`), then `pnpm i18n:test-language`; **`'posts'` in `NAMESPACES` of packages/i18n/src/init.ts** and in the pinned list of packages/i18n/test/i18n.test.ts, both last, after `assistant`. This is the first step that writes texts there; no test notices a namespace missing in `NAMESPACES`, only the screen
- the question for `customize` in packages/server/src/procedures/connections.ts, and there and in packages/api-contract/src/contract/connections.ts the member `offered` of `connections.types`; the name of `connectors.google_social` in packages/i18n/locales/en.json; `available` in apps/client/src/views/settings/connections.tsx and its case in apps/client/test/connections.test.tsx; packages/server/test/procedures/posts-connections.test.ts
- packages/server/test/procedures/posts-channels.test.ts; packages/server/test/isolation-inputs/posts.ts; packages/permissions/test/matrix/part-58.test.ts; lists of procedures that tests pin (packages/server/test/billing-stage/matrix.test.ts among them, `docs/HOWTO.md`, "Set `effect` on a new procedure")

## Do not change

- The functions behind it: a gap is reported under `Plan changes needed:`. No other module's procedures but for that question and that member.

## What to build

| Procedure | Effect | Right |
| --- | --- | --- |
| `posts.channels.list` | read | `customize`, or who may read a post (nobody yet); two strict output schemas |
| `.found`, `.removePreview`, `.usable` (connections that can be reused; asks the network) | read | `customize` |
| `.connect`, `.add`, `.pause`, `.remove`, `.test`, `.set` | change | `customize` |

- Feature `posts.core` for all; `connect`, `found`, `add`, `test` and **going on** after a pause also need the network's own, asked inside once the network is known: `feature_off`. **`pause({ paused: true })`, `remove` and `removePreview` need `posts.core` only** (DECISIONS line: it departs from the table of design
  section 8, which asks for the network's own): a company must be able to stop and take away a channel after staff switched one network off; they ask no network. With `posts.core` gone, design 7.8 (`onFeatureOff`) holds. `remove` takes `{ channelId, rev }` or `{ connectionId }` (TPO1S08b). The finish of a
  sign-in needs `config.edit.workflows`, which `customize` implies: a test says so. `usable` is an addition to the design's table, for the question "reuse?" (DECISIONS line).
- **`connections.*` is a side door to the same sign-ins.** `connections.update`, `.remove` and `.oauth.start` on a connection of a **posting** connector, or on any connection a channel names, ask `customize` besides, and so does `connections.create` for a posting connector (it goes round the limit of 5): else who holds
  only `config.edit.workflows` stops all channels or puts another person's sign-in under them. Asked in the handler before anything is written or revoked; for every other connection nothing changes, and the rows of the existing matrix stay unless K2 shows a difference (DECISIONS line). A sign-in started before a channel took that
  connection may still finish: the state lives minutes only.
- Inputs hold ids and choices only (`set`: `orgUnitIds` is `'everybody'` or 1 to `ORG_MEMBERSHIP_ITEMS_MAX` ids, none null; an empty list is refused by the schema too): no way back, no name, no parent, no address. Errors are our codes, each with a sentence in the catalog; also every `code` that
  `?oauth=failed` can carry, and one general sentence for an unknown code. **15 of these codes have their sentence on `main` already** (`connectors:oauth.failed.<code>`, chosen in apps/client/src/views/settings/oauth-accounts.tsx): the table of codes names those, and `posts:` gets only the ones that are missing or would be untrue here (`oauth_no_grant`: posting asks for `customize`).
- **A name a customer can tell apart**: `connectors:google_social.name` becomes "Google Business Profile (posts)". Track TADQ brings a connector with the bare name for advertising; both stand on the page of connections, and whoever removes one has to know which. The network keeps the bare name on the page of the channels (`posts:`). "Facebook and Instagram" and "LinkedIn" stay: advertising's are "Meta Ads" and "LinkedIn Ads" (DECISIONS line).
- **`/settings/connections` shows our sign-ins too** since 25 December, with their state and *Connect again* (feature `connectors.oauth`). For those nothing is built: the question above refuses who may not, and the page says its general sentence. A sign-in renewed there reaches the channels at the next check (TPO1S09d) or with `test`, not at once.
- **It must not offer a new one** (open point of TPO1S05). With `posts.core` on, its *Add* lists our three like any connector. Whoever takes one is asked for a name and a key, signs in, comes back to a page that names no channel, and after 7 days the sign-in is taken away without a word. So `connections.types` gets **`offered`**: a new connection of this type is added on that page. It is false for a posting connector, asked with the same function as above, and *Add* lists what is `enabled` and `offered`. The types stay in the answer, so an existing one keeps its name, state and *Remove*.
  `connections.create` stays as above, with `customize` (SPEC Q58.104); one made that way counts among the unfinished and goes with them (DECISIONS line).
- The name of a network for people is a text of its own under `posts:`, by the network. `connectors:<network>.name` would be another connector's, or none.
- An API key, a workflow and a portal visitor cannot call these; a support sign-in and a preview are refused every change.
- If a list of the assistant's procedures (part 46) exists by now, each gets its row; today there is none.
- The matrix file asks every procedure for role, stage of billing and kind of session and compares with `can` and `blocked` of `list`: no difference (K2). `restricted` refuses every change.

This step closes the milestone: run connect, found, add, list, set, pause, test, a lost sign-in, a new one and remove through the API with `POSTS_FAKE=1`. The report has the line
`Plan changes needed:` ("none", or what the screens must know).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S13 >> .tmp/verify-TPO1S13.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S13.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S13" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S13.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S13.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S09d and TPO1S11; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S13: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Call every procedure as each kind of session with another company's ids. Is there a difference between what `can` says and what the procedure answers?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S13.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S13.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- the ten procedures with B's channel and connection ids, ids in capitals and no ids: `NOT_FOUND`, no request, no row of costs, audit or outbox, in both companies
- the matrix finds no difference
- a member with `config.edit.workflows` without `customize`: the four on `google_social`, and three on a `meta_ads` a channel uses: `FORBIDDEN`, no row, no request to the vendor, the channels `active`; on `http` and on a `meta_ads` no channel uses: as today; with `customize`: all pass
- `posts.core` on: `connections.types` says `offered: false` for the three and true for every other type; *Add* does not list them, and an existing one shows its name in the table (component test)
- the network's feature is off: pausing, `remove` and `removePreview` work with 0 requests through the door; `connect`, `test` and going on answer `feature_off`
- the walk through the API ends as described
- a member's answer has the five members only; a planted extra one is refused by the schema
- every code has its sentence, checked by a test over the table of codes

## Out of scope

- The screen (TPO1S15) and its entry in Settings (`registerShellEntries`): without its page it would lead to nothing; `posts.settings.*`, `posts.list` (TPO2).
