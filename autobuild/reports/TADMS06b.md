STATUS: DONE

This step holds three small ones of one package, built and reviewed apart and closed with one full run (order 1031, point 2): TADMS06b, TADMS23c, TADMS24a.

# Part TADMS06b

TADMS06b "The extras port, and the tie to the kernel", built in lane 2, left uncommitted. No `save`, no full `pnpm verify`.

Done when (all on the final files):
- `extras.test.ts` (15 tests): twice registered, missing `targetOf`, each member absent, no extras at all, reset outside `APP_ENV=test`, and the member names in `packages/ads-wire-tiktok/src/transactions.ts`, read as text, equal to ours. Passes (command below).
- `look-times.test.ts` (35 tests): `2027-02-30`, `2027-02-29`, `2027-13-01`, `T24:00:00Z` and others throw in `millis` and are NaN in `millisOrNaN`; `2028-02-29` and one, three and six digits after the point are read as before. Passes.
- `rules.test.ts` (9 tests): passes, with the comparison of the platform set, `identity` with `needsIdentity` and `billingBy` `deposit` with `hardLimit` `balance`; a difference is named per platform (there is none).
- `tadm-checks.mjs needs tadk tadh`: ok. `apart`: ok (59 files). `contract`: ok (5 copies).
- `tadm-checks.mjs tests <extras, rules, look-times>`: ok, 3 files, 59 tests.
- Also run: `pnpm test packages/server/test/advertising/managed`: 27 files, 1220 tests passed (no caller of `millis` is affected).
- `autobuild/steps/phases.sh` (`verify.mjs --only typecheck`, `lint`, `check`): each exit 0.
- `tadm-checks.mjs scope TADMS06b`: ok.

Rule 14: nothing searched, this is this product's own port and small glue. Used `WireOperation`, `Page`, `Paged`, `WireRequest`, `AdsPlatform` of `transport/wire-types.ts`, `TransferEntry` of `deposit-match.ts`, `AdsPlatform` and `CAPABILITIES` of `@erp/ads`, and `Date` for the check of a day.

Provides: `extras.ts`: `interface LinkedIdentity { id: string; name: string }`, `interface ManagedExtras` (platform, targetOf?, listTransfers?, transferRoom?, closeAccount?, listTrades?, listLinkedIdentities?), `type ManagedName` (createAccount, findAccounts, requestIdentity, identityState, readBalance, moveBalance, closeAccount, listTransfers, transferRoom, listTrades, listLinkedIdentities), `registerManagedExtras(extras: ManagedExtras): void`, `managedExtrasOf(platform: AdsPlatform): ManagedExtras | null`, `mayUse(platform: AdsPlatform, name: ManagedName): boolean`, `resetManagedExtrasForTests(): void`.

