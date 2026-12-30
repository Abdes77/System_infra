# TUI18, second merge of main: independent review

Reviewed at 66bde4b15 in the worktree `/tmp/claude-0/s/971657197668/scratchpad/merge`, by an agent that did not see the work. Scope: `git log --first-parent 6af8f8f24..66bde4b15`, with fd67893ab and 9591953f4; main 55ff2d86d and 4cdcc8344. The report `autobuild/reviews/TUI18-merge-main-2.md` was checked against the tree, not trusted.

## Verdict

**Accept.** Nothing found that blocks the merge. Who sees the three entries, who opens the three addresses and who gets data is decided by the server, with the same feature and right in all three places. Nothing of either parent is lost. No test of access, isolation or the change of person became weaker. Two sentences still say more than main's server gives the AI (finding 1, low, never the other way round); a patch with its tests is at `/tmp/claude-0/s/971657197668/scratchpad/merge2-review.patch`.

Limit of this review: no database test was run (the other agent uses the test databases). Every statement about `packages/server/test`, `e2e`, `pnpm verify`, `pnpm check`, the K1 and K6 gates and the bundle sizes rests on reading or on the report, and is marked so.

## Findings

| # | Grade | Where | Scenario | Basis |
| --- | --- | --- | --- | --- |
| 1 | low | `packages/i18n/locales/en.json:6163` (`channels.limits.knows.withKnowledge`, drawn at `ai/LimitsTab.tsx:242`) and `en.json:6489` (`channels.question.always`, `knowledge/TryQuestion.tsx:137`) | Repair 4 of the merge corrected the knowledge page's list and form but left these two. "The AI is given the facts of your knowledge page" and "Everything else the AI looks up in the same way this field does" are untrue since main's TWS5: the AI for customers reads as `replyReader`, so it never gets an internal fact and gets none at `ai.sends` off (`knowledge/may-leave.ts:25-27`, `read.ts:228,385-386`), while "Try a question" reads as `searchReader` and finds every fact at every setting (`procedures/knowledge.ts:341`). Both sentences claim more than is given, never less. | read; the patch's two test lines were red before the new words and green after |
| 2 | low | `knowledge/TryQuestion.tsx:155` | The mark "Only for your team" in "Try a question" is taken from the page's cached list, because `knowledge.search` answers no audience. A fact that is not in that list (the list could not be read; a fact made elsewhere since) is shown unmarked under "see which facts the AI would find", and at `ai.sends` off every fact found is shown although the AI gets none. Again only an over-claim. A full repair needs the search to answer the audience (a contract change): for S23 or S24, not patched. | read |
| 3 | low, open before the merge | `meta/meta-flow.ts:203-347` | Adding a Meta channel makes two or more calls after one press; a person who signs in between them gets the later calls sent in their name (same workspace; the server still asks them for `customize`). The report names it as open. Main's `ownWork()` (`apps/client/src/own-api.ts`) now offers exactly the guard for it. | read |
| 4 | info | `procedures/inbox.ts:105-114`, `ai/OnOffTab.tsx:125` | The entry `ai-replies` asks `inbox.ai.reply` alone, as `inbox.ai.settings.*` do; its first tab reads and changes channels through `inbox.channels.list` and `.update`, which ask `inbox.core`. A workspace with the first key and without the second is listed the entry and sees a refusal in that tab. No data is given; the same before the merge. | script (contract metas), read |
| 5 | info | report, "Files of both sides that touch isolation, permissions or sign-in" | The list leaves out `packages/server/test/procedures/inbox-admin.test.ts` (who may call the inbox procedures; both sides changed it, merged without conflict), `tools/seed/index.mjs`, `packages/runtime/src/data/index.ts`, `apps/client/vercel.json`. Checked here line by line: every line either side added is there once, none removed came back. The conflicts table calls `router.tsx` "main's"; in fd67893ab our route list was kept beside main's screens and went in 9591953f4. The end state is as described. | proven (line counts against both parents) |
| 6 | info | `apps/client/test/inbox-setup/routes.test.tsx:154` | "is the only file of the app that writes their addresses" now skips whole-line comments (the head of `router.tsx` lists all addresses). The case "shows the same loading state before a page as inside it" is replaced by one per screen, since there is one loading component now. Neither concerns access. | read |
| 7 | info | `knowledge/FactForm.tsx:154` | With this guard taken out, "sends no fact again under the session of the second person" stays green: the reading the sign-in cancels rejects first. The behaviour holds in that scenario; the line is a second defence that no test proves. | proven (fault survived) |

