# TADT2: what every step shares

Written by the planning agent on 23 December 2026. When texts disagree: the merged code wins for names, never for a rule of isolation or money; then
section 5 of this file; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. Read only the parts your brief names: `node
autobuild/steps/tadt2-checks.mjs part 1 4 5.7 6` prints sections 1, 4, 6 and point 7 of section 5. Requirements: `node
autobuild/steps/tadt2-checks.mjs req Q41.1574 …`; not the whole spec.

Short names: `ADS` is `packages/server/src/advertising/`; `OWN` is `ADS/platforms/tiktok/`; `TST` is
`packages/server/test/advertising/platforms/tiktok/`; `WT` is `packages/ads-wire-tiktok/`; `T` is `pnpm test
packages/server/test/advertising/platforms/tiktok`; `C` is `node autobuild/steps/tadt2-checks.mjs`; `B` is `node tools/kpi/ads-bindings.mjs --platform
tiktok`; "BC" is TikTok's Business Center. "As merged" behind a name: the name is from a spec or a plan of another track; use the one
`docs/DECISIONS.md`, "TADT2: names that differ from the specs", gives for it. The names of TADS here are those of its briefs at `c96fa22df`
(`TADS-part-a.md`, and section 7 of its contract: which step builds what).

## 1. The gate, and what you run

A full `pnpm verify` takes 1,000 to 1,900 s here, longer than a gate may. So the gate of every step runs the step's own checks, then `node
tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of **one full run that the builder made**
(`autobuild/CHAIN_C.md` difference 8, `autobuild/CHAIN_E.md` difference 12):