For TADMS09: `mayUse` speaks for the registration only. For `createAccount`, `findAccounts`, `requestIdentity`, `identityState`, `readBalance` it answers true; for `moveBalance` and `closeAccount` it asks `targetOf` alone (the wire, or the extras' `closeAccount`, may carry the operation: the door looks); for the four others it asks the member. An unknown name is false. A `targetOf` that answers null for a built request must still be refused by the door.

Deviations:
- `ManagedName` lists eleven names, not the twelve of TADMS09's brief: the seven of `WireManager` and the five operations of `ManagedExtras` share `closeAccount`, so there are eleven distinct names.
- `listLinkedIdentities` answers `LinkedIdentity`, not `WireIdentity`, as the brief says (TADMS01 checks it against the merged contract file).

Seen, not changed: `CAPABILITIES.google.managed.hardLimit` is `'cap'`, while contract section 6, point 23 says Google has no cap (only with invoicing, TADG2). `PLATFORM_RULES` has no member for a cap and the brief asks to compare the balance only, so no test covers it.

Also changed: packages/server-admin/test/export-delete/ads-lifecycle.test.ts (its customers were due for the hourly automatic deletion before the test opened its own, so a run of that part for every tenant took the one open place; now the deletion is there before the closing is put 40 days back), packages/server-admin/test/cron/parts.test.ts (one of its cron routes ran the real lifecycle tick over the whole shared database, which did just that in the red run; it is turned off there as in the file's other routes)

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS06b: `mayUse` asks only the registration of the platform: `moveBalance` and `closeAccount` need its `targetOf`, the four operations only the extras have need the member, the other names of `WireManager` are allowed; an unknown name is refused.
- TADMS06b: `millis` and `millisOrNaN` read an instant only when the date and time of the text are those it is read as, so 30 February and 24:00 are refused.

Lines for autobuild/FINDINGS.md:
- TADMS06b (full verify, 30 December 2026): `packages/blocks/test/chat/markup.test.ts`, "answer text: linear time > heading lines", was red once in a full run by a ratio of times under load (14.388 against at most 13.788 ms); green alone, not of this track, and changed in main since (the work is counted there, not timed).

# Part TADMS23c

# TADMS23c: Leaving, the order, as rules

Files: `packages/server/src/advertising/managed/leave-rules.ts`, `packages/server/test/advertising/managed/leave-rules.test.ts`. Both new. Nothing committed. Run in lane 3, so there is no `save` and no full verify.

## Done when

1. Every platform from the first step to `left`; each step held up by each condition, false and unknown; each time one minute before and after.
   - `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/leave-rules.test.ts`: exit 0, `Tests  79 passed (79)`, `tadm-checks tests: ok`.
   - Cases: "every platform from the first step to left" (five platforms; LinkedIn also its closing on day 35), "each step is held by each of its conditions, false and unknown", "each time, one minute before and after" (3 days, 10 days of trying, 10 days of removal, 35 days, 1 hour).
2. Called off before and after step (4) and after a failed removal; a campaign that appears in each step: "calling it off", "a campaign that appears meanwhile", same run.
3. `idleCode`, every code alone, two at once gives the first of the order: "idleCode", same run.
4. Attack cases: "the balance could not be read" and "a 0 that was never read", "the figures are complete but for the day of the pause", "... of another account" (older round), "deposit_stuck of another account", same run. No JSON case carries the step id TADMS23c.
5. The plan's commands:
   - `tadm-checks.mjs needs tadh`: exit 0, `ok`.
   - `tadm-checks.mjs apart`: exit 0, `ok`.
   - `tadm-checks.mjs contract`: exit 0, `ok`.
   - `tadm-checks.mjs tests ...leave-rules.test.ts`: exit 0 (item 1).
6. Checks:
   - `autobuild/steps/phases.sh`: typecheck exit 0, check exit 0. Its lint was killed by the kernel for lack of memory (137) while running beside the others.
   - `node tools/verify.mjs --only lint`, run alone on the same files: exit 0.
   - `tadm-checks.mjs scope TADMS23c`: exit 0, `ok`.
   - Extra: `pnpm test packages/server/test/advertising/managed`: 27 files, 1270 tests, all passed.

Rule 14: nothing generic to fetch. Used `localDay` and `isTimeZone` of `@erp/money` for the day of the pause in the account's zone, `millis`, `millisOrNaN`, `DAY_MS`, `HOUR_MS` of `look-times.ts`, `PLATFORM_RULES` and `ListedTaskCode`. No new package.

Deviations:
- Choices where the brief and spec are silent are in the lines for docs/DECISIONS.md below. The reviewer should weigh the second one: at TikTok, after 10 days of trying and with the task put, the leaving goes on although the account is still usable.
- Size: about 830 lines of code and tests, above the aim of 770. Nothing was cut.

Also changed: none

Provides: `packages/server/src/advertising/managed/leave-rules.ts`:
- `nextLeaveStep(facts: LeaveFacts, now: string): LeaveAnswer`, where `LeaveAnswer = { do: LeaveStep; task: ListedTaskCode | null } | { waitFor: LeaveStep; until: string | null }`
- `mayCancel(facts: LeaveFacts): boolean`
- `idleCode(facts: IdleFacts): IdleCode | null`
- types `LeaveStep`, `IdleCode`, `When = { at: string | null } | null`, `LeaveFacts`, `IdleAccount`, `IdleFacts`, `LeaveAnswer`

Notes for TADMS23a and TADMS23b:
- On `{ do: 'remove' }` with `closeSentAt` null, set `close_sent_at` first, also when there is nothing to remove.
- A `task` in an answer: put it, then report `byHandTask: true` for the rest of this leaving, also after staff ended it. A `{ do: 'remove', task: 'close_by_hand' }` can come while nothing can be read.
- `leadsAskedAt` has no column among the request's; the caller has to keep it (job cursor or payload).
- `end` covers the row, the place, the Page and `left`; after it `ended: true`. `{ waitFor: 'end', until: null }` means nothing is left.
- `idleCode`: for a tenant closed by billing, or after `force`, pass those accounts as `closed: true`.

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS23c: every read in `LeaveFacts` names its account and one of another account counts as not known; a balance of 0 counts only when read after the last pause and the last ended deposit and with no deposit open.
- TADMS23c: at TikTok, after 10 days of trying (`close_tried_since`) and with `close_by_hand` put, the leaving goes on as at a platform that staff close, if `getAccount` says the account is still usable (unknown waits); the look at closed accounts closes it on day 30.
- TADMS23c: the 10 days for a campaign that cannot be removed count from `close_sent_at` (there is no other column); one that was never sent a removal is tried before the leaving goes on; after 10 days without a complete read the task is put and the leaving still waits.
- TADMS23c: the table also answers LinkedIn's closing 35 days after the row says `closed`; the job that sends it is TADMS24b's.
- TADMS23c: `idleCode` fails closed (an unknown fact answers its code), and money of an account at a platform without deposits is not `money_out`.

Lines for autobuild/FINDINGS.md: none here; the line stands in the review report.

# Part TADMS24a

# TADMS24a, the look at closed accounts: the rules

Built: `packages/server/src/advertising/managed/watch-rules.ts` (pure) and `packages/server/test/advertising/managed/watch-rules.test.ts` (120 tests). Every command ran in lane 4 on the final files.

## Done when

- Point 24 at its borders, each platform; day 29, 30, 34, 35; grace of a billing-closed tenant: `T` = `tadm-checks tests .../watch-rules.test.ts`: `Test Files 1 passed (1), Tests 120 passed (120)`, `tadm-checks tests: ok`. The 47 and 49 hour clock is `ads_watch_note`'s (packages/db/test/ads-closed-accounts.test.ts covers it); here a failed look at 47 h and 49 h is still `ok` false.
- `a failed reading is never "nothing spent"`: that describe block in the same run: missing, broken off, refused and late give `ok` false; 1,000 seeded orders (fast-check, seed 24, 0.9 s) give `ok` true only when all three readings came whole.
- Microsoft's report over four runs; a cursor older than 24 hours; a campaign switched on between list and figures: in the same run.
- Attack cases: another account's id in each answer (account, campaigns, figures, row level, stop answer, report rows, cap read back); a list and figures that never end stop at `MAX_PAGES` 50, campaigns at `MAX_CAMPAIGNS` 2,000, report polls at `MAX_POLLS` 30. "A slot of an open account cannot be made from the types": `OPEN_ACCOUNT_IS_NO_SLOT` in the source, checked by typecheck (tests are not typechecked), says that neither `AccountRef` nor `RequestRow` is an `AdsWatch`. It does not stop code from writing an `AdsWatch` by hand. No case in `attacks/*.json` names TADMS24a.
- Requests of one quiet account: counted in the test: at most 3, at Microsoft at most 6 (a report ready at the first poll). The exceptions are under Deviations.
- `tadm-checks needs tadh`: ok. `apart`: `59 files read`, ok. `contract`: `5 copies`, ok. `tests ...`: ok.
- `flock .../lock/phases lane.sh run 4 autobuild/steps/phases.sh`: `typecheck: exit 0`, `lint: exit 0`, `check: exit 0`. (An earlier lint run without the lock ended with 137, out of memory: no result.)
- `tadm-checks scope TADMS24a`: ok. `save` not run (lane).
- Planted faults, each caught by the test and taken out again: `ok` without figures; `ok` without the list; 24 h boundary; removal in grace; closing a day early; zone not counted again; cap boundary; no second list; 34 days back; an action sent twice.

Rule 14: nothing generic to search for (platform rules of our own); used what exists: `localDay` and `isTimeZone` of `@erp/money`, `millis`, `instant`, `DAY_MS` of `look-times.ts`, `fast-check`.

Provides: watch-rules.ts (`nothingSeen(now): WatchSeen`; `nextStep(platform, slot, seen, now): WatchStep`; `seenAfter(platform, slot, seen, step, reply, now): WatchSeen`; `judge(platform, slot, seen, now): AdsWatchSeen`; types `WatchStep`, `SentStep`, `WatchSeen`, `WatchReply<T>`, `WatchAnswers`, `WatchAccount`, `WatchFigure`; constants `DAYS_BACK`, `MAX_PAGES`, `MAX_CAMPAIGNS`, `MAX_POLLS`, `CLOSE_AFTER_DAYS`, `OPEN_ACCOUNT_IS_NO_SLOT`)

Deviations:
- A third function `seenAfter` (and `nothingSeen`) beside the two of contract section 7: the rules that judge an answer (another account, unreadable, bounds) must live with `WatchSeen`. TADMS24b calls `nextStep`, sends, `seenAfter`, until `note`, then `judge`. A reply is a `WireAnswer`; not sent, lost or no wire is `{ ok: false, error: null }`.
- Two steps beyond the list of the brief: `wait` (Microsoft, at least 2 minutes between polls) and `note.wrongAccount` (the caller puts `alarm_wrong_account`).
- The order is account, list, stops, figures, cap, closing, so that a slow report delays no stop. When the figures then show spending of today or yesterday and the list had nothing to stop, the campaigns are listed once more (one more request, only on an account that spends).
- More than 3 requests for an account that spends nothing: TikTok from day 31 (its wire takes 30 days a request) and LinkedIn from day 32 (its wire pages by 31 days) make 4; Meta makes 4 on a day it refuses the cap, and set plus read back on the day it takes it. A Microsoft report that is slow adds one request per poll.
- Meta: a cap of the smallest amount with nothing spent counts as holding (the wire writes 1 where 0 would mean "no cap"); otherwise it would be set again every day.
- `closeAccount` is sent only for an account the platform calls usable (not for one that is closed or suspended: the latter when it is usable again), or when an accepted closing is followed by spending on a later day.
- A slot without a zone and without `closedAt` (billing closed, in grace) reads no figures in the look that learns the zone: the closing instant is not in `AdsWatch`; the next look, an hour later, gets `watchFrom` in the zone.
- A cursor older than 24 hours keeps only the days seen and an accepted closing; everything else is null.
- Size: 448 lines of code and 645 of tests, above the aim of 770; no clean cut, finished whole.

Also changed: none

Skipped: none

## For TADMS24b and the reviewer

- `ads_watch_note` makes an account due after an hour only for `running` > 0 or a failed reading. An account that was only capped is due after 20 hours, though the TADMS24b brief says an hour.
- A TikTok account that leaving closed has no `close_ok_at` in its slot unless leaving notes it; being not usable, it is not closed again, so its look ends only when the platform no longer knows it.
- The report's download address stays in `WatchSeen`, so in the platform's cursor; keep it out of logs.
- At Microsoft `sendForSlot` needs the slot's parent; `judge` passes the account answer's `managerId` as `parentExternalId`.

Lines for docs/DECISIONS.md:
- TADMS24a: the look's answers are judged by a third pure function `seenAfter`; steps `wait` and `note.wrongAccount` added, because a plain `WatchSeen` in a cursor needs one place that reads answers.
- TADMS24a: campaigns are listed and stopped before the figures, and listed once more when figures of today or yesterday show spending and nothing was to stop, so that a slow report delays no stop and a campaign switched on meanwhile is seen.
- TADMS24a: Meta's cap of the smallest amount with nothing spent counts as holding.
- TADMS24a: a slot without zone and closing instant reads no figures in the look that learns the zone.

Lines for autobuild/FINDINGS.md: none

Verify: exit 0 in 2678 s (2564 test files, 113193 tests)