## What was asked, point by point

### 1. The merges

- `git show --remerge-diff` of fd67893ab, bbe456693 and 1e848973e: only the files that had a conflict differ from an automatic merge (9, 1 and 3 files). No file without a conflict was changed by hand in a merge.
- Each conflict read: `.dependency-cruiser.cjs` both entries twice; `router.tsx` see finding 5; `init.ts` and `i18n.test.ts` both lists; `kpi.json` main's readings; `KPI_LOG.md` and `DECISIONS.md` both, by line count none lost and none doubled.
- Both catalogs compared key by key against base and both parents for all three merges: 4,782, 4,782 and 4,869 keys, no wrong value, no key twice (the file equals its own re-serialisation).
- For every one of the 279 files our side changed since f91b68c12: HEAD equals our tip, or the file is one main changed too or a later commit of this change touched (47 files, no other). The same for main's 2,884 files (28, no other). No isolation, permission or contract file is among the 47 or the 28. Isolation cases (`isolation/inbox.test.ts`, `chat-script.test.ts`: ours; `world.ts`, `isolation-inputs/*`, `knowledge-readers.test.ts`: main's) and the permission matrix are each exactly one side's.
- Contract and procedures: `contract/inbox.ts` is ours (the `origin` of `inbox.settings.get`), `contract/knowledge.ts` main's; `procedures/inbox.ts` and `knowledge.ts` differ from main only by the two registrations and `origin`. Egress list, `layout.mjs`, seed, `api.ts`, `vercel.json`: additions of both, read.
- `node tools/checks/frozen.mjs --reviewed`: ok, 54 files.

### 2. The three entries

- Entry, client table and the procedures behind each page ask the same: `channels` `inbox.core`, `ai-replies` `inbox.ai.reply`, `knowledge` `knowledge.core`, each with `customize` (`procedures/inbox.ts:94-115`, `knowledge.ts:64-73`, `inbox-setup/routes.ts`; metas printed from the contract).
- The server decides. `shellOf` gives an entry only with the feature in `ctx.features` and `ctx.grants.customize` (`shell/answer.ts:78`, `rights.ts:24`), the same two sources the request path refuses a procedure by (`middleware/rpc.ts:292,317`). None of the three is sold apart, so no lock is shown and `shell.module` answers NOT_FOUND for their keys. Proven without a database by a script that loads the two handler files and asks `shellOf` for 640 made-up members (every set of the three features, every grant alone, all, all but `customize`, billing user or not, four stages): 0 wrong.
- An address typed by hand: the route is a file of `screens/`, opened only when `me.shell` holds an entry with that address (`gate.ts:34`, `screens.tsx:110`), and the page checks feature and right again and loads no data otherwise (`parts/page-frame.tsx:29`, each `loadData`). Proven by `routes.test.tsx` and the faults below.
- No second way: the old routes are gone from `router.tsx`; only the three screen files import the pages; no two entries of the server open the same address; the links between the pages and from the Limits tab ask `mayOpen`.
- Data without the right: refused by the request path. Database tests read, not run: `packages/server/test/shell/entries.test.ts`, `shell/setup-pages.test.ts`, `procedures/inbox-admin.test.ts` ("who may call the procedures"), `procedures/knowledge.test.ts:229`, `procedures/inbox-ai.test.ts`, `billing-stage/matrix.test.ts` ("the workspace's address in inbox.settings.get").