- `pg_ctlcluster 16 main start` first. **Once, last**, when every other "Done when" item holds: `mkdir -p .tmp; nohup node
  autobuild/steps/tadt2-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in calls of under ten minutes; never end your turn while it
  runs. It writes `autobuild/reports/<step id>.verify.json` (never edit it) and prints `Verify: exit 0 in <s> s (…)`: copy that to the start of a line
  of your report. A later change of code makes it void.
- A run with a failing test is not `exit 0`. A failing test of this track is mended at its cause. A test this track does not touch: run that file
  alone; when it passes alone, add a line at the end of `autobuild/FINDINGS.md` (id `TADT2-F<n>`, file, test, how many runs, that it passes alone),
  say it in the report, and run `save` again. **A step never closes on a red run.**
- **A full run has the container to itself**: no second test run, builder, reviewer, server or browser beside it.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.
- The long proofs run through `C proof <name>`, which records a run with a hash of all code; on exactly the same code the gate takes the record,
  whichever step made it. Names: KAD2, KAD3, KAD17, KAD22, KAD26 to KAD31, KAD43, K1, K2, K4, K6, and `KAD22-planted`, `KAD26-planted`,
  `KAD28-planted`.
- The repository's typecheck reads `src` only. `C types` runs the type checker over `TST` and our tool: test code here is typed too.

**A reviewer does not run the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it changed code, its report has
one line `Changed after the full run:` that names every changed file by full path.

**For the orchestrator** (this wins over `autobuild/ORCHESTRATOR.md` where they differ):

- **Models.** `models` in the plan ends with opus, so "the strongest model" of a retry is Opus: Fable is never started by a retry. **Attempt 2 and
  every later one of a sonnet step start on Opus at high**, whatever the action prints (section 13 of `autobuild/COORDINATION.md`: a step that failed
  once). Never `max`, never `xhigh`.
- **The two Fable reviews**, TADT2S20 and TADT2S21, stand in the plan as opus, high. **Start attempt 1 of each on Fable at high while the account's
  Fable usage of the week is under 70 %.** Read it from the session's own rate-limit events; when they cannot be read it counts as not under 70 %. Put
  the exact line `Fable usage: <n> %` or `Fable usage: unreadable`, and `Ran on: fable` or `Ran on: opus`, into the agent's prompt; it copies both
  into its report as whole lines, and the gate (`C fable <step id>`) reads them. On Opus you also write the line `| TADT2 | <step id> | <what> | git
  log --oneline --grep '^<step id>' |` at the end of `autobuild/FABLE_OWED.md`. Before each gate of these two steps: `mkdir -p .tmp && cp
  autobuild/reports/<step id>.md .tmp/<step id>.attempt.md`, because a failed gate deletes the report. **Attempt 2 and later run on Opus and mend only
  what the gate named**: the prompt says so and names that copy, whose findings stay as they are, `Ran on:` too, with one more line `Mended by: opus`.
- **No finding: the repair step goes.** The two review steps have the kind `integrate`, so their gate issues nothing after it. When the report says
  `Findings: none`: take `TADT2S20r` (`TADT2S21r`) out of `plan.json`, put `TADT2S20` (`TADT2S21`) where another step names it in `depends_on`, delete
  its brief, run `node autobuild/ab.mjs replan`. Any finding, a SHOULD too: the repair step stays. Without TADT2S21r, TADT2S23 does its measuring of
  KAD30 and sets the capacity row (its brief says how).
- **Your own full runs** (a review step, a pair of section 3): in the background, `mkdir -p .tmp; nohup node autobuild/steps/tadt2-checks.mjs save
  <step id> --report > .tmp/save-<step id>.log 2>&1 &`. Run the gate only when the last line of that log begins with `Verify: exit 0`. No agent works
  meanwhile.
- **Waiting for another track, and every merge of `main`.** The tool issues the next step inside the last gate of the one before, and nothing may be
  merged under an issued step. Steps of the kind `integrate` (TADT2S04, 02, 05, 14, 20, 21) issue nothing after them; before the last gate of any
  other step run `node autobuild/ab.mjs pause "<reason>"` first (the gate works while paused and then prints `paused`; tried on 23 December 2026).
  Then, in this order:
  ```
  node autobuild/ab.mjs pause "waits for <tracks>"      # not again when it is paused already
  node autobuild/ab.mjs replan                          # commits the state; prints `paused`
  git fetch origin main && node autobuild/steps/tadt2-checks.mjs needs <tracks>   # until only "not in this checkout" is left
  git merge --no-edit origin/main && pnpm install --frozen-lockfile && git push
  node autobuild/steps/tadt2-checks.mjs needs <tracks>  # passes now
  node autobuild/ab.mjs resume && node autobuild/ab.mjs next
  ```
  After TADT2S04: waits for `tadm`. After TADT2S02: straight on with TADT2S02b (`next`). After TADT2S02b: waits for `tads tadh tadk tadm tadr`, then section 8, then `next`. `needs` fails for a name that
  another track wrote differently though it is there: correct the word in `NEEDS` of the script before `replan`, never the rule. After each merge `C
  kinds` once 4198 exists.
- **The branches since 24 December 2026**: names now end in `-c` or `-d`; where our texts say `[branch tadk]`, read today's branch. TADH is in `main`
  (PR 184, `60cd040ec`). TADK is in `main` too (`fccd63fb6`). TADS `claude/final-build-tads-e`, TADM `-tadm-e`, TADR `claude/final-build-tadr`, TADI `-tadi-c`, TADC `-tadc-c`: for names and shapes
  only, never merged by us. Questions go to the chain session.
- **At each merge of `main`** (only between two steps; the numbers are the orders):
  - fast-check is 5.0.1: every `fc.assert` is awaited (118).
  - K1 is stricter since PR 184: a new table that names a tenant must be in the fingerprint of `whole.ts` (433).
    Never an untrue exemption (441).
  - A full verify red in `packages/server/test/inbox/ai/kpi.test.ts` with 'missing outcomes': that one file may be held from commit 66ed8d51b, with a
    DECISIONS line, and takes main's side at the next merge; never c54d2b19b. Red only at its p95 line is main's: report "not met on time" (447, 453).
  - The record store of main pages wrongly by `createdAt` or `updatedAt`. Nobody here touches `packages/records/src/store`; a step that pages records by
    a time names the file in its report and takes no such test as proof (448, 450).
  - Time-outs of `packages/records/test/rollup/store-answer.test.ts` or `packages/records/test/owner/stored-totals.test.ts`: exactly those two files
    may be taken from commit 9bd16328a, with a DECISIONS line, while it is not in `main` (516).
  - Orders 675 to 723: no push to a branch with an open pull request before the chain session says "at the head". No `URL.canParse`: `new URL` in a `try`.
    A job we add names what it does in an account that does not pay (`defineJob({ account })`) once that form is in `main`. Lists sorted by a time page
    with microseconds since `f4948a84c`. Known reds of `main` that are not ours: order 723, point 6; run that file once more, weaken nothing.
  - Migration numbers: only `tenant/4198`. Another number: ask the chain session first (442, 446).
  - After PR 211 `$n::jsonb` with JSON text stores an object, and `$n::text::jsonb` stays right; a new `postgres(` call needs the constant of the JSON
    types (432).
  - `autobuild/tracks/part-*.json`: our own side, with `main`'s values of `priority` (384). A test we did not change: `main`'s side.
  - Never merge `claude/fervent-bell-si90zv` (81).
  - A slow verify: `vacuumdb --full --analyze -d erp_test`, while no test runs (31).
  - A red timing test outside this track: tell the chain session, do not change it.
- **TADT2S05 is told to stop** (`STATUS: BLOCKED`) when a behaviour of Q41.1519 is missing. Then tell the chain session the exact need and `pause`; do
  not `block`, which would skip everything after it.

## 2. Free steps and waiting steps

- The title and the line `Mark:` say it. **A free step** (01, 03a, 03b, 04) uses only what `main` had on 23 December 2026 (`3d3529be`), and touches no
  file another track edits: everything it makes in code lies in `TST`. It imports `node:`, `vitest`, files of `TST` and, by relative path,
  `WT/src/index.ts` and `WT/src/wire.ts` (tests may: the import rules do not read test folders, and precedents import `tools/` and `apps/` the same
  way). **It changes no `package.json`, no lock file, no `.dependency-cruiser.cjs`**: TADS edits those three, so the two dependency lines of A1 come
  with TADT2S05. It names no feature key, table or function of another track, and never copies, stubs or guesses one; types that are not in `main` are
  quoted in section 6. The gate runs `free`.
- **A waiting step** names in its title what must be in `origin/main`; the gate runs `needs`. Read the lines "TADT2: names that differ from the specs"
  first. A missing *name* with a small substitute (an export) is added where it belongs and named under `Also changed:`. A missing *behaviour* of the
  claim, the guard, the door or Q41.1519: `STATUS: BLOCKED` with the exact need. Nothing of the claim, the guard or the door is written a second time.

## 3. Two steps at once

**TADT2S01 beside TADT2S03a**, and while 01 is still open 03b and then 04 may go on beside it: neither needs the other, and they own different files.
No other pair: every later step uses the database, or needs the one before. At most two agents at a time.

1. The first step is built in the main checkout as always, but its prompt says "a pair runs". For the second the orchestrator makes a git worktree
   outside the checkout at the current commit (`git worktree add --detach <path>`), runs `pnpm install --frozen-lockfile` in it, and starts the
   builder there with the prompt `ab.mjs` uses, the root replaced by the worktree's path, on the model the plan names, with the same sentence. When
   03b and 04 go on there before 01 is closed, each finished step is first committed in the worktree (locally, never pushed), so that every step keeps
   a diff of its own.
2. **While a pair runs neither builder runs `save`, a KPI or a full verify.** Each leaves its work uncommitted and runs its own test files. The second
   does not touch `docs/DECISIONS.md` or `autobuild/FINDINGS.md`: its lines stand in its report under `Lines for docs/DECISIONS.md:`.
3. When both have ended (or the second is not started again), the orchestrator runs `save <first step> --report` (section 1), then gate, review,
   commit. Then the tool issues the second; start no agent for it.
4. Its diff (`git -C <path> add -A -N .`, then `git -C <path> diff --binary HEAD -- . ':!autobuild/reports'`; for a step committed there, `git -C
   <path> show --binary --format= <commit> -- . ':!autobuild/reports'`) is applied **uncommitted** to the main checkout with `git apply`, its report
   is copied, its lines go to the end of `docs/DECISIONS.md`.
5. With no agent at work, `save <second step> --report`; then gate, review, commit. `git worktree remove --force <path>` at the end. A conflict or a
   red run caused by the join is mended by a builder in the main checkout.

## 4. Rules of the track

- **The repository is public** (order 685). How a fault can be used that is not yet repaired in `main` (sign-in, permissions, isolation, money) stands in
  no pushed brief, report, commit or pull request: only number, area, severity and who repairs it. The steps go to the orchestrator in the final
  message, and into the report once the repair is in `main`.
- **Screens** have tracks of their own now, TADU1 and TADU2: no row goes into `autobuild/UI_DEFERRED.md`. What a screen must show of ours (readiness, a
  live check that is owed, a need, an alarm) stands in the step's report under `For the screens:`.
- **No call to an advertising platform's API, no real credential, nothing that spends or moves money, no deploy, no hosted migration, no screen, no
  browser test, no new permission, feature key or package.** TikTok's documentation may be read:
  `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<number>` gives a page as JSON (tried on 23 December 2026). A page that
  cannot be read is named in the report, and the shape stays `confirmed: false`.
- **Size.** Aim at 770 changed lines of code and tests. More is no failure: finish and write `Size: <code> + <tests>`. JSON of cases and fixtures does
  not count. Only a step that would pass 1,500 lines without them and has a clean cut is reported `STATUS: BLOCKED` with the cut. Table-driven tests
  keep it small. Never cut a rule.
- **Money** is whole minor units with a currency. What limits spending rounds against us. **An instant** is ISO 8601 text in UTC; a day is
  `YYYY-MM-DD` in the account's zone. Every function that decides takes `ctx.now`; nothing in `OWN` reads a clock.
- **Writes** of tenant rows only through `commitChange`, in the place the core already does it. No request while a transaction is open.
- **No `WireError.message` and no text of TikTok** in a log, alarm, need, audit row or notification: codes and our own ids only.
- **An edit in a file of TADS, TADH, TADI** stands behind the platform's name (`'tiktok'`) unless the brief says otherwise, has a case that another
  platform behaves as before, and keeps every line that is there. Other bindings edit the same files; keep theirs.
- `WT/src/wire.ts` never changes. The requests of the plain `createAd` never change by a byte.
- **Cases** (`TST/{order,attacks,errors}/*.json`, TADT2S01). The gate runs `cases --step <step id>`: every case with your id must be called as
  `tiktokCase('<id>')`, that literal form, in a test. Find yours first: `grep -rn '"step": "<step id>"' <TST>`. A case that your step cannot run gets
  a later step whose checks run `cases --step`, with a line in `docs/DECISIONS.md`. A hole you find: add a case with the next free number, before your
  code. Expected results are never changed to fit code; one that is wrong by the spec is corrected, and the report says which and why. The only
  exceptions are names: in TADT2S05 step keys that the merged `defaultStep` names differently, in TADT2S06 the door's code in attack-53 to 56.
- **Use what exists** (builder rules 14 and 15). The report's line `Rule 14:` names what was used or looked for.
- Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; whole runs use TADS's
  `test/advertising/sim/world.ts` (`startWorld`, as merged). A file cleans what it made and counts only its own rows.
- `docs/DECISIONS.md`: one line `- <step id>: …` at the end, under `## Final build, track TADT2` (add the heading once). In `autobuild/` you write
  only your report and `FINDINGS.md`.
- **Isolation, decided. No step loosens it, no merged code excuses it:**
  1. **`/identity/get/` with our Business Center is refused at every tenant's door in every version**: it would list every tenant's TikTok accounts.
     For a managed row the whole path is refused. For a connected row, and in `sendDiscovery`, a request that names the id of `managerOf('tiktok')` is
     refused, also when our BC is the row's own parent; a tenant's list with its own BC passes. (The chain session gave this to TADHS16d; TADT2S06
     builds what the merged door lacks.)
  2. A managed account learns of a TikTok account only through TADM: `sendManager`, a yes or no against the **one** id staff entered.
  3. `identity_authorized_bc_id` stands in a managed account only in the **body** of `POST /open_api/v1.3/smart_plus/ad/create/`, at
     `creative_list[].creative_info`, once for each video (`WT/src/create-ad.ts` writes it so), each equal to the row's `parentExternalId`, with the
     identity vouched for (`objects`).
  4. Every test that runs requests through the door runs **both** `checkAccount` and `staysInAccount`. Every request of a managed account carries
     `objects`, an empty list when it names nothing. `transport/reach.ts` is a closed list of what a managed account may ask: a path that is not in it
     is refused, and only TADT2S06 adds one.
  5. A budget that cannot be read is null. An upper bound is given only where TikTok publishes one and the setting can be read. Never "the rest of the
     account's limit".

## 5. Settled by the plan: where the spec, the code and the other plans disagree

1. **A missing strategy** (Q41.1576, 4: "`budget_auto_adjust_strategy` missing: null"). On the Smart+ path the code (`WT/src/objects.ts`, `budgetOf`)
   says so already. TikTok's ordinary path has no such field, and today the wire gives every daily budget there as known. **Right is: known only for
   `campaign_automation_type` `MANUAL`.** A row of the older Smart+ (`SMART_PLUS`, which may raise its budget itself; only `/campaign/spc/get/` shows
   it), of a new word or of no type has `dailyMinor` null, campaigns and ad groups alike. Read without this limit, the sentence of the spec would make
   every campaign a person made by hand unknown.
2. **The bound of a budget that raises itself** is given only for what TikTok's page 1843312852800706 describes (read again on 23 December 2026):
   `AUTO_BUDGET_INCREASE` with mode `BUDGET_MODE_DYNAMIC_DAILY_BUDGET`; `SCALE_BUDGET` with mode `BUDGET_MODE_DAY` and a readable `increase_budget`.
   Still null: another mode; `scheduled_budget` not 0; `current_budget` or `scale_budget_setting` beside `UNSET`, beside no strategy or beside the
   other strategy.
3. **"A bound above the mirror's budget fails the check before a start"** holds only until the next structure read, which writes the bound into the
   mirror. That is safe: the guard then counts the bound. Do not build a comparison with the plan's first budget: it would refuse every campaign whose
   budget was raised rightly.
4. **`setBudget` on a campaign whose budget raises itself** must not be sent. The mirror holds the bound: base 100.00, bound 619.18; a change to
   200.00 is then "below the lowest", the guard takes it for lowering (`raises` in `packages/ads/src/guard.ts` [branch tadk]), it passes even under a
   stop, and TikTok, which keeps the strategy, could spend up to 1,238.00 a day. So `set_budget` has a first read, `check_budget`:
   `tiktokAds.readFixedBudget`, beside the wire (TADT2S02): the request of `getObject` for one campaign, `{ dailyMinor }` only when the strategy is
   stated as `UNSET`, else null. On null `nextStep` gives `refuse('budget_raises_itself')` and nothing is sent. For a change that lowers in the
   kernel's sense the core then pauses the campaign (TADSS10c, `pauseInstead`), which is right: nobody knows what it may spend. If TikTok never sends
   the word, no budget can be changed: the money point `budget_known`. The read is asked in every run (`doneFor`).
5. **`<n>` in `upload_video:<n>_t<k>`, `upload_image:<n>_t<k>`, `video_state:<n>`** is a position, and Q41.1519 point 9 forbids positions. It is the
   position in the media list of the action itself, which never changes between two runs; so it stays. No other key has a position.
6. **30 days for a portfolio** (Q41.1573, 3): `nextStep` is pure and `facts.assets` has no date. So the age is judged where the facts are read
   (`core/assets.ts`, TADT2S07): a row of kind `call_to_action` older than 30 days is not given.
7. **The role of `identity_authorized_bc_id`.** At TADH's `783d0a829` it is an `identity`; TADMS07b keeps that and lets it pass in the body when
   `objects` holds the BC's id. `namedAs` gives the bare TikTok id only (Q41.1578, 3), so such an ad would be `other_object`. Q41.1579 is right: role
   `manager`. TADM's row of `sendManager` and its samples must still pass after the change; TADT2S06 runs them. The door in `main`
   (`60cd040ec`) has the role `manager`, the opening for the ad create and the refusal of our BC (`autobuild/steps/TADT2S06.door.md`): that is checked
   and not built again.
8. **TADM's extras are five operations and `targetOf`**: `listTransfers`, `transferRoom`, `closeAccount`, `listTrades` and `listLinkedIdentities`
   (TADMS07), the last of which Q41.1576 point 1 leaves out. `raising.ts` lists it as `read`.
9. **Names in `raising.ts`**: an operation of the wire by its name; `manager.<name>`; `tiktokAds.<name>`; `managedExtras.<name>`. `setStatus` has one
   entry per status.
10. **KAD22** goes into `tools/kpi/ads-bindings/kad22.mjs`, a file of its own (TADR Q41.2205: "a KPI registers by a file"), not into
    `ads-bindings.mjs`.
11. **The cases of the order** lie in `TST/order/`, not in `test/fixtures/tiktok/order/` (Q41.1574 names the one, the outline the other).
12. **A campaign without a budget of its own** (`BUDGET_MODE_INFINITE`; the budget stands on its ad groups; only made by hand). The wire gives null
    for it, and TADS then takes it for unknown (guard, need `budget_unknown`, alarm). TADT2S11a gives the sum of its ad groups, at TikTok, only when
    **all** of this holds: `ours` is false; at least one ad group is not removed; each of those has a known `dailyMinor`; the list of ad groups of the
    same structure reading is complete, and no ad group row is older than the campaign's row. Else null. A campaign whose budget raises itself keeps
    its budget on the campaign, so its ad groups have none and the sum never hides it.
13. **Pausing by `/smart_plus/…`** works for Smart+ campaigns. A campaign a person made by hand is never started or paused by us (the wire's
    `getObject` answers null for it). TADT2S05 checks that no job of TADS sends `setStatus` for one that is not `ours`.
14. **False unlisted spending.** TikTok's page says that figures of stopped ads may not always come, and `campaign` may lack what a removed campaign
    spent while `account` has it. The guard's item stays strict: the whole difference counts. **Only the stop of a managed account** takes off what we
    know: the figure that was stored for a campaign of ours and that day **before** `completeRead` set it to 0 for being missing, kept with the first
    reading of the difference. A stranger's spending beside it still stops the account. The place that keeps it: `tenant.ads_accounts.unlisted jsonb`,
    null by default, added by our 4198 (TADT2S07), unless TADT2S05 finds one in the merged tables.
15. **The kinds of `ads_assets`.** The migrator runs files by number, so on a fresh database the last list decides. `C kinds` compares it with every
    other list; it runs in 07 and again after each merge of `main`.
16. **TADS's, for every platform** (its briefs at `c96fa22df`): `created_twice` (TADSS14b), the pause of a create that came out different and nothing
    made under it (TADSS17b), stops read again before raising steps (TADSS16b), the mirror from `keep().object`, `pauseCampaign` for one campaign
    (TADSS15b), `unknown_budget` that waits (TADSS15c), the need `budget_unknown` and the alarm `budget_unreadable` (TADSS14b). **The pause after a
    failed check before a start** is TADSS16b's too: the binding says `pauseAfterFailedCheck: true` (TADT2S10) and edits nothing in
    `changes/record.ts`. `tieConversion` is not TikTok's.
17. **Steps.** The spec has 23. TADT2S03 and S11 are cut in two (03a, 03b; 11a, 11b) for size: frame and reading apart from changing, and unknown
    budgets apart from unlisted spending, each with a check of its own. The reviews 20 and 21 have a repair step each (20r, 21r): Fable builds
    nothing, a finding on isolation or money is mended by one agent and read by another, and the money review must see the isolation repairs. TADT2S22
    (documents) is part of 23, so that the last full run is made on what is delivered. 13 stands before 12 and 14, because they need the manager's
    side of the speaker.
18. **"A failed check"** is a read that answered and whose `expect` said no; `getObject` that answers null is one. A read that was lost, `rate` or
    `transient` is none: nothing is started, nothing is paused, it is asked again.
19. **`unheard.json`** (Q41.1504, one file). Until TADR is there each part of the speaker has its own `unheard`; TADT2S05 writes the one file from
    them.
20. **`tiktokAds` has a fourth operation**, `readFixedBudget` (point 4), which Q41.1572 lacks. `raising.ts`: `read`.
21. **"One lead region left out"** is a planted fault of KAD26 in B4 of the spec. It needs the reading of leads, so it is planted in TADT2S16, when
    `advertising/leads/` exists, and not in KAD26.
22. **`startTiktok` does one more thing** than Q41.1582 point 1 says: it registers the provider of the need `unseen_spending` (one line, TADT2S11b).
23. **What the stand-in of TikTok can say** (reviews of TADT2S03a and S04). TikTok has one status word for an object. So a **paused** object that is
    approved reads back with review `unknown`: a comparison with the platform's truth expects exactly that, for a paused object only. A campaign with
    review `limited` makes the speaker throw, because TikTok has no word for it: no world gives a campaign that review; ad groups and ads may have it.
    The parts keep tasks, events and counts: each simulated platform gets a speaker of its own, made from `newParts()`, never from `PARTS`.
24. **The lead file** (chain session, 24 December 2026) replaces Q41.1579 point 4: `[form]` for the request that makes the task, `[form, task]` for the
    file; `owned` knows a task only from the reader's own state, for the same tenant, account and form; never `[]`. TADI and TADS build it, TADT2S16
    only attacks it.
25. **A wrong pair of currency and digits is refused** (orders 477, 494, 502 and 508 of the board; one rule for all five wires). A context whose
    `currencyDigits` differs from our digits of its `currency`, or whose currency is unknown, is refused before anything is sent and is never read
    as an amount. The wire in `main` does not do this yet (money, severity high while a deposit or a
    budget goes live; repaired by TADT2S02).
    TADT2S02 repairs it. **The wire imports nothing of ours**, `@erp/money` neither: our digits stand as data inside the wire, a copy of
    `CURRENCY_CODES` with `DIGITS_NOT_TWO` of `packages/money/src/currencies.ts`, and a test in `packages/server/test` compares the two both ways:
    same codes, same digits. **Not plain ISO 4217**: our minor units are counted with that table (HUF, IDR, COP, PKR, ALL: 0 where ISO has 2; IQD: 0 where
    ISO has 3), and ISO digits would refuse the right pair. TikTok's own table in `vendor/currency.json` stays: it says how fine an amount
    TikTok takes, not how we count.
26. **Tax** (order 502). Our binding treats tax as outside what is spent, and reads the balance's part `tax` and `tax_amount` where the wire gives them.
    In the managed way the advertiser is our company, so the tax follows our address. Who bears it, and whether a tenant's limit counts it, is asked of
    TADM and TADY. TADT2S13 ends `STATUS: BLOCKED` when the funds hold nothing back for it.
    Default until the owner answers (orders 513, 515 and 517): prepaid money bears no surcharge and no platform tax. They are our cost; TADY books what
    prepaid money does not cover as `absorbed`, never as a debt of the customer.
27. **A managed campaign names places in the United States only**, until TADS holds a table of rates (orders 513, 515, 517 and 529). **The rule stands
    once, in TADR's shared ground**: `platforms/managed-places.ts` wraps the `nextStep` of every binding and refuses with `place_not_allowed`. We build
    no check of our own. We supply only **`isUsPlace({ id, label })`** for TikTok, pure. `label` is TikTok's own stored answer for that
    id, never a text of the plan; true only when its last word, TikTok's `region_code`, is exactly `US` (`…, US)`; TADS stores it, `placeFound`). A radius is always false: TikTok has none. No
    country, a territory (`PR`), small letters, two codes, an unreadable label: false. TADT2S09 builds it; TADT2S13 proves the whole with the money.
    The names are planned, not merged: TADT2S05 checks them.
28. **What the spend guard asks of us** (TADK, `autobuild/archive/TADK/reports/TADKS19.md`, "Ready message"). Point 8 names TADT2: amounts in HUF,
    IDR and TWD. TikTok takes no decimals there; TWD has 2 digits with us, so an amount with cents is refused by the wire and never rounded. TADS asks
    `watchSpend` once more with the raise in `inFlight` before it sends one; a change leaves within 60 minutes of its verdict (TADS
    takes 55) or is judged anew, and our waits (a video, an approval) can be longer: the raising step is judged after the wait, not before it. Over a limit even a cut can be
    refused; then the campaign is paused.
29. **Spending by country** (order 529): `tiktokAds.readSpendByCountry` (TADT2S02b), a read beside the wire. It is on the same path as the figures.
    TADT2S06 looks whether `transport/reach.ts` lets it through for a managed row, adds what is missing with an attack test, and TADT2S08 lists it as
    `read`. TikTok calls the value the audience's country and does not say that the ad was shown there, so nobody may take it as proof of that:
    `known` is false in every row until the live check TADT2-8 (order 534).
30. **TADR's shapes as planned on 25 December 2026** (its `PLAN_NOTES.md`, "Asks of the bindings"; all nine of ours are taken; nothing is built on them
    before TADR is in `main`, and where they differ from section 6 or a brief, they win):
    - The entry of the list in `platforms/index.ts` is `{ binding, live, raising, isUsPlace, start?, hardLimit? }`. A binding never calls
      `registerAdsBinding`. `hardLimit?(): boolean` counts in `bindingReadiness` only together with what staff set.
    - Tests hand over a `kit.ts` with `entry`, `makeSpeaker(look, traits)` (a new speaker for every world), `operations` (those beside the wire as
      `tiktokAds.<name>`), `sameRequest` (our twins), `speakerFor(fixture)` (our `recorded`), `faults`. `runWith(kit, world)`.
    - `hear(request, { asPage, now })`; an absent member of `Heard.input` is unknown, never null.
    - The lists `unheard`, `changed`, `alike`, `lost` take paths with `.` and `[]`, and `<operation>/<file>.json` for one fixture. A CSV answer goes
      through `csvForm`; `formOf` of the platform unpacks the archive. Our look at `shortPages` and `seen()` stays ours.
    - KAD22: `tools/kpi/ads-bindings/kad22.mjs` with `id`, `platforms: ['tiktok']`, `faults`. Readings are named `<KPI>:tiktok`.
    - Creating an ad or keywords is asked for its places too; what lowers is the kernel's word.
31. **TADS's names as planned on 25 December 2026** (its `PLAN_REVIEW.md` at 15614b35d, "Asked by the bindings and the screens" and "For the waiting
    tracks"; nothing is built on them before TADS is in `main`; there they win over section 6):
    - `facts.account.origin` (managed or connected, for every kind of change); `facts.places` (every ad group; null: nobody can say);
      `facts.foundPlaces[id].label`; `facts.effect`, from `spendEffect` of `@erp/ads`: `lowers`, `raises`, `neither`; null is strict.
    - Two more members of our binding: **`placeFound`**, pure, reads TikTok's own country out of the one answer that found a place (the last word of
      the label); **`countrySpend`** `{ days: 30, wire: { read: tiktokAds.readSpendByCountry } }`. TADT2S08 sets both. TADS splits and prices.
    - `registerAdsBinding` refuses a binding that TADR's list did not wrap. `fineWhen: ['transient']` never stands on a step that sets a status, a
      budget or an end day. `objectIds` are `{ kind, id }`; a portfolio has the kind `call_to_action`, the kind of 4198
      (TADSS07b, 10d). A prepaid balance older than 60 minutes or not known: nothing starts or is raised at TikTok, pauses always leave (a port that
      TADM fills). `core/refuse.ts` has `refuse`; `core/owned.ts` and `core/lead-task-port.ts` answer for objects and lead tasks.

## 6. Names and shapes

Quoted from TADR's part (Q41.1503); not in `main` on 23 December 2026. `TST/speaker-types.ts` holds them until TADT2S05.

```ts
import type { AdsPlatform, WireRequest, WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };
export interface Heard {
  /** A name of `AdsWire.operations`, `manager.<name>`, or an extra of the binding. */
  operation: string;
  accountId: string | null;
  managerId: string | null;
  /** The Page whose token the request carries (Meta), else null. */
  asPage: string | null;
  objectIds: readonly string[];
  /** The input as `wire.ts` types it, read back from the request alone. */
  input: Json;
}
export interface Speaker {
  platform: AdsPlatform;
  /** Throws for a request the platform would refuse as malformed. */
  hear(request: WireRequest, at: { asPage: string | null }): Heard;
  /** The platform's own form of what happened. `value` is the operation's output type. */
  say(heard: Heard, result: { ok: true; value: Json } | { ok: false; code: string }): WireResponse;
}
```

**The order of requests** (Q41.1574; `defaultStep`'s own keys win where they differ, section 4 "Cases"):

| Change | Step key | Operation | `after` | Raises |
| --- | --- | --- | --- | --- |
| `create_campaign` | as `defaultStep` | `findTargets` per missing place or interest; `createCampaign`, `paused` | `repeat`; `marker` | no |
| `create_ad_group` | as `defaultStep` | `findTargets`, `createAdGroup` | `repeat`; `marker` | no |
| `create_ad` | `upload_video:<n>_t<k>` | `uploadVideo` per missing video | `repeat` | no |
| | `upload_image:<n>_t<k>` | `uploadImage` per missing cover | `repeat` | no |
| | `video_state:<n>` | `videoState`, `waitWhen` until `ready` | `repeat` | no |
| | `words` | `tiktokAds.recommendCallToAction`, only without a kept portfolio | `repeat` | no |
| | `portfolio` | `tiktokAds.createCallToAction`, only after `words` | `repeat` | no |
| | `ad` | `tiktokAds.createAdWithCallToAction`, `cost` 2 | `marker` | no |
| `set_status` `active` (campaign) | `check_campaign`, `check_ad_group:<our id>`, `status` | `getObject` …, `setStatus` | `repeat`; `value` | `status`, last |
| `set_status` `paused`, `removed` | `status` | `setStatus`, no read before it | `repeat` | no |
| `set_budget` | `check_budget`, `budget` | `tiktokAds.readFixedBudget` (null: `refuse('budget_raises_itself')`); `setBudget`, kind `campaign`, `confirm` | `repeat`; `value` | `budget` up: yes, last |
| `set_end_day` | `end_day:<our id of the ad group>` | `setEndDay`, one ad group each | `value` | later: yes |
| `set_bid` | `bid` | `setBid`, kind `ad_group`, the ad group with the lowest id | `repeat` | no |
| `set_account_cap`, `create_keywords`, `add_negative_keywords`, `create_lead_form` | – | `refuse('not_supported')` | – | – |

## 7. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …` (section 1; not while a pair
runs and not by a review step); `Rule 14:`; `Size:`; `Deviations:`; `Also changed:`; `Provides:` (exported names with their signatures, for the next
builders); `Skipped:`. **A label and its answer stand on the same line**; write "none" where there is nothing.

