# TUP5S05a · An open browser follows: me.get, the settings' feed subject, the shell

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S05a`, which holds your full run to the source tree as it is, and `... reviewed TUP5S05a`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S05a >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S05a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S05a-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S05a`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

When a part is switched off by staff, by the tenant or by its feature, an open browser reads the configuration again soon, without a reload: after the stop within 75 s, with the change feed within 345 s, at once after a refused call.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.15, KUP8; docs/design/part-47.md section 8, last paragraph
- apps/client/src/views/shell.tsx lines 38 to 115; apps/client/src/api.ts lines 18 to 60 and 118 to 150; packages/runtime/src/data/feed.ts lines 60 to 108 (`useFeedSubject`)
- apps/client/test/shell-feed.test.tsx (the whole pattern: fake API, fake timers), apps/client/test/api-limits.test.ts (an interceptor under test)
- packages/server/src/procedures/me.ts (`buildMe`, also used by packages/server/src/procedures/device.ts), packages/server/src/settings-module/store.ts lines 117 to 275, packages/server/src/personal/switch.ts and settings.ts
- packages/db/src/contract.ts lines 1015 to 1035 (`feed` of an event)

## Owns

- packages/server/src/procedures/me.ts; packages/server/src/settings-module/store.ts (the two event lines); packages/server/test/personal/me.test.ts, packages/server/test/personal/settings-feed.test.ts (new)
- apps/client/src/views/shell.tsx, apps/client/src/api.ts; apps/client/test/shell-personal.test.tsx, apps/client/test/api-personal.test.ts (new); docs/DECISIONS.md (`- TUP5S05a:` lines)

store.ts and api.ts are not in the spec's list "Owns"; Q47.15 cannot be met without them. Name both in the report.

## Do not change

The `protect` list: no browser test (the suite is at its limit; all of this is proven with component and unit tests). `ME_POLL_MS`, `FEED_ME_POLL_MS` and every other timer stay.

## Interfaces

The spec (Q47.15): "`shell.tsx` reads `config` anew only on a new `permissionsVersion` or billing stage. It also does so on the feed subject `personal`, when a `personal.*` key in `me.features` changes, and when a `personal.*` call is refused. A change of the module's settings writes the subject `personal` for every member. The features `me.get`
answers leave out the `personal.*` keys that the stop switches off (the switch is kept in memory: no statement), so that a browser notices the stop at its next reading of `me`: 30 s, with `changes.feed` 300 s."

- **me.ts**: the four keys leave `features` in the answer when `personalSwitch()` says off; everything else of the answer, `permissionsVersion` too, is unchanged. The switch is asked only when the tenant has one of the four keys, so for all others `me.get` is exactly as before. The reader of TUP5S03 reads the database at most once in 5 s for the whole
  process and never throws: that one read is what "no statement" can mean; it is awaited (no promise nobody waits for).
  `Statements:` in the report: the statements of one warm `me.get` (packages/server/test/support/statements.ts) (a) on the code before the track, 640ee88df: count it before you edit me.ts, when `git diff --stat 640ee88df -- packages/server/src/procedures/me.ts packages/server/src/context.ts packages/server/src/middleware` prints nothing; (b) after, features off: the same number; (c) after, one feature on: at most one more in 5 s for the whole process. TUP5S08a holds (a) as a constant. `ctx.features`, which decides what procedures exist, is not touched. `device.open` answers through the same `buildMe`.
- **store.ts**: the event `settings.module.changed` carries `feed: { subject: 'personal' }` when the module is `personal`, in `setTenantValue` and in `resetTenantValue`, and nothing new for other modules. No `userId`: every member. A small map from module to subject, so that the next module adds a line. store.ts must not import code of the personal folder but
  `PERSONAL_MODULE` of its declaration file.
- **shell.tsx**: `useFeedSubject('personal', …)` while `changes.feed` is on; a ref on the sorted `personal.*` keys of `me.data.features`, in the form of `seenVersion`; `onAppEvent('personal-refused', …)`. Each invalidates `configQuery().queryKey`. An answer that names several reasons at once leads to one reading (TanStack Query joins them; prove it by the count of calls).
- **api.ts**: a new `AppEventName` `'personal-refused'`, sent by the interceptor when a call whose path starts with `personal` ends with `NOT_FOUND` or `FORBIDDEN`. The interceptor's options hold `path` (check the type in `@orpc/client`). `config.resolved` is no such call, so no loop is possible. `NOT_FOUND` also means a thing that is gone; reading the
  configuration again is right then too.
- Without the feed a changed setting shows at the next start or refused call: that is the spec's target, not a gap.

**Tests.** Every file that calls `usePersonalSwitch` has a top-level `afterEach(() => usePersonalSwitch(null))`. me.test.ts titles start `me personal` (each key taken out by the stop, through `usePersonalSwitch`; other keys stay; a tenant without the four keys: the same statements as before; `device.open` too; the reader failing). settings-feed.test.ts titles `settings feed` (set, reset, another module, a write of the same value sends nothing, no user in the row).
shell-personal.test.tsx titles `shell personal`: the stop without the feed within 75 s of fake time and with the feed within 345 s, a feature taken away, the subject, a refused call at once, no extra `config.resolved` in 10 minutes without a cause, another module's subject does nothing. api-personal.test.ts titles `personal refused`.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases apps/client/test/shell-personal.test.tsx 'shell personal=7'` and `... cases apps/client/test/api-personal.test.ts 'personal refused=4'` pass
- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/me.test.ts 'me personal=5'` and `... cases packages/server/test/personal/settings-feed.test.ts 'settings feed=5'` pass
- `pnpm test apps/client/test packages/server/test/settings-module packages/server/test/shell packages/server/test/device packages/server/test/feed` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `Outside Owns:`, `Statements:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S05a` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: the feed subject given a `userId`; the reset's event without the subject; `me.features` left whole under the stop; the ref on the keys set before the comparison; the interceptor sending the event for every path. Follow `buildMe` and `setTenantValue` to all callers. Can the shell read `config` in a loop, for instance when a `personal.*` call is
refused at every start?

## Out of scope

- The answer itself (TUP5S05), the screen that shows a layer (TUP1), `accessDigest`, any poll interval.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`main` changed packages/server/src/context.ts and the loader since 640ee88df: wherever this brief compares with 640ee88df, compare with aaffa6cca and count the baseline of `Statements:` on aaffa6cca's `me.get`, before your first change.

Two users of one browser (chain session, the keeper's order 387; not a word of it is repaired here): `main`'s runtime keeps user A's cache for a moment after user B of the same workspace and the same role signs in in a second tab, because its cache keys hold no user. That repair is chain C's (packages/runtime): do not make it. But whatever THIS step keeps in the client (a store, a map of a module, sessionStorage, localStorage, a remembered `config`, `personal` or `me.features`) is keyed by the user id of `me.get`, or dropped when that id changes. A test: the shell holds A's `personal`, `me.get` then answers B: nothing of A's `personal` is drawn or kept, and `config` is read anew. The report has a line `For the chain session:` that says whether the runtime's gap can show A's `personal` to B until chain C's repair is in `main`, how long, and which file and line decide it. The reviewer plants the fault (the remembered value not dropped) and sees the test go red.
