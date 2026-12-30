# Part TADMS06b

# TADMS06b · Review

No changes needed.

No code or test was changed. No frozen contract file changed, nothing was copied, no package was added.

## The question of the brief

Can a money operation be reached for a platform that cannot say whose account a request names? Not where `mayUse` is asked: `moveBalance` and
`closeAccount` are false without extras and with extras that lack `targetOf`, also when the extras have a `closeAccount` of their own. Nothing
calls the port yet. What it cannot enforce: `managedExtrasOf(platform)?.closeAccount` still hands out the operation when `targetOf` is
missing, as the interface wants it. TADMS09's door must therefore ask `mayUse` first and also refuse when `targetOf(request)` is null.

## Found, not changed

1. **Medium, for a later step (TADMS09, TADMS24a or LinkedIn's binding).** Contract section 6, point 24 closes an account at LinkedIn with the
   wire's `closeAccount` on day 35. By this brief that is `not_available` until LinkedIn registers extras with a `targetOf`. I found no step or
   spec that does: `autobuild/SPEC.md` and TADT2 name TikTok only, and TADL2's spec does not name `closeAccount` or `ManagedExtras` beyond the
   table of names. The code follows its brief. Without that registration LinkedIn's last net never works.
2. **Low, for TADMS09.** `mayUse('amazon', 'createAccount')` is true, as for each of the five names that need no registration. The door has to
   look whether the wire has a manager and the operation; the comment of `mayUse` says that the wire is not looked at.
3. **Low, known to the builder.** The kernel gives Google `hardLimit: 'cap'`; contract section 6, point 23 says that Google has none without
   invoicing. The brief compares the balance only, so no test names it. Nobody may read that value as "capped".

## The builder's deviations

- **Eleven names, not twelve:** right. The seven of `WireManager` and the five operations of `ManagedExtras` share `closeAccount`. TADMS09's
  brief says twelve; its closed list has eleven distinct names, and it must say which `closeAccount` goes when both exist.
- **`LinkedIdentity` instead of `WireIdentity`:** as the brief says. The wire's `managedExtras` can be passed to `registerManagedExtras` by its
  type (tried with a scratch file, removed again).

## Planted faults

Thirteen in the three source files, one at a time, each against the three test files. Twelve were caught:

- `extras.ts`: `moveBalance` needs nothing; `closeAccount` asks its member and not `targetOf`; a second registration passes; the reset works
  outside `APP_ENV=test`; an unknown name passes; `listTrades` needs nothing; `listLinkedIdentities` asks `targetOf`; a member taken out of the type.
- `look-times.ts`: no check of the day; the whole text compared (would refuse one, three or six digits).
- `rules.ts`: TikTok's `identity` `none`; TikTok's `billingBy` `staff`.

The thirteenth, comparing only the day and not the time, passes, because it changes nothing: 24:00:00 is the only time that `Date.parse` rolls
over, and it moves the day too. A fourteenth, a platform renamed in `PLATFORM_RULES`, was given to the compiler: error TS2561.
All were taken out: the checksums of the three files equal those from before, and `git status` shows only the step's files.

## Callers

`millis`, `millisOrNaN` and `instant` are used in deposit-gap, deposit-loss, deposit-match, page-proof-rules, identity-rules, identity-store,
choose-rules, request, details and tasks. With `millis` and `instant` a day that does not exist now throws. `millisOrNaN` is used in deposit-loss
only, and NaN falls on the strict side there: `lossToReverse` counts such a loss as blind, `leftMinor` answers "at most". TikTok's wire
refuses a day that does not exist too (`readInstant`).

Lines for docs/DECISIONS.md: none besides the builder's two.

Lines for autobuild/FINDINGS.md (the orchestrator gives the number):
- TADMS06b (open; for TADMS09, TADMS24a or LinkedIn's binding): `closeAccount` is `not_available` for a platform that registered no `targetOf`, and no step or spec found registers one for LinkedIn, whose account contract section 6, point 24 closes on day 35. Before TADMS24a: name who registers it, or how else the account of LinkedIn's request is proven.

Ran:
- `tadm-checks.mjs needs tadk tadh`, `apart` (59 files), `contract` (5 copies): exit 0
- `tadm-checks.mjs tests` with extras, rules and look-times: exit 0, 3 files, 59 tests
- `autobuild/steps/phases.sh`: typecheck, lint and check each exit 0 (before the order to run it in one lane at a time; nothing was killed)
- `tadm-checks.mjs scope TADMS06b`: exit 0 (before this report was written)
- `pnpm test packages/server/test/advertising/managed`: exit 0, 27 files, 1220 tests
- the planted faults and the two scratch compiles above
- not run: `save` and the full `pnpm verify` (lane rule)

Read:
- the brief, the builder's report, the whole diff and both new files; contract sections 1 to 4, section 6 points 14, 22 to 24, 26 to 29 (in
  part), section 7 (rules, extras, deposit-match), section 8; Q41.1203, Q41.1206, Q41.1210, Q41.1211
- `transport/wire-types.ts`; `CAPABILITIES`; in TikTok's wire the types and `targetOf` of `transactions.ts`, `readInstant` of `days.ts`, and
  `WireManager` and `WireIdentity` of `wire.ts`; `closeAccount` of LinkedIn's wire
- `deposit-loss.ts` in part; the other callers by a search for the three functions
- the brief of TADMS09; TADMS23a, TADMS24a and the specs of TADT2, TADL2, TADG2, TADF2 and TADB2 by search

# Part TADMS23c

# TADMS23c · Review

Verdict: the order and the times are right. Two faults were found and mended, each with a test; one weak test and three comments were mended too.
Leaving may go on at TikTok after 10 days of failed closing (see "The TikTok question").

Changed (nothing else; no frozen contract file, nothing copied, no package):
- `packages/server/src/advertising/managed/leave-rules.ts`
- `packages/server/test/advertising/managed/leave-rules.test.ts`

## Found and mended

1. **MUST: a TikTok account that is only suspended or in review reached `left` without a closing ever being sent.** `usable: false` counted as closed.
   But TikTok's wire says `usable` false for every account that is not approved (in review, refused, punished), and Q41.1251 takes "not usable is
   done" only after a closing was sent. Contract section 6, point 24: "the wires cannot tell closed from suspended". The same at LinkedIn after
   the row is closed: an account on hold was answered with "nothing is left", even before day 35. Now `usable: false` counts only when
   `closeTriedSince` is set; before that the closing is sent (TikTok 3 days after the last delivery, LinkedIn on day 35).
   Test: "an account that is not usable is closed all the same: it may only be suspended".
2. **SHOULD: `mayCancel` said yes for an account whose row is closed.** `force` and the closing transaction close the row without step (4), so
   `closeSentAt` is null, and a wish could have put the request back to `open` on a closed account. Now it says no when the row is closed, not known,
   or of another account. Test: "never when the row is closed, or not known not to be".
3. **Weak test:** `byHandTask` unknown at TikTok after 10 days was only tried together with an unknown `usable`, so a fault that ignored it passed. The
   test now has a usable account.
4. **Comments that would have misled TADMS23a:** `paused.at` is when the last pause was confirmed, never the time of a later read (else the figures
   never catch up and the leaving never ends); `lastChange` is a change to a campaign, not a closing (else the structure of a closed account would have
   to be read again); `account.usable` is null from the moment a closing is sent until its result is known.

## The TikTok question

After 10 days of trying, with `close_by_hand` put and the account still usable, the leaving goes on. **Allowed; left as built.** No text says it
outright. For it:
- The brief ends its list of times with "then `close_by_hand`, and leaving goes on". It can be read as meant for the campaigns alone, as TADMS23a's brief says it.
- Q41.1251 ends the trying with the task; at Google and Meta that same task is the whole of the platform's own way.
- Q41.1253 closes the row of a usable TikTok account without sending anything, and Q41.1243 knows a closed account whose `close_by_hand` is open.
- What is left cannot run at that moment: campaigns removed (or tried for 10 days, with the task), last days booked, balance 0 or `deposit_stuck` open.
  After it the daily look goes on, and the closing is sent again on day 30.

Against it: Q41.1250 wants each step true before the next, and point 24 names only `force` as the case in which leaving did not close at TikTok.
Waiting instead would hold the customer's Page and its next account until staff act. The caller may want this confirmed; to wait instead, only the
line `facts.byHandTask && usable ? null : wait('close')` changes.

## The other deviations

- Reads that name their account; a 0 that counts only when read after the last pause and deposit: right, this is what the attack cases ask.
- 10 days for a campaign counted from `close_sent_at`: accepted. Consequence: a campaign that appears after day 10 is tried once, then the leaving goes
  on, also when that one try failed for a passing reason. The task is put and the daily look removes it.
- After 10 days without a complete read: the task, and it waits. Right, null never goes on.
- LinkedIn on day 35 answered here too: harmless; the job that sends it uses `watch-rules.ts`.
- `idleCode` fails closed; no `money_out` where there are no deposits: right.
- `leadsRead` unknown after the hour waits, though the spec says "at most 1 hour": the brief's "null always waits" is absolute, and each run asks again.
- Size about 860 lines: accepted.

## For TADMS23a and TADMS24b

- The table cannot tell how old a read is, beyond "after the last change". Read the structure anew right before `end`; at TikTok up to 13 days may lie
  between the removal and the end.
- After a closing that TikTok refused for certain, an account that is not usable counts as done at once, because the facts do not say how the
  closing was answered. Q41.1251 says so for a lost or unclear answer only. Give `usable: null` after a certain refusal of such an account until the next day's try.
- `byHandTask` is one fact for two reasons. If staff ended the task for a campaign and TikTok then refuses the closing for 10 days, no second task is put.
- `by_hand` of `afterClose` (TADMS14a) has no fact here: the table goes on answering `close` until the 10 days are over. Put the task at once and do not send again.

Ran:
- `tadm-checks.mjs tests packages/server/test/advertising/managed/leave-rules.test.ts`, final files: exit 0, 81 tests (79 before)
- `tadm-checks.mjs` `needs tadh`, `apart`, `contract`, `scope TADMS23c`, final files: each exit 0
- `phases.sh`, final files: typecheck, lint and check each exit 0
- `pnpm test packages/server/test/advertising/managed`, final files: exit 0, 27 files, 1,272 tests
- 67 planted faults in `nextLeaveStep`, `mayCancel`, `idleCode` and their helpers, one at a time: 66 caught, the last one after the test of point 3 was mended
  (then only that fault and its neighbour were run again). They were put in while the module was loaded, never into the file, so none is left. A first run
  of these was void (the faults were not loaded, a cached module was tested) and is not counted.
- 1,500,000 seeded random sets of facts against rules written anew from the spec (no `end` with a campaign alive, a closing never tried, no valid
  read, no task; no removal before steps 1 to 3; no closing within 3 days; no wrong calling off): 0 violations, after the repairs
- not run: `save`, the full `pnpm verify`

Read:
- the brief, the builder's report, both files whole; the briefs of TADMS23a, 23b, 24a, 24b; contract sections 1 to 5, 6 (points 1, 10, 12, 14 to 17, 23 to 30, 32, 39), 7 (leave-rules), 8
- Q41.1250 to Q41.1253, Q41.1243, and the table of states of Q41.1220
- `managed/{rules,look-times,tasks}.ts`, the head of `managed/answers.ts`, `ads_task_put` in migration 4122, `usable` in the wires of TikTok and LinkedIn, `localDay` and `isTimeZone`
- callers and readers of the three functions: none in the code yet; the briefs of TADMS23a and TADMS23b name them

Lines for docs/DECISIONS.md: (besides the builder's)
- TADMS23c (review): `usable: false` counts as closed only after a closing was sent (`close_tried_since`), at TikTok and at LinkedIn: a suspended, held or unapproved account can come back.
- TADMS23c (review): a leaving whose row is closed, or not known not to be, cannot be called off, also while `close_sent_at` is null (`force`).

Lines for autobuild/FINDINGS.md: (in place of the builder's line, which says that a second put only raises the count)
- TADMS23c review: `managed/tasks.ts`, `deposit_stuck` has no subject, so there is one open task per tenant and platform. A put for another account of the tenant raises its count and replaces its `accountId` (`ads_task_put`), so the task names only the account that was put last. A leaving of the other account waits for its money until its own put comes again; it never closes wrongly. Repair by TADMS19b, 21 or 23a: give the task the subject `account_id`.

# Part TADMS24a

# TADMS24a, review

Seven faults mended in `watch-rules.ts`, each with a test; none of them made a failed reading "nothing spent" in the normal
case. One count in the builder's report was wrong (TikTok). No frozen file changed.

## The request counts (the builder's first deviation)

No limit of the spec is broken by the code. The number of the brief ("at most 3, at Microsoft at most 6") is impossible by its
own rules at two platforms, and **at TikTok it is worse than the builder's report says**:

| Platform | Quiet account | From day 31 / 32 | Why |
| --- | --- | --- | --- |
| Google, Meta | 3 | 3 | |
| Microsoft | 5 (+1 for each poll of a slow report) | 5 | |
| TikTok | **4, every day** | 5 from day 31 | its `listObjects` always reads two lists (Smart+, then by hand); 30 days a request |
| LinkedIn | 3 | 4 from day 32 | 31 days a request |

"Campaigns to the end of the list" and "every day, at most 35 back" cannot be had there with fewer. I ran the real wires with
empty answers to prove both. The builder's test did not show it, because its platform answered TikTok's list in one page and
LinkedIn's figures in one request. The test platform now pages as the wires do, and the numbers above are pinned.
Meta also makes 4 on a day it refuses the cap; contract point 24.3 asks for that ("tried the next day").

## Found and mended

1. **Medium. Microsoft: an old download address was used.** The address works for 5 minutes (note of `pollReport`). When a run
   ended between poll and download, the next run used the dead address and the reading failed, possibly each time. After 4
   minutes the report is now polled again.
2. **Medium. A first day that lies ahead counted as whole.** With `watchFrom` after tomorrow (a closing written by a wrong
   clock) `judge` said `ok`, 0 spent, until that day came. Only "closed today" is whole without figures now; else `ok` is false.
3. **Medium. The look could go on for ever after an accepted closing.** `ads_watch_note` asks for another accepted closing when
   the sum grew after it, also by late figures of the closing day or before. The rule only saw later days, so it never closed
   again. It now does when the look still goes on 4 days after the closing and the figures show spending.
4. **Medium. LinkedIn was not closed on day 35 when it was not usable** (suspended). The brief has no such condition, nobody
   closes at LinkedIn before this look, and such a look had no end. It is now closed, until that was accepted once. TikTok stays
   as built: leaving closes there, and "not usable" is the only sign of it.
5. **Low. The closing day could be booked as spending.** Slot without a zone and `getAccount` refused: figures were read from
   the UTC day, which east of UTC can be the day of closing, and `new_minor` never goes down. Now one day later (`ok` is false
   there anyway).
6. **Low. Meta's cap was set again every day in TWD, CRC, BHD and JOD** when nothing was spent: the smallest amount the wire
   writes is 100 or 10 of our minor units there, not 1, so the account never counted as capped. Ours is now recognised, read
   back in this look or equal to the slot's `capMinor`.
7. **Low. A cursor from a wrong clock waited for its time** and nothing was noted. More than 24 hours ahead is forgotten too.

Tests: 120 to 145. One test of the builder was wrong and is corrected, not loosened: "not asked to close when it is not usable"
at every platform (see 4). Added besides: no closing in the grace of a tenant that only billing closed (that fault survived).

## The other deviations, judged

- `seenAfter`, `nothingSeen`, `wait`, `note.wrongAccount`: right. Section 7 names two functions only, but says nothing of who
  reads an answer; both named signatures are kept.
- Stops before figures, and a second list when today or yesterday shows spending: right, no rule broken.
- No figures in the look that learns the zone without `closedAt`: right; `ok` is false and the next look is an hour later.
- After 24 hours only days and an accepted closing are kept: right.
- "An open account's slot cannot be made from the types": `OPEN_ACCOUNT_IS_NO_SLOT` proves only that `AccountRef` and
  `RequestRow` do not fit. A literal can still be written by hand; more needs a change in `@erp/db`. Accepted.
- Size above the aim: no clean cut, accepted.

## For TADMS24b

- Its brief repeats "at most 3 requests": use the table above.
- The wires of Google, Microsoft, TikTok and LinkedIn turn an account answer about another account into an unreadable error, so
  there the look ends as failed but `note.wrongAccount` stays false. And when `sendForSlot` answers `not_sent` with
  `wrong_account`, `seenAfter` is not told: the caller itself puts `alarm_wrong_account` (contract point 26).

Lines for docs/DECISIONS.md:
- TADMS24a (review): a quiet TikTok account takes 4 requests a day, 5 from day 31, and LinkedIn 4 from day 32, not 3: TikTok's wire lists two families of campaigns, and the days read are more than one request holds. This replaces the builder's line on the count.
- TADMS24a (review): LinkedIn is closed from day 35 also when it is not usable, until a closing was accepted, because nobody closes it before and its look would have no end; at TikTok "not usable" still means that leaving closed it. This replaces the first half of the builder's line on `closeAccount`.
- TADMS24a (review): a closing is sent again when the look still goes on 4 days after an accepted one and the figures show any spending, because `ads_watch_note` then waits for another accepted closing.
- TADMS24a (review): a first day more than one ahead of today makes the reading not whole, and a cursor more than 24 hours ahead is forgotten: both come from a wrong clock.

Lines for autobuild/FINDINGS.md: none

Changed after the full run: /home/user/System_infra/packages/server/src/advertising/managed/watch-rules.ts, /home/user/System_infra/packages/server/test/advertising/managed/watch-rules.test.ts (no full run was made yet; the one after the join covers both)

Third-party files: none copied, no row needed.

Ran:
- on the final files: `tadm-checks needs tadh`, `apart`, `contract`, `tests packages/server/test/advertising/managed/watch-rules.test.ts` (145 passed), `scope TADMS24a`: all exit 0; `phases.sh` under the lock: typecheck, lint and check exit 0. Not run: `save`, a full verify (lane, reviewer).
- 40 planted faults in every rule that matters: 38 caught at once. "Closing in grace" survived until its test was added, then was caught; "TikTok in one request" was first planted with a syntax error and was caught when planted right. The source has the same hash before and after (`4e59509bdf343cd8`), so none is left.
- a simulation outside the repository: 45 days, five platforms, four zones, slot zone known and new, a new campaign made every day until day 40, scheduled by a copy of the rules of `ads_watch_note` in JavaScript (not the database): what was noted equals what was spent after closing in all 40 runs, no campaign ran longer than 19.3 hours, Meta spent 0, TikTok ended on day 33.8 and LinkedIn on day 39.
- the real wires with made-up answers: TikTok's list, LinkedIn's figures of 36 days, Meta's cap in EUR, TWD, BHD and JPY.

Read:
- the brief, the builder's report, the contract (sections 1 to 4, 6.23 to 6.29, 7 watch-rules, 8), Q41.1251, Q41.1253, Q41.1261, `TADMS24b.md`
- `watch-rules.ts` and its test in full; `managed/{rules,look-times}.ts`; `transport/{wire-types,index,managed}.ts`
- `4126_ads_closed_accounts.sql`, the slot functions of `4121_ads_slots.sql`, `AdsWatch` and `AdsWatchSeen` in `packages/db/src/contract.ts`
- in the five wires: accounts, campaign lists, figures or reports, `setStatus`, `setAccountCap`, LinkedIn's `closeAccount`
- callers of the changed functions: none yet but the test; TADMS24b will be the first

# Part repair of ads-lifecycle.test.ts

No changes needed. Reviewed by reading only: `packages/server-admin/test/cron/parts.test.ts` and
`packages/server-admin/test/export-delete/ads-lifecycle.test.ts`. No test was run in this review, because nothing was changed.

- **Cause: fits the code.** The route in "still looks at the databases of the environment ..." was the only one in parts.test.ts without
  `lifecycleTick: false`, so `createAdminApp` took the real `runLifecycleTick` with no `tenantIds`. Its hourly part `autoDeletions` makes a
  deletion for each tenant closed long enough, and the index of open operations then refuses the file's own `createOperation`. I did not
  reproduce the failure.
- **parts.test.ts proves the same.** The test looks at the status 200, the calls of the injected status read, the cursors `lifecycle.parts:<id>`,
  the lines `lifecycle.parts` and the app's `reportError`. The tick writes none of these: its errors go to its own reporter. That the tick ran
  there was never asserted.
- **ads-lifecycle.test.ts proves the same.** The operation has the same row as before (`created_at` and `not_before` now, notice 8 days ago).
  Every tenant that was 40 days closed still is before the first slice, the untouched `b` of both tests too. `closed_at` is now read after
  `automatic()` has moved it, and still before the deletion runs; `since` is compared with it to the microsecond, and `watch_from` with the day
  after. A `since` taken from the time of the deletion would still fail.
- **Opening first: closed.** Until `createOperation` the tenant was closed moments ago, and `autoDeletions` takes it from day 23 only. After it
  the open operation blocks a second one.
- **Cancelling ours: closed.** The hourly part cancels when `closed_at` is null or later than `created_at`. It is earlier at every moment, before
  and after it is moved back. In the test of the reopened tenant `not_closed` is the expected end.
- **Left, low, older than this repair:** a whole real tick over all tenants could still claim our operation, which is due at once, or send its
  notice between the two statements of `automatic()` and so move `not_before` 7 days on. The order of statements cannot prevent the first. The
  guard is that no test runs such a tick on the shared database.
- **Other callers: none found on the shared database.** All other cron calls that get past the secret pass `lifecycleTick: false` or an injected
  one, except `packages/server/test/isolation/knowledge-playbooks.test.ts`, which runs the real tick on a scratch database of its own. The calls
  in `deploy-mode*.test.ts` end with 503 and the one of `withSession` in `dispatch-role.test.ts` with 401, before any tick. `tick.test.ts`,
  `auto.test.ts` and `isolation/lifecycle.test.ts` name their tenants. `archive.slow.test.ts` names none, but runs no deletion part and no
  runner; `stack.slow.test.ts` has a scratch database, `tools/perf/lifecycle-run.ts` uses `erp_perf` and names its tenant.

Lines for docs/DECISIONS.md: none. Lines for autobuild/FINDINGS.md: none.

Ran:
- `git diff HEAD` of the two files, `git status`, and searches for callers of the tick, of `autoDeletions`, of the cron route and of
  `createAdminApp`. Not run: the two test files, `phases.sh`, a full verify (nothing changed).

Read:
- both test files in full; `test/lifecycle/delete-support.ts` (tenants, `setStatus`)
- `packages/server-admin/src/lifecycle/`: `auto.ts`; `operations.ts`, `notice.ts`, `tick.ts` (claim, cleanup) and `delete.ts` (check, reopened) in part
- the cron route in `packages/server-admin/src/app.ts`; the places that call it or the tick in the test files named above