### 3. The person signed in changes

- `ownCache` now also ends when the session ends in the tab (main's `endOwnWork`); our pages take it at each press, so nothing of ours depends on the old meaning.
- The shell draws the page under `AppRuntime` keyed by tenant and user (`views/shell.tsx:235`), so a page of the person before is taken away with its forms; `followOwner` empties the app's cache in the same tick (`api.ts:256-266`).
- `late-answers.test.tsx` (54 cases) and `lost-answers.test.tsx` pass; a late answer written past `ownCache` turns one red (fault L1). See findings 3 and 7 for what stays open.

### 4. The knowledge page on internal facts and origins

Followed in the server: a fact's audience is a condition of the one query (`read.ts:228`); what a reader may have is decided in `may-leave.ts:22-28`; the AI that answers customers, and so the website chat, reads only as `replyReader` (`inbox/ai/reply/generate.ts:297`, the look-up tool `knowledge/look-up.ts:139`), which is given `public` facts at `public` and `all`, and nothing at `off`. No other file reads the table for a prompt (`knowledge_items` is named in `items.ts`, `read.ts`, `extract.ts`, `sources.ts`, `restore.ts` only). The page's form sends no audience; the server keeps it on an update and makes a new fact public (`items.ts:295,382`).

- True: "never gets a fact marked 'Only for your team'", "no fact at all while the workspace lets nothing go to the AI", the form's two helps, the count of what the AI always has (public facts only, as the server's `core`), `ai_off` at a source that is `ready` (`crawl-job.ts:319`).
- The words of the origins `file`, `public`, `answer` fit how the server ranks and treats them (`read.ts:215,226`); nothing produces these origins yet.
- Nowhere does the page say that the AI does not get something it does get. Where it is wrong it claims too much: findings 1 and 2.
- Database test read, not run: `packages/server/test/isolation/knowledge-readers.test.ts` (attacks 1, 4, 5 and 7: no public reader, forged setting, the old names and a whole reply turn, a website fact marked internal; attack 6: `knowledge.search` gives a member every fact, which is what findings 1 and 2 rest on).

### 5. Changed tests and test data

- Against our tip: seven files of `apps/client/test/inbox-setup` and two of `e2e` changed; only additions, the two changes of finding 6, and `meOf` now carrying the shell the server would answer (the old cases stay, the new ones `by the page` and `entry` separate the page's check from the gate's). `e2e/channels.spec.ts` now goes in through Settings and asserts the address: stronger.
- Against main: `shell-of.ts` and `entries.test.ts` gain the three entries in every row, three "only" rows and three "all but" rows; `settings-parts.test.tsx` gains one case; `matrix.test.ts` and `inbox-admin.test.ts` hold the additions of both sides.
- No test file was deleted against either parent. Seed: acme additionally has `inbox.widget` and `knowledge.core` (ours) beside main's gallery change.

## Faults planted

Each put in, the named test run, the fault taken out again (`git checkout`). 1 to 5 and S1 to S4 were put in one at a time; K1 to K3 together (three places, three red cases, one each); L1 and L2 first together (one red case), then L2 alone (54 of 54 green), so the red case is L1's.

