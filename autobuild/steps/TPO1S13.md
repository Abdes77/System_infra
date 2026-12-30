# TPO1S13 · Procedures posts.channels.*

## Outcome

The app can call what the steps before built: `posts.channels.*`, each with its feature, its right, its texts, its isolation case and its row in the permission matrix.

## Read

- docs/design/part-58.md section 8 (the rows of TPO1), 14.1 (`can`, `blocked`); autobuild/SPEC.md Q58.104
- packages/api-contract/src/contract/connections.ts and packages/server/src/procedures/connections.ts (form, and the rule below); connectors/uses.ts; docs/HOWTO.md: "Set `effect` on a new procedure", "Tell the assistant about a new procedure"; packages/server/src/assistant/rules/connections.ts (form)
- packages/server/src/posts/channels/*.ts; packages/server/test/isolation-inputs/connections.ts, types.ts; packages/permissions/test/matrix/part-07c.test.ts lines 1 to 60

## Owns

- packages/api-contract/src/contract/posts.ts and its line in contract/index.ts; packages/server/src/procedures/posts.ts and its line in procedures/index.ts; the texts `posts:` in packages/i18n/locales/en.json (last, after `sharing`), then `pnpm i18n:test-language`; **`'posts'` in `NAMESPACES` of packages/i18n/src/init.ts** and in the pinned list of packages/i18n/test/i18n.test.ts, both last, after `sharing`. This is the first step that writes texts there; no test notices a namespace missing in `NAMESPACES`, only the screen
- the question for `customize` in packages/server/src/procedures/connections.ts, and there and in packages/api-contract/src/contract/connections.ts the member `offered` of `connections.types`; the name of `connectors.google_social` in packages/i18n/locales/en.json; `available` in apps/client/src/views/settings/connections.tsx and its case in apps/client/test/connections.test.tsx; packages/server/test/procedures/posts-connections.test.ts
- packages/server/test/procedures/posts-channels.test.ts; packages/server/test/isolation-inputs/posts.ts; packages/permissions/test/matrix/part-58.test.ts; lists of procedures that tests pin (packages/server/test/billing-stage/matrix.test.ts among them, `docs/HOWTO.md`, "Set `effect` on a new procedure")
- the rows for the assistant: packages/server/src/assistant/rules/posts.ts with its line in rules/index.ts, the kind of id `postChannel` in rules/types.ts and names.ts, the titles and labels in packages/server/src/assistant/locales/en.json and under `assistant` in packages/i18n/locales/en.json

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
- **A name a customer can tell apart**: `connectors:google_social.name` becomes "Google Business Profile (posts)". Track TADQ brings a connector with the bare name for advertising; both stand on the page of connections, and whoever removes one has to know which. The network keeps the bare name on the page of the channels (`posts:`). "Facebook and Instagram" and "LinkedIn" stay: advertising's are "Meta Ads" and "LinkedIn Ads" (DECISIONS line). All four networks have their wire (TPO1S07f, S07g), so each is `ready` or `not_configured`; `not_built` is TikTok, X and YouTube.
- **`/settings/connections` shows our sign-ins too** since 25 December, with their state and *Connect again* (feature `connectors.oauth`). For those nothing is built: the question above refuses who may not, and the page says its general sentence. A sign-in renewed there reaches the channels at the next check (TPO1S09d) or with `test`, not at once.
- **It must not offer a new one** (open point of TPO1S05). With `posts.core` on, its *Add* lists our three like any connector. Whoever takes one is asked for a name and a key, signs in, comes back to a page that names no channel, and after 7 days the sign-in is taken away without a word. So `connections.types` gets **`offered`**: a new connection of this type is added on that page. It is false for a posting connector, asked with the same function as above, and *Add* lists what is `enabled` and `offered`. The types stay in the answer, so an existing one keeps its name, state and *Remove*.
  `connections.create` stays as above, with `customize` (SPEC Q58.104); one made that way counts among the unfinished and goes with them (DECISIONS line).
- The name of a network for people is a text of its own under `posts:`, by the network. `connectors:<network>.name` would be another connector's, or none.
- An API key, a workflow and a portal visitor cannot call these; a support sign-in and a preview are refused every change.
- **The assistant's list (part 46) is there**: each of the ten gets its row, else the check `assistant-actions` is red. `list`, `usable`, `found` and `removePreview` are `read`; `pause`, `set`, `test` and `remove` are `always`, never `write` (a closed list); `connect` (its answer is a link that works by itself) and `add` (what was found is ticked on the page, and an id of a network tells a person nothing) are `never` (DECISIONS line). A card names the channel (`postChannel`, read through `posts.channels.list` with the caller's rights) and the branches (`unit`); `channel` is the inbox's. The two `never` rows get their `page` with the page, in TPO1S15: rules.test.ts wants an address that exists.
- The matrix file asks every procedure for role, stage of billing and kind of session and compares with `can` and `blocked` of `list`: no difference (K2). `restricted` refuses every change.

This step closes the milestone: run connect, found, add, list, set, pause, test, a lost sign-in, a new one and remove through the API with `POSTS_FAKE=1`. The report has the line
`Plan changes needed:` ("none", or what the screens must know).

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S13: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Call every procedure as each kind of session with another company's ids. Is there a difference between what `can` says and what the procedure answers?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S13.review.md`: `Verify: not run, <the commands you ran>`.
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
- `node tools/checks/assistant-actions.mjs` and `pnpm test packages/server/test/assistant` pass; the card of `remove` and of `set` names channel and branches, and is hidden for a channel of another company

## Out of scope

- The screen (TPO1S15) and its entry in Settings (`registerShellEntries`): without its page it would lead to nothing; `posts.settings.*`, `posts.list` (TPO2).