## 8. The table of names, before TADT2S05

When everything TADT2S05 needs is merged in and before `next` issues it, the orchestrator starts one agent on **Sonnet at medium** with this prompt,
then commits its file (`git add autobuild/steps/TADT2S05.names.md && git commit -m "TADT2: table of names" && git push`, with the trailer of
`plan.json`):

```text
You compare names and judge nothing. The repository root is `<root>`. Write `autobuild/steps/TADT2S05.names.md` and change no other file. For each
name below find where the merged code has it (`git grep -n`), and write one line of a table: `| name in our specs | same / other name / not found
| the name in the code, with its signature on one line | file:line |`. "Same" only when the exported word is the same. When a name is not found,
look for the thing by what it does and write what you found with a question mark; never say that a behaviour is there or missing.
The names: every row of table A1 and every member of the block `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts` in `autobuild/SPEC.md` (from
"### A1." to "### A2."), every member added in Q41.1519 of the same file; `refuse`, `AdsRefusal`, `isRaising`, `assertOrder`, `doneFor`,
`checkStep`, `sourcesOf`, `pauseCampaign`, `stopIn`, `endSystemStop`, `budgetNeeds`, `changeNeeds`, `registerNeeds`, `perObjectRate`,
`campaignEndDay`, `buildGuardInput`, `completeRead`, `storePage`, `assetKey`, `setIdentity`, `askManager`, `registerManagedExtras`,
`managedExtras`, `setAdsAlarm`; the step keys of `defaultStep` for `create_campaign` and `create_ad_group`; the kinds of `tenant.ads_assets` and
the file that lists them last; the columns of `tenant.ads_accounts` and `tenant.ads_reads`; TADM's task `smart_plus`, the function that ends a
task, the marker's form; `checkAccount`, `staysInAccount`, `MANAGER_CALLS`, `DISCOVERY_SHARED`, `managerOf`, and the lines of TikTok in
`transport/{accounts,reach,index,discovery}.ts`; `runWith`, `Heard`, `Speaker`, `checkSpeaker` or the like, the runner of the shared cases, the
form of a KPI file in `tools/kpi/ads-bindings/`, the entry type of the list in `platforms/index.ts`, `bindingReadiness`, `moneyFactsHold`, the
frame `tools/ads/live/run.mjs`; `startWorld`, `startManagerSim`, the traits of the simulated TikTok. Say at the top the commit of `origin/main`
you read. No other text.
```