| # | Fault | Test | Result |
| --- | --- | --- | --- |
| 1 | `parts/access.ts`: `mayOpen` ignores the right | `apps/client/test/inbox-setup/routes.test.tsx` | red: 2 cases ("grant, by the page") |
| 2 | `gate.ts:34`: an address without an entry is `open` | `routes.test.tsx`, `apps/client/test/shell-entries.test.tsx` | red: 4 cases ("entry") |
| 3 | `screens/settings.knowledge.tsx`: the page is handed the Channels entry | `routes.test.tsx` | red: 2 cases |
| 4 | `knowledge-page.tsx`: `loadData` without the page's check | `routes.test.tsx` | red: a call where none may be |
| 5 | `parts/page-links.tsx`: links without `mayOpen` | `apps/client/test/inbox-setup/parts.test.tsx` | red |
| S1 | `procedures/inbox.ts`: `channels` without a right | the script (no repository test could be run) | wrong: 201 answers |
| S2 | `procedures/inbox.ts`: `ai-replies` asks `inbox.core` | the script | wrong: table and both procedures |
| S3 | `procedures/knowledge.ts`: `knowledge` asks `manageMembers` | the script | wrong: 78 answers |
| S4 | `shell/rights.ts:24`: any grant will do | the script | wrong: 504 answers |
| K1-K3 | `FactList.tsx` counts internal facts; `FactForm.tsx` gives an internal fact the public help; `TryQuestion.tsx` marks the wrong audience | `knowledge-facts.test.tsx`, `knowledge-website.test.tsx` | red: 3 cases |
| L1 | `readiness.tsx`: the late answer is written past `ownCache` | `late-answers.test.tsx` | red: 1 case |
| L2 | `FactForm.tsx:154`: the guard before the second send removed | `late-answers.test.tsx` | **green** (finding 7) |

S1 to S4 would be shown by `packages/server/test/shell/entries.test.ts` (rows "only …", "all but …", each grant alone) and `shell/setup-pages.test.ts`: read, not run.

## Ran

- `git show --remerge-diff` of the three merges; three-way comparison of both catalogs by key and of every file both sides changed by line (scripts in `/tmp/claude-0/s/971657197668/scratchpad/rv`).
- `node tools/checks/frozen.mjs --reviewed`: ok, 54 files.
- `pnpm typecheck`: 58 of 58, all from turbo's cache; then afresh (`--force`) for client, server, runtime, i18n, api-contract and what they need: 32 of 32, exit 0.
- `pnpm lint`: exit 0, no diagnostic in a file of the change.
- `vitest run --project browser`, one command at a time: `apps/client/test/inbox-setup` (23 files, 985 passed); `packages/i18n` (11); `shell-entries` and `settings-parts` (52); `scheduling`, `shell-other-user`, `page-data-settings` (127); and the runs of the faults and of the patch.
- `tsx rv/metas.ts` (feature and grant of each procedure the pages call) and `tsx rv/shell-proof.mts` (the registered entries through `shellOf`), with the database addresses pointed at a closed port: no database was reached.

## Read, not run

`packages/server/test/shell/{entries,setup-pages}.test.ts`, `procedures/{inbox-admin,knowledge,inbox-ai}.test.ts`, `billing-stage/matrix.test.ts`, `isolation/knowledge-readers.test.ts`, `e2e/channels.spec.ts`, `e2e/a11y/channels.spec.ts`; the server's `shell/*`, `middleware/rpc.ts`, `context.ts`, `procedures/{inbox,knowledge,me,shell}.ts`, `knowledge/{read,readers,may-leave,retrieve,look-up,items,extract-gate,crawl-job,settings}.ts`, `inbox/ai/reply/generate.ts`; the client's `router.tsx`, `screens.tsx`, `gate.ts`, `page-chunk.tsx`, `page-data.ts`, `own-api.ts`, `api.ts`, `views/shell.tsx`, the three screen files and `inbox-setup/**` as far as the change touches it; `packages/runtime/src/data/{cache,own}.ts` (main's change).

Not verified at all: `pnpm verify`, `pnpm check`, the browser suites, the K1 and K6 gates, the widget's size and the first load, as the report states them.

## The patch

`/tmp/claude-0/s/971657197668/scratchpad/merge2-review.patch` (applies to 66bde4b15; the worktree is clean): the two sentences of finding 1 name the mark and the setting, `ar-XB.json` made again by `packages/i18n/scripts/test-language.ts`, and one line each in `ai-limits.test.tsx` and `knowledge-website.test.tsx` that was red before. After it: `ai-limits`, `knowledge-website` and `packages/i18n` 170 passed; biome clean on the four files. It changes words only; who sees or gets what is untouched, so it needs no further review of access.
