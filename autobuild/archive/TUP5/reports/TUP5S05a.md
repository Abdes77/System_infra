STATUS: DONE

# TUP5S05a · An open browser follows: me.get, the settings' feed subject, the shell

Built: `me.get` and `device.open` leave the stopped keys of the personal layer out of `features` (`toldFeatures` in `packages/server/src/procedures/me.ts`); a changed or reset setting of the module `personal` carries the feed subject `personal` (`FEED_SUBJECTS` and `changedEvent` in `packages/server/src/settings-module/store.ts`); the shell reads `config.resolved` again on another set of `personal.*` keys, on that subject and on a refused `personal.*` call (`useConfigFollows` in `apps/client/src/views/shell.tsx`); the API client sends `personal-refused`, and drops the configuration held when `me` names another user (`readMe`, both in `apps/client/src/api.ts`).

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases apps/client/test/shell-personal.test.tsx 'shell personal=7'`
   -> `tup5 cases: 11 cases of apps/client/test/shell-personal.test.tsx passed; shell personal=7`
   `... cases apps/client/test/api-personal.test.ts 'personal refused=4'`
   -> `tup5 cases: 5 cases of apps/client/test/api-personal.test.ts passed; personal refused=4`
2. `... cases packages/server/test/personal/me.test.ts 'me personal=5'`
   -> `tup5 cases: 6 cases of packages/server/test/personal/me.test.ts passed; me personal=5`
   `... cases packages/server/test/personal/settings-feed.test.ts 'settings feed=5'`
   -> `tup5 cases: 5 cases of packages/server/test/personal/settings-feed.test.ts passed; settings feed=5`
3. `pnpm test apps/client/test packages/server/test/settings-module packages/server/test/shell packages/server/test/device packages/server/test/feed`
   -> `Test Files 55 passed (55)`, `Tests 549 passed (549)`
4. `... surface` -> `tup5 surface: 118 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: `pnpm exec vitest run packages/server/test/personal --sequence.shuffle.tests` (9 files, 101 cases passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`).

Statements: one warm `me.get` over HTTP, counted at the sockets with `countStatements` (begin, settings and commit of each transaction count too), the second to eighth call of each: (a) on the code of aaffa6cca, before me.ts was edited: 20; (b) after, features off: 20; (c) after, one feature on: 20, and 21 for the one call in 5 s of the whole process that reads the stop. Before counting (a), `git diff --stat aaffa6cca -- packages/server/src/procedures/me.ts packages/server/src/context.ts packages/server/src/middleware` printed nothing. The counting test was temporary and is not in the tree; me.test.ts holds (b) against (c) and counts the reads of the stop, not the number 20, so that another part's statement in `me.get` does not turn it red.

Faults planted in the code one at a time and restored (hash of the diff equal before and after); all 20 went red, the number is the red cases:
- store.ts: the subject given a `userId`: 3; the reset's event without the subject: 3; every module tells the subject: 1.
- me.ts: `features` left whole: 6; the stop asked for every tenant: 1; one part of the stop for all four keys: 3; `ctx.features` changed: 6.
- shell.tsx: the ref set before the comparison: 4; the keys not compared: 3; not sorted: 1; the subject not listened to: 1; another subject listened to: 2; listened to without the layer: 1; the refusal not heard: 1; refusals not joined: 1.
- api.ts: the configuration not dropped for another user: 1; dropped at every `me`: 8; the event for every path: 1; for every path that starts with the letters `personal`: 1; for `NOT_FOUND` alone: 1.

Can the shell read `config` in a loop: no. `config.resolved` is no `personal.*` call, so its own refusal sends no event. A call refused at every start leads to one reading at each start. An answer equal to the one held keeps its identity in TanStack Query, so it draws nothing again. A later step must not send a `personal.*` call because a configuration arrived.

Rule 14: nothing here is generic enough to search a package for. Reused: `useFeedSubject` and `onFeed` of `@erp/runtime`, `emitAppEvent` and `onAppEvent`, `resetQueries` and `invalidateQueries` of TanStack Query (as offline.ts drops another user's configuration), `personalSwitch`, the `feed` of an event.

Outside Owns: `packages/server/src/settings-module/store.ts` and `apps/client/src/api.ts` are not in the spec's list "Owns"; Q47.15 cannot be met without them, and the brief gives both to this step. Nothing else.

For the chain session: the runtime's gap cannot show A's `personal` to B, for no moment. `personal` never enters the runtime: apps/client/src/views/shell.tsx line 229 hands it `config.data.config` alone, and `AppRuntime` and its query client belong to one user (line 228, and `runtimeClient` in apps/client/src/page-data.ts line 41). The gap itself is packages/runtime/src/data/RuntimeDataProvider.tsx line 1290, which empties the cache for another tenant or version and not for another user. What remains is not the runtime's: a tab that A opened learns of B only when the shell reads `me` (shell.tsx line 53): after at most 30 s, with `changes.feed` 300 s. Until then the app's own client holds A's configuration with A's `personal`, as it holds everything of A; at that reading it is dropped before anything is drawn for B. No screen draws `personal` yet. If chain C's repair makes the runtime notice B earlier, the shell should read `me` then too. The device copy is not changed here: device.ts wipes A's profile when `me` names somebody else.

Deviations:
- The shell listens to the subject only while `me` lists a key of the layer, not whenever `changes.feed` is on: an answer that re-reads everything counts as every subject, and workspaces without the layer would then send requests they did not (KUP4: 0 requests more).
- The two older effects (version, stage) and the new comparison are one effect with one ref. TanStack Query does not join readings when there is data: `invalidateQueries` cancels the one under way and calls again. The count of calls in the test proves one reading for three reasons in one answer of `me`. A feed answer that names the subject and also carries another version may still lead to two, since `me` is read in between.
- Refused calls join a reading under way (`cancelRefetch: false`), since a page can send several calls at once.
- For another user the whole configuration is dropped, not `personal` alone, and in `meQuery` itself, before the new `me` is known to anybody.

For TUP1: `me.get` and `config.resolved` can be answered by two processes whose memories of the stop (5 s) or of the features (30 s) differ for a moment. The reading that follows a lost key can then still carry `personal`, and nothing asks again. Whoever draws the layer must show a part only when `me.features` holds its key too. Recorded in docs/DECISIONS.md.

Skipped: none.

Verify: exit 0 in 2632 s
