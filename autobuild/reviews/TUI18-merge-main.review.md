# TUI18 merge of main: independent review

Reviewed: `875a7c82e..c9e0ad992` (08020c514 the merge of main f91b68c12, df440135f the repair, 44a1be5ec, c9e0ad992), in the worktree `/tmp/claude-0/s/971657197668/scratchpad/merge` at c9e0ad992. The reviewer did not see the work. Nothing was committed; the worktree is clean again.

## Verdict

**Accepted. No finding blocks the merge.** Nothing of either side is lost or weaker in the merge, the repair closes every write of a setup page into the app's client, and its tests are red without it. Three low findings, one with a test-only patch (`/tmp/claude-0/s/971657197668/scratchpad/merge-review.patch`); two notes on code outside the change.

Not checked by running: everything that needs the database, a browser, a server, the type check or the full verify (see "Not run").

## 1. The merge 08020c514

- Made again with `git merge-tree --write-tree 875a7c82e f91b68c12`: the same nine conflicts the report names. The committed merge differs from that result in 11 files only: the nine, `e2e/README.md` and `tools/seed/index.mjs`.
- 21 files were changed by both sides. Of the 244 only ours changed, each is ours unchanged; of the 4,451 only main changed, each is main's unchanged; no file that neither changed differs.
- `packages/server/src/procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`, `packages/server/test/isolation/inbox.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `apps/client/src/api.ts`, `tools/checks/layout.mjs`, `.dependency-cruiser.cjs`, `packages/i18n/src/init.ts`: every line either side added is in the merge, and no line either side removed came back.
- `isolation/inbox.test.ts`: 43 `it`/`describe` at the base, 44 ours, 46 main, 47 merged; `expect(` 345, 357, 359, 371. `matrix.test.ts`: 23, 25, 23, 25 and 59, 65, 59, 65. No title of either side is missing. Every other file of `test/isolation/` is one side's whole (`chat-script.test.ts` ours; `world.ts`, `whole.ts`, `cases.ts` and the new files main's).
- `tools/checks/egress-allow.json`: 17 entries at the base and ours, 18 main, 18 merged; every entry of each side is there, and only the reason of `inbox-widget-client/src/browser.ts` is ours. No key but `file` and `reason`.
- `en.json`, `ar-XB.json`, compared key by key against base, ours and main: 2,645, 3,544, 3,042 and 3,941 keys (2,645 + 899 + 397), every value the one a three-way merge gives, none missing.
- `router.tsx`: `schedulingRoute` and `...setupRoutes` both under `authRoute`; one header comment for two.
- Seed: `acmeInbox` (main) gives `inbox.core`, `inbox.test`, `inbox.ai.reply`, `schedule.core`, `calendar.view` with `features || …`, and runs first (`seedCrmTenant('acme', …, { first: acmeInbox })`); our block adds `inbox.widget` and `knowledge.core` with `||` as well, so neither overwrites the other. `e2e/website-chat.spec.ts:72` binds only when not bound, so the seeded binding does not break it.
- `docs/DECISIONS.md`, `ARCHITECTURE.md`, `HOWTO.md`, `FABLE_OWED.md`: no added line of either side is missing. `tools/contract-frozen.json`, both `suites.json`: main's, and ours had not changed them.

No finding.

## 2. The repair df440135f

How it holds, as read:

- The app's client is followed (`followOwner(queryClient, …)`, `apps/client/src/api.ts:235`; `onOtherUser` → `leaveTo`, `:245`). In the tick in which `me` names somebody else its tenure counts one up, before anything else, whichever client learns first (`packages/runtime/src/data/cache.ts:674` and `:714`). A sign-out in the same tab keeps the owner (`queryClient.clear()` does not touch the tenure), so the next person's `me` counts too; the same person signing in again does not.
- `ownCache` reads the tenure when it is made and compares at every call (`cache.ts:742`). After the repair each setup page takes it at the press (`onMutate`, the start of `run`, the start of the conflict's reading) and writes and cancels only through it.
- Every `setQueryData` and `cancelQueries` under `apps/client/src/views/settings/inbox-setup` goes through an `OwnCache` (grep: none left on `queryClient`). What is left on `queryClient` reads again (`refetchQueries`, `invalidateQueries`, `getQueryData`): for the next person a reading of their own under their own session.
- Open forms, notes, spoken texts and errors are React state under `AppRuntime`, whose key is tenant and user (`apps/client/src/views/shell.tsx:193`): they go with the page. `onSent` of `useSend` is a per-call callback, which TanStack Query drops once the form is gone. No setup page keeps state in a module, in storage or in a toast of its own.
- Readings of person A still on their way are main's part: removed or reset by `forget` (`api.ts:236-239`), their answers dropped.
- Further calls after one press: `FactList.move` (guarded, tested) and `meta/meta-flow.ts` (known, planned). No other place sends a second write: `useConflict` and the watches run in effects, which stop with the page.

Do the tests fail without the repair? Yes. With the setup pages as in 08020c514 and the tests of df440135f: 23 of 41 red (13 "leaves what the second person reads", 5 "puts nothing", 4 "stops no reading", the move). The report's 24th is the save without a connection, red only with the harness of before.

### Findings

**F1, low, proven. `apps/client/test/inbox-setup/late-answers.test.tsx:343-345`.** For the place "reading the AI settings again after a conflict" the check that the first person's call is on its way is `callsOf('inbox.ai.settings.get').length > 0`, and the page's own first reading has that name: it is true before anything is pressed. Taken out of the test's setup the refusal `CONFLICT` (so that no second reading starts): all 41 tests still pass, the three of this place with nothing to prove. Today the place does prove the code (planted fault 4 turns two of its tests red). Repair in the patch: one more call than the first reading is asked for; with it the same change turns the three red ("expected 1 to be greater than 1"), and the 41 pass as committed.

**F2, low, proven. `apps/client/test/inbox-setup/harness.tsx:108-110`, `late-answers.test.tsx:404`.** "A save without a connection fails at once in the setup pages" is tried on a client that takes the mutation defaults of the app's client. In the app the saves of the setup pages run on the page runtime's client (`useMutation` without a client, under `AppRuntime`), made by `createRuntimeQueryClient` (`packages/runtime/src/data/cache.ts:124`). `networkMode: 'always'` taken out there: the test stays green (planted fault 9); taken out of `api.ts`: red (fault 8). The property itself is held for the runtime's client by main's `packages/runtime/test/data/owner.test.tsx` (ran: 21 passed), so nothing is unguarded; the test's title says more than it tries. No patch.

**F3, low, read. `apps/client/src/views/settings/inbox-setup/knowledge/FactList.tsx:218-221`, `docs/DECISIONS.md` ("the next is not sent once somebody else is signed in").** `cache.mine()` turns false when this tab has read a `me` that names the other person (30 s, the window's focus, the feed), not when they sign in in the other tab. A next step sent in between goes out under their session; the server then decides by their rights. The guard is right and narrows it; the sentence in DECISIONS and in the report is wider than the code. The same limit holds for the planned repair of `meta/meta-flow.ts`: `mine()` before each call is not a full remedy there either.

### Notes outside the change (not part of the verdict)

- **Main's own page, read.** `apps/client/src/views/settings/scheduling.tsx:160, 224, 355` and `scheduling/Calendly.tsx:79` write answers straight into the app's client after an `await`, the pattern this repair removes from the setup pages. The files are main's (TUI17), unchanged by the merge and the same on main 1d977f9e2. Not found in `autobuild/FINDINGS.md`; for the chain that owns the page.
- **The link's notices, read.** `apps/client/src/api.ts:122-142` raises `read-only-refused`, `service-unavailable` and `limits-refused` for any refused call, also one of the person before that is answered late: the toast is then shown to the next person. It says something about the workspace, nothing about a person; the code was there at the base.

## 3. Changed assertions and test data

- `ai-page.test.tsx:316-319` (df440135f): the made-up price got `amountMinor` and `currency`. The server's schema requires both (`packages/server/src/inbox/ai/settings.ts:153-158`), so the old value was one the server never answers. No assertion changed.
- `harness.tsx` (df440135f): the default client of `mount` takes the app's mutation defaults (`retry: false, networkMode: 'always'`), which is what the runtime's client has in the app; before it had TanStack's (`online`). No test passed a paused save before; `knowledge-website.test.tsx:575` (without a connection) is unchanged and green. Not weaker; see F2 for what it does not try.
- `website.test.tsx:768` (44a1be5ec): the key `askText` → `askBody`, the same text in both catalogs; no other use of the key is left in the client. Main's `model-callers.test.ts` is untouched.
- No other test file changed in the four commits.

No test is weaker than before.

## Planted faults

Each alone in the worktree, `pnpm test apps/client/test/inbox-setup/late-answers.test.tsx`, then taken out (`git checkout`).

| # | Fault | Red |
| --- | --- | --- |
| 1 | `readiness.tsx`: the answer of `bind` written with `queryClient.setQueryData` | 1: connecting the inbox, "leaves what the second person reads" |
| 2 | `knowledge/use-source.ts`: `queryClient.cancelQueries` in `putSources` | 3: "stops no reading" of add, read again, remove |
| 3 | `knowledge/FactList.tsx`: `if (!cache.mine()) return;` removed | 1: "sends no further step of a move" |
| 4 | `ai/ai-page.tsx`: `ownCache` taken after the conflict's answer, not before the call | 2: the conflict place, "leaves" and "puts nothing" |
| 5 | `channel-actions.tsx`: `ownCache(queryClient)` taken at the write in `put` | 3: pause, remove, AI mode, "leaves" |
| 6 | `ai/ai-page.tsx`: `queryClient.cancelQueries` before the write of a save | 1: saving the AI settings, "stops no reading" |
| 7 | `knowledge/FactList.tsx`: `mine()` asked once before the loop only | 1: "sends no further step of a move" (2 calls, 1 expected) |
| 8 | `apps/client/src/api.ts`: `networkMode: 'always'` removed from the mutation defaults | 1: "a save without a connection" |
| 9 | `packages/runtime/src/data/cache.ts`: the same removed from `createRuntimeQueryClient` | **0** (F2) |
| 10 | the test's own setup: no `CONFLICT` for the conflict place | **0** as committed (F1); 3 with the patch |

## Ran

- `git merge-tree --write-tree 875a7c82e f91b68c12`, and the result compared with 08020c514.
- `pnpm test apps/client/test/inbox-setup/late-answers.test.tsx`: 41 passed; with the sources of 08020c514: 23 failed, 18 passed; once per planted fault.
- `pnpm test apps/client/test/inbox-setup`: 22 files, 913 passed.
- `pnpm test packages/i18n`: 9 passed.
- `pnpm test` of `apps/client/test/another-user.test.ts`, `shell-other-user.test.tsx`, `page-data-chunks.test.tsx`, `page-data-settings.test.tsx`, `reserved-client-names.test.ts`: 35 passed.
- `pnpm test packages/runtime/test/data/owner.test.tsx`: 21 passed. `packages/inbox-widget-chat/test/tag.test.ts`, `imports.test.ts`: 11 passed.
- `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 54 frozen files match the manifest and are reviewed", exit 0.
- `biome check` of the patched test file: clean.

## Not run

Every test with the database (`packages/server/test/isolation`, `billing-stage`, `procedures`, `tools/seed`), `pnpm kpi:k1`, the browser suites, a server, `pnpm typecheck`, `pnpm verify`, `pnpm bundle:report`. For these the review rests on reading and on the report's figures, which were not checked: that the merged isolation and matrix tests are green against main's `world.ts`, the 4,012 cases of K1, the first load of 325.25 kB.

## Read

- `autobuild/reviews/TUI18-merge-main.md` (checked against the above; its facts held where they could be checked. Its "24 of 41 red" is 23 with the repaired harness.)
- The merge: the hand resolutions of all 11 files; both sides' diffs since the base of `procedures/inbox.ts`, `contract/inbox.ts`, `isolation/inbox.test.ts`, `billing-stage/matrix.test.ts`, `api.ts`, `router.tsx`, `layout.mjs`; main's of `isolation/world.ts`; `tools/seed/index.mjs:421-490`; `isolation/not-compared.test.ts` (head).
- The repair: the whole diff of df440135f and 44a1be5ec; `late-answers.test.tsx` whole; under `inbox-setup`: `channel-actions.tsx`, `readiness.tsx`, `ai/ai-page.tsx` (save and conflict), `knowledge/FactForm.tsx`, `FactList.tsx`, `WebsiteSource.tsx`, `use-source.ts`, `TryQuestion.tsx`, `parts/use-send.ts`, `conflict.tsx`, `queries.ts`, `bind-inbox.ts`, `routes.tsx`, `meta/NewToken.tsx`, `mailbox/VerifyState.tsx`, `templates/Templates.tsx`, `test-channel/use-test-conversation.ts`, `TestConsole.tsx` (its sends); every use of a query client and every server call there by grep.
- Main's side: `packages/runtime/src/data/cache.ts:100-135, 590-765`, `RuntimeDataProvider.tsx:1236-1345`, `apps/client/src/api.ts:96-150, 215-290, 380-420`, `views/shell.tsx:60-215`, `page-data.ts:1-100`, `test/another-user.test.ts`, `views/settings/scheduling.tsx` and `scheduling/Calendly.tsx` at their cache writes.
