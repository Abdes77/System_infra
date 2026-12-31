# Second looks at the specs of part 41 (22 and 23 December 2026)

Independent readers (Opus) who had not seen the writing read the specs of TADO, TADC and TADX, and the five bindings. What the chain session decided on each finding stands in `NOTES.md` section 8; the specs were corrected after these reports, so a finding below describes the text before its correction.

## TADO

### Independent review of autobuild/specs/TADO/SPEC.md (origin/claude/specs-tado, 1d10385b9)

Reviewer did not see the writing or the first review. Read-only; no code was run. Date: 23 December 2026 (UTC).

#### Verdict

Not ready to build from: 2 blockers. One is real (what staff are told about a stop), one is a renumbering.
The storage, isolation, permission and ceiling parts are sound on paper. Corrections to the text are small.

#### Blockers

##### B1. Q41.1922, Q41.1933: a stop can read as finished while accounts still spend
Quotes: "`pausing: { waiting, running, readSince, known }`: active tenants with a live route whose `watch` row is
still woken or due; campaigns still active in rows with `read_at` after the stop"; "a walk of its own reads again
the tenants with campaigns on that platform ... over and over until `running` is 0"; "`known` false while the pass is off".

Paths, each following the text literally:
1. `running` counts only rows read after the stop. At the moment of the stop no row is, so `running` is 0 and the
   walk's own end condition is met before its first page.
2. `readSince` has no total beside it. "running 0, readSince 200" looks finished when 5,000 were to be read.
3. The walk picks tenants "with campaigns" from the old summary. A tenant whose first campaign started since the
   last pass (up to 45 minutes) is not in the walk, nor in any number.
4. A tenant that cannot be read "keeps its values and its `refreshed_at`" (Q41.1908): its old `read_at` keeps it out
   of `running`. Unknown is shown as nothing.
5. A raise in state `sending` or `unknown` is not in `campaigns` ("campaigns of ours that are active"), though the spec
   itself says "One that read just before may still go out". `running` can be 0 while such a campaign is on.
6. `overview.switch` off for ONE tenant (Q41.1912) stops reading that tenant; `known` speaks only of the whole pass.
7. `waiting` errs the other way: every normal watch (every 15 to 180 minutes per tenant) makes a row "due" again. At
   5,000 tenants some row is always due, so `waiting` hardly reaches 0. The second leg of `ads_stop_slow` ("60 minutes and
   nobody waits in `ads_due`, yet some run") then practically never fires. The first leg inherits paths 3 to 6, and the
   rule is "Not judged while the pass is off": the alarm for a slow stop goes silent exactly when nobody is looking.

Needed: count from live routes, not from the old summary. Per stop: `toCheck` (active tenants with a live `account` route),
`confirmed` (read after the stop, no active campaign, no `sending`/`unknown` change), `running`, `notRead` (unreadable,
switched off, not reached). Done only when `confirmed = toCheck`; the walk ends on that. The walk for a standing stop
runs also when the pass is off, or `ads_stop_slow` alerts "not known". Add a KAD28 case per path.

##### B2. KPI numbers KAD26 to KAD29 collide
TADO: "KAD26 to KAD29 are new ids; KAD18 to KAD25 are taken by TADI, TADV and TADM." On origin/claude/specs-tadc-tadx,
TADC defines KAD26 to KAD28 and TADX KAD29 to KAD32. Collision confirmed, all four numbers.
docs/design/part-41.md section 9 ends at **KAD17** (TADM). It is not the last word: KAD18-19 TADI, KAD20-21 TADV, KAD22-25 TADM
stand only in the specs. No branch uses KAD33 or higher in docs/ or autobuild/. Simplest: TADO takes KAD33 to KAD36
(TADC and TADX refer to each other's numbers; TADO's appear only in its own file). Better also to add rows KAD18 to KAD36 to design section 9.
Both would write to autobuild/kpi.json and docs/KPI_LOG.md, so this must change before either builds.

#### Should

##### S1. Q41.1920, Q41.1940: a repeated or stale `start` ends a newer stop
"`startPlatform({ platform, reason })` | Clears the three; wakes." Nothing names WHICH stop. A retried request, or a page
opened before a colleague's new stop, lifts that new stop. The same for `unsealPlatform` and `closeBreaker` (a page that
showed a 60-minute breaker closes one opened since for `over_limit`). The ceiling has `fromUsdCents`; these three, which also let
money flow, have nothing. Give each the value the person saw (`stoppedAt`, `sealedAt`, `breakerUntil`): `CONFLICT`, `stale`.
This changes the contract, so settle it before TADOS02 (the cases).
Otherwise start twice is safe: TADS writes each change once by key, and every restart passes claim and guard.

##### S2. Q41.1921, KAD28: the time of a stop is out of date and leaves out a load
"The schedule takes at most 200 tenants a minute ... 5,000 tenants need 25 minutes ... complete after one to two hours".
With 1,000 a minute, reaching everybody takes 5 minutes. The end hardly moves, because the platforms' pace decides:
25,000 pauses at 8 a second = 52 minutes, at 5 a second = 83. So about one to one and a half hours, if pauses get the whole pace.
They do not: TADSS23's watch writes the pauses and then reads figures, and `takeSlot` (TADH, pacing.ts) lets `safety` skip only the
tenant's share, not the app's window. Up to 1,000 watch runs a minute compete with the pauses for the same 8 or 5 requests a second.
Ask TADS: under a stop, a watch sends no reads until the pauses are out. The cron alone (one drain a minute, 12 seconds; design 8.4
estimates 500 tenants) will not carry 1,000 watch runs a minute: say that this needs the worker.
KAD28 "within 26 runs" and "the 500 with the largest exposure in the first 3" must be rewritten for 1,000.
TADS's agreement is recorded nowhere I could find: TADSS05a on claude/final-build-tads still says "limit 1 to 200", and no order.

##### S3. Q41.1921: "the tenant with the most to lose has the earliest time" is untrue for connected accounts
`ads_exposure` is written for managed accounts only (TADS Q41.1136). Tenants with only connected accounts have no row and get
"the lowest rank", whatever they spend. Rank them by the summary's month spending or budget, or say so.

##### S4. Q41.1933: `ads_overview_stale` cannot be built from what is stored
"its last finished walk began more than 60 minutes ago". `claimPage` keeps `{ start, after, done }` and overwrites `start` when a new pass
begins; `platform.ads_overview_state` has only the off columns. The start of the last FINISHED walk is stored nowhere.
Add a column, or define the rule as "the running or last pass began more than 60 minutes ago" plus "not done".

##### S5. Q41.1905: "the part never makes a tick pass its budget" is not secured
A page starts when enough time SEEMS left; nothing cuts it. A tenant statement may run 10 seconds (`DEFAULT_STATEMENT_TIMEOUT_MS`,
packages/db/src/tenant-db.ts) against a margin of 2. One slow tenant database breaks the promise and KAD27.
Give each tenant's read a time limit from `ctx.left()`; over it: `unreadable`. (`health.ts` has the same gap.)

##### S6. Q41.1922, KAD27: the walk of a stop starves the normal pass
"Order in a tick: the walk of a stop, walk 1, walk 2", "at most 200 tenants a tick, over and over until `running` is 0". One account
that cannot be paused (`lost_access`) keeps the walk going for ever at the head of every tick. KAD27 is not measured with a stop
standing. Cap its share of a tick, slow it down after the first complete round, measure KAD27 with a stop.

##### S7. Q41.1945 names a table that will not exist
"TADX (`tenant.ads_tests`; `tests.*`)". TADX's spec: "`tenant.ads_tests` of design 7 is not made"; tests live in part 43's engine.
As written the number stays null for ever, silently. Name part 43's index or TADX's own row.

##### S8. Q41.1910: the watermark trusts a column nobody guarantees
It walks `updated_at, id`. TADSS03a: "`updated_at` is set by the writer"; there is no trigger. A write that forgets it is never indexed
unless the change is already in the index in an open state. Add a test over every transition of the journal that `updated_at`
moves, and say TADO depends on it.

#### Notes

- N1. Q41.1932 lists five platforms and `all`; `stopPlatform` accepts "one of the six". A stop of `amazon` can be set but is not shown in
  `platforms.list` (only in `summary.stopped`). Refuse it or show it.
- N2. Q41.1904's test ("finds the mark nowhere") collides with Q41.1901's copy of vendor codes `^[A-Za-z0-9_.:/-]{1,80}$`: a mark that fits
  the pattern goes through. A phone number or an external id fits too. Copy `error_code` from a closed list per wire, else `other`.
- N3. TADSS19b: "Repeating a command changes nothing"; Q41.1920: a repeated stop "wakes again". Q41.1920 also wants that command's test
  "unchanged". Agree with TADS before both are built.
- N4. "the pass finds nothing to do until a tenant advertises": walk 2 opens every tenant's database once a day from the first day.
- N5. TADC adds `results_off_at` and its own command options; Q41.1924 lists only `leads`, `events`, `public`.
- N6. A tenant whose `advertising.core` key is off is never paused by a stop (no job runs; TADS Q41.1143). Staff should be told in the stop's
  numbers; TADO mentions it only as an alarm.
- N7. A stop pauses campaigns of ours only. What a person runs in a connected account goes on. Say so in the RUNBOOK text.
- N8. After `tenant.stop` the overview shows the tenant as `on` until the next pass (usually 15, at worst 45 minutes). `refreshedAt` says how old;
  re-reading that one tenant after the stop would be cheap.

#### The seven questions

1. **Permissions: good.** All thirteen procedures name a permission (5 reads; stop/start `manage`: "`platforms.stop`, `platforms.start` | manage";
   seal, breaker and ceiling `money`: "`manage` cannot seal, close a breaker or set the ceiling; `money` alone cannot stop"). Agrees with design
   8.2 and needs no new permission. No lead value or personal field reaches the tables (Q41.1904), except the gap N2; tenant names are shown on purpose.
2. **Isolation: good.** "No SQL of this track names a platform table and a tenant table in one statement"; tenants are read through
   `getTenantDb(tenantId, 'admin')`; no new definer function. The summaries are in `platform`, written only by the staff-side pass, one transaction per
   tenant with a newer-read check (Q41.1908), so a pass that dies leaves whole, older rows. A tenant's row can be old (N8), not half-written.
   The exception is the sum over tenants for a stop (B1).
3. **The stop for all.** One transaction is possible: `ads_due` and `ads_platforms` are both in the platform database and `erp_admin` keeps its
   table rights (TADSS05a, 05b). I found no deadlock: tenants in id order, `ads_due_tenants` uses `skip locked`, row `all` last. A run that had already
   begun is woken again (`ads_due_begin` waits for the row, then reads the committed stop). Blocked at once: every new raising claim. Still spending:
   every running campaign until its own pause is confirmed, and a raise claimed just before. Recorded as done while spending: yes, B1. Start twice: S1.
4. **Ceiling and breaker.** The ceiling is one more condition; no value switches off the guard of TADS/TADK, and null means no managed spending.
   Raising it does let more through in total, by design, with `confirmLarge`. Two staff at once: safe through the procedure (row lock and
   `fromUsdCents`); the command takes the value under the lock, so there the last one wins, as the spec says. The breaker can only be closed early by a person (S1); TADS opens it again
   at the next watch if an account is still over its limit.
5. **Scale.** No page reads tenants on request (Q41.1942, with a test). The pass is a fleet tick, not a queue job, so `RUN_LIMIT_MS` (20 s) does not apply;
   its limits are 12 s (cron, what the drain left of 20) and 20 s (worker). My estimate for 5,000 tenants in 15 cron ticks of 8 s: about 13 ticks are left beside the
   health pass, 6 usable seconds each, 8 lanes: about 125 ms per tenant for some 20 round trips. Fine on a local database, tight over a network, and KAD27 is measured
   locally only. Connections: at most 8 on tenant databases (pool 10) and 4 on the platform (pool 4), so the 8 writers queue there.
6. **Measurable: yes**, but for the parts of B1, S2 and S4. Migrations 4180 to 4182 only: inside the block. KPI collision: B2.
7. **Built twice: no.** `changes.list`, `tasks.list`, `accounts.list` are left to their tracks; `ads:switch` is moved onto one implementation. TADS, TADM and TADSS19b/24a
   name these procedures as TADO's. What a literal builder gets wrong: B1, S4, S7, N3.

**The claim about `packages/server-admin/src/fleet/health.ts`: true** ("100 tenants a page, 8 tenant databases read at once, every 900 seconds").
Two differences: health writes a page in one upsert with the tick's `now`; TADO writes per tenant with the database's clock, which is the safer way.
Also true: a claimed page of a killed tick is lost until the next pass (`cursors.ts`).

#### Not checked

- The first review and its list of 5 blockers: I was not given it, so I cannot say point by point which correction holds. I judged the text as it stands.
- Nothing was run: no measurement, no migration, no SQL against a database. Times under 5 and S2 are arithmetic.
- TADS and TADM are plans; I read TADS's spec and the briefs TADSS05a-d, 15b, 15c, 19b-d, 23, 24a, 25c. Of TADM, TADY, TADI, TADV, TADC and TADX only the passages that touch TADO; TADP and TADA not at all.
- Part 39's port and part 43's/44's tables; the constants of the Google, Microsoft and TikTok wires (absent from my working tree; LinkedIn and Meta agree).
- The size of each step, and the model chosen for it.

## TADC and TADX

### Second independent review: TADC (results out) and TADX (text tests)

Read at `origin/claude/specs-tadc-tadx` (head 84ab3cdd1), with `origin/claude/specs-tado`,
`origin/claude/specs-bindings`, `origin/claude/final-build-part-43` and the five wires' `results.ts`.
Read only. No test was run: every finding is from reading.

**Verdict.** TADC: not ready, 6 blockers (B1 to B6). TADX: not ready, 1 blocker (B7).
Both: the KPI numbers (B8). All but B5 are a few lines of text; B5 needs a decision.

#### Blockers

**B1. TADC Q41.1701, 1707, 1710, 1713: a "no" of the same person can be missed, and the result leaves.**
Q41.1710: "any origin of this person says `denied` | nothing leaves". Two gaps:
- The only way to find the person's other leads is the people table, and Q41.1701 says "Only leads that
  have an origin with a platform stand here." TADI records origins of every source (Q41.1605, 1608); a
  "no" given on a website form, chat or booking has no platform and is never found. Today only lead
  forms have origins, so it does nothing yet; it opens the day part 45 calls `recordOrigin`.
- The other leads are looked up when the sale is matched. The row keeps one `lead_id`, and the claim says
  only "consent, from `record_origins`". It does not say of which leads. A second lead with `denied`
  that arrives between match and claim is not seen, and the people table is refreshed only by the scan
  (1 to 6 hours).
- Also: Q41.1706 looks by phone only "without an address", so a denied lead that shares only the phone
  is missed.
Change: people table holds every lead that has any origin; step 1 of the claim refreshes it and matches
the person again by e-mail and by phone; step 2 checks the origins of all those leads. One attack case each.

**B2. TADC Q41.1710: a protected person counts as not protected when only the firm's country is known.**
"Nothing known at all counts as protected" does not help, because something is nearly always known: the
firm. American firm, connected account, campaign we did not plan and whose places we do not hold (or an
origin without a campaign, which TADI allows): origin country null, `legal_entities` = US, places unknown
-> "not protected" -> own ids leave with consent `unknown` for a person who may be in Germany. The phone
does not save it: TADI Q41.1626 reads a number without `+` in the **firm's** country, so its country is
often just the firm's (an Italian mobile 347 123 4567 is also a valid New York number).
Change: when the origin has no country, "not protected" needs the campaign's places known and none
protected; unknown places or no campaign = protected.
Same rule, smaller (should): "the 32 codes" miss EU territory with own ISO and phone countries: AX, GF,
GP, MQ, RE, YT, MF. `libphonenumber-js` answers `RE` for a Reunion number, which reads as free.

**B3. TADC Q41.1716 against Q41.1717: a batch that was perhaps taken is sent again.**
"by class before outcome" and "the batch is halved ... `ready`, no attempt counted" act on class
`invalid`, whatever the outcome. Microsoft's wire gives an error that names no entry, "of several with
the outcome unknown", on every entry (`ads-wire-microsoft/src/results.ts`, notes; `byIndex` in `errors.ts`
keeps class `invalid` and sets only the outcome). Entries with hashes
only "may count twice" there (the spec's own table). Q41.1717's table (Microsoft only with `msclkid`,
LinkedIn never, 40 hours) is written for the state `doubt`; a row in `ready` or `waiting` with
`maybe_taken` never meets it. Q41.1713 binds such a row only to the same target and account.
The same hole with time: at Meta, a `rate` or `auth` error always has outcome `unknown`; the row goes to
`waiting`, `account`, `maybe_taken` stays, and it goes out again days later, after the 48 hours.
Change: one sentence in the claim: "while `maybe_taken` is set, a row is claimed only if the table of
Q41.1717 allows a second send now, whatever its state; else `unsure`." Halve only when outcome is
`not_applied` or that table allows it. Give the simulated Microsoft this trait and plant it in KAD5.

**B4. TADC Q41.1719: deletion of the person record cannot be found, before or after sending.**
"The deletion of the lead or of the person record counts like that of the sale." `ads_results` has
`record_id` (the sale), `lead_id`, and `person_ref`, which Q41.1721 defines as "the id of the oldest
matched **lead**". The id of the person record (the CRM's contact) is in no column, nor are the other
matched leads (up to 5). So the clean job on `record.deleted` of that person finds no row: before sending,
the result can still leave; after sending, `eraseResults` returns an empty list and the tenant tells the
person that nothing went out. Step 3 of the claim does not say that it reads the person record either.
Change: store the person record's type and id and all matched lead ids (a small link table), index them,
read them in steps 1 and 3, erase by them.

**B5. TADC Q41.1711, 1715, "Out of scope": at Google the result does not steer anything.**
The owner's words (REQUIREMENTS 16, "Results back"): "so that the platform's own optimisation learns from
real sales and not from clicks". Google's wire makes `won` with `primaryForGoal: false`, comment "Bidding
goes by `qualified` alone" (`ads-wire-google/src/conversions.ts`). TADC sends only `won`, puts `qualified`
out of scope, and may not edit `packages/ads*`. So at the largest platform the result is a line in a
report, not something bidding uses. The spec does not say so. Decide before S04 and S10: also send
`qualified`, or let `won` be primary (one line for TADG/TADG2), or write down that Google does not learn.
Q41.1715's rule "no `conversion` row", so that TADA does not bid on it, belongs in the same decision.

**B6. TADC Q41.1715: at Meta a dataset of somebody else can be taken without asking.**
"`conflict` (Meta: the account has a dataset already): one in the list: that one, `ours` false". Meta's
wire lists `act_<id>/adspixels` with id and name only, so it cannot tell who owns it. In a connected
account that can be an agency's dataset, shared by several of its customers, two of them our tenants: the
hashed people of tenant A then lie in a dataset that B's account uses. Q41.1714 checks the account, never
the target; KAD26 counts "an account that is not the click's" and would not see it.
Change: `ours` false always goes to `choose`, and one `platform_id` may belong to one tenant only (a
route of a new kind, as for accounts and Pages). (That this list also shows shared datasets is my
knowledge of Meta, not confirmed on a page.)

**B7. TADX Q41.1815: the repair of an empty group switches on what a person switched off.**
"The daily job finds a group whose listed ads are all paused, one of them by this track, and wishes that
one active again". It is meant for a version launched by staff, but the condition is any group with all ads
paused. After every decided test the loser is "paused by this track". If staff, or the tenant in its
connected account, then pause the winner by hand, the job starts the loser again and spending resumes.
TADS Q41.1161 forbids this for campaigns ("a campaign a person paused is never switched on again by us")
and the kernel for all objects ("what a person, a rule or the platform stopped stays so"). The claim check
passes it: the wish stands. Limits hold, the person's decision does not.
Change: only when the winner's pause has `paused_by` `plan`, came after our move, and the running version
lists the loser and not the winner. Attack case and a planted fault in KAD30.

**B8. KPI numbers: a collision of three groups, not two.**
| | TADC | TADX | TADO | the five bindings (each) |
| --- | --- | --- | --- | --- |
| KAD26 | yes | | yes | yes |
| KAD27 | yes | | yes | yes |
| KAD28 | yes | | yes | yes |
| KAD29 | | yes | yes | yes |
| KAD30, KAD31 | | yes | | yes |
| KAD32 | | yes | | |
TADC: "`KAD26` to `KAD28` are new numbers after TADM's last (`KAD25`)". TADO says the same of KAD26 to 29;
`origin/claude/specs-bindings` (TADG2, TADF2, TADB2, TADT2, TADL2) of KAD26 to 31. All are written to
`autobuild/kpi.json`. One hand must number them. If the bindings keep 26 to 31, free are: TADO 32 to 35,
TADC 36 to 38, TADX 39 to 42.

#### Should

**TADC**
- S1. Q41.1729: KAD5 cannot fail on refusing too much. "lost means: allowed to leave, not taken there, and
  neither our row nor `unmatched` says so (`unsure`, `refused`, `skipped`, `waiting`)". A build that writes
  `refused` after the first error scores 0. KAD26 "allowed and not sent without a reason 0" has the same
  gap. Add a floor: every allowed result ends `sent`, but for the planted bad entries and the planted lost
  answers at LinkedIn, Microsoft (hashes only) and beyond 40 hours.
- S2. Q41.1716, `build` throws: "`refused`, alarm `our_mistake`" for the rows of the batch. Meta's `build`
  throws for the whole batch when one key holds that person's phone digits (`checkKey`): rare with our
  ids, but one row then costs up to 199 good ones. Nothing was sent, so halve as for a request error.
- S3. Q41.1716 has no row for: `transient` or `billing` with `not_applied`; `notFound` on the whole
  request. And "a batch of one is an entry" with entry `notFound` = `refused`, while Q41.1715 says a target
  that is gone gets a new one "for results that were never sent". With 20 sales a month a batch of one is
  the normal case, so a deleted target can refuse results for good. Say which codes mean the target.
- S4. Q41.1716, a batch of one at Meta with class `invalid`, outcome `unknown`: "At 1: `refused`" and "any
  other error with `outcome: 'unknown'` ... `doubt`" both fit.
- S5. Q41.1705, full pass: "lists the sales that are won, by `id`, in pages of 200 and at most 10,000". Ids
  grow with time, so in ascending order a large tenant gets its oldest sales, too old to send, and the new
  ones are missed without a word. Say newest first and stop at the age limit; alarm at the cut.
- S6. Q41.1711: "whose digits are the digits of this person's phone number (compared without `+` and
  leading zeros)". A number in national form (`015123456789`) is not equal to `+4915123456789`; Microsoft
  takes any 1 to 64 letters or digits, so it leaves unhashed. Compare by "contains, with or without country
  code", as Meta's `holdsPhone` does. Also test `%40`, not only `@`.
- S7. Q41.1713 step 3 names the state only for a row "never sent before". A second try whose record has
  another `version` has none, and would stay `sending`.
- S8. Origin filled in later: TADI looks up campaign and ad again for 7 days, TADC copies the ids once. The
  customer then never stands beside its ad, and at LinkedIn the target is chosen as if there were no ad
  group. Read the ids again at the claim and once more for figures.
- S9. Nothing counts a person sent after erasure. KAD5 erases people but counts only "twice" and "lost".
  Add "0 requests hold a person erased before the claim".
- S10. The delay from sale to send has no measure: KAD27 begins at `ready_at`; the scan's "up to six hours"
  is never measured, though Meta takes only 6 days.

**TADX**
- S11. Q41.1811: "On the engine's last day the test ends there". TAB2 Q43.204 gives a verdict "only when
  totals changed", and TADX adds no day after 28 counted ones. Taken literally no verdict falls on day 32;
  about a week later `paused_long` ends the test as `stopped`. The daily job must end it itself after
  `maxDays`, or TADXS01 must check it.
- S12. Q41.1827: "a moment in which a group that had a running ad has none 0", while the same run has "ads
  rejected or replaced meanwhile". A winner the platform rejects after the loser is paused empties the group
  with no fault of ours: the KPI cannot be 0, or the generator will avoid the case. Count only gaps made by
  a change of this track, and say what happens to a group whose winner is rejected (now: nothing).
- S13. Q41.1815 adds the waiting reason `last_ad` and the cancel codes `overtaken`, `tests_off`. The reasons
  are a closed list in TADS Q41.1150, and `changes/journal.ts` is not in the table of edited files (TADP
  lists it for `pace`).
- S14. `autobuild/tracks/part-41.json` still has TADX needing only TADP and TADC, and 9 steps; TADC 10. The
  spec needs TAB2, TAB3 and TADA too. A session can take the track too early.

#### Notes

- N1. TADC's schedule of 300 seconds replaces design 8.4's "sweep every 15 min" without saying so.
- N2. TADC: a sale created already won by a file import gets `won_at` = the import. A customer of last year
  whose lead came by an advertisement last week is reported as new. Say it or leave imports out.
- N3. TADC, a correction to 0 at Google leaves the count of conversions; only the value goes.
- N4. TADC, erased rows have no `person_ref`: two sales of one erased person count as two customers.
- N5. TADC, `ads_result_looks` is not named in Q41.1719; it keeps a deleted sale's id up to 14 days.
- N6. TADX, `maxDays` 32 but `compareRates` has 28 by default: `no_difference` can come from calendar day 28.
- N7. TADX, until staff confirm the list once, every winner ends `declined` after 30 days and the better
  text is paused. It is said (Q41.1829) and has an alarm.
- N8. TADO line 511 names `tenant.ads_tests`, which TADX does not make.

#### Answers to the seven questions

**1. Consent; more than hashes and click ids.**
| Case | Result |
| --- | --- |
| `granted` | right, but for a "no" elsewhere (B1) |
| `denied` on this origin | nothing leaves |
| `denied` on another lead | can leave: B1 |
| `unknown`, country known and one of the 32 | nothing leaves; EU territories leave (B2) |
| `unknown`, no country, firm protected | nothing leaves |
| `unknown`, no country, firm outside, places unknown | leaves: B2 |
| `unknown`, nothing known | nothing leaves |
| lead forms (always `unknown`, no country) | the cases above; outside, own ids only |
Content: value, time and our key go along, which is right. Plain data only by S6. Who receives it: B6.

**2. Twice, lost, wrong place.**
| Walk | Result |
| --- | --- |
| Killed between send and record | holds: `sending` 2 minutes -> `doubt` -> Q41.1717 |
| Two at once | holds: lock, state read again, two unique keys |
| Batch error with outcome unknown | twice possible: B3 |
| Origin changed after sending | holds: the row keeps its own copy. Ids filled in later: S8 |
| Account replaced | holds: same `external_id`, route held since before the click, old target only |
| Reversed after sending | Google value 0; the others nothing, said openly |
| Erased before or after sending | sale or bound lead: holds. Person record or another lead: B4 |
| Lost without a word | S5; good rows refused: S2, S3 |
| Another tenant | account holds; Meta's dataset does not: B6 |

**3. Not measurable, or a measure that cannot fail as meant:** TADC Q41.1729 and 1730 (S1), Q41.1705 delay
(S10), Q41.1719 (S9), Q41.1720 keeping times (no test named), Q41.1717 "counted at most once at the
platform" for Meta (only the live check 41-TADC-2). TADX Q41.1827 (S12), Q41.1824 deletion after 25 months
(no test named). The documents (Q41.1734, end of Q41.1829) have only the check of links. The rest can fail.

**4. Contradictions.** KPI numbers: B8. Migrations 4160, 4161, 4170 and 4171 and the step ids are used by no
other spec read. The names quoted from TADS, TADI, TADP, TADA and part 43 agree with those texts where I
looked. TADC and TADX agree with each other (`customersOf`). TADC against the owner's words: B5; TADX against
TADS Q41.1161: B7. Departures from the design are declared, but for N1.

**5. TADX.** No winner without enough data: 7 counted days, 200 views each and 20 hits hold in code outside
this track, and nothing is handed in before 7 days count. Staff can start with `anyway: true`, not win by it.
A winner raises no budget or limit; the one raising change is switching an ad on, through claim and guard (B7
is about a person's decision, not a limit). Statistics: "It holds ... no statistics" is true of the table
only. The folder has a sample-size formula (`enough.ts`) and a second `compareRates` at z 1.64
(`leads-worse.ts`). Neither names a winner, both are explained: acceptable.

**6. Scale.** 5,000 tenants: about 14 small scans a minute when quiet, about 83 when all are busy; sending is
1,000 tenants per 5 minutes; both are plausible with one worker and measured (KAD27, KAD31). No normal page
runs code of either track; deleting a record queues one more background job. No measured number exists yet.

**7. A builder following the text would get wrong or could not build:** B1 (which leads), B3 (literal
halving), B4 (no column), S3, S4, S7 (no answer in the table), S11, S13.

#### The places the writer named

| Place | After my reading |
| --- | --- |
| Q41.1705 | cursor, epoch and overflow hold against `change-feed.ts`; the full pass does not: S5 |
| Q41.1713 | locks and order hold; consent of other leads and `maybe_taken` do not: B1, B3, S7 |
| Q41.1714 | holds |
| Q41.1715 | lost answer holds; the foreign dataset does not: B6 |
| Q41.1716, 1717 | open: B3, S2 to S4 |
| Q41.1718 | holds |
| Q41.1719 | open: B4 |
| Q41.1811 | early decisions are closed; the end of a test is not: S11 |
| Q41.1812 | holds |
| Q41.1815 | order, wish number and claim check hold; the repair case does not: B7 |
| Q41.1822 | holds |

#### Not checked

- No code of TADS, TADI, TADP, TADA, TAB2 or TAB3 as built; only specs, the design and some step plans.
- No page of a platform was opened: 48 hours, Google's replacing key, what Meta's list shows.
- The simulation figures (2.2 to 2.7 %, 85 %) were not run again; the sample sizes at 5 % and 2 % clicks
  were recomputed and agree.
- Part 45, part 39 and part 44 were not read; the first review's own report was not available to me.
- Step sizes, model choices and the texts for `docs/`.

## The bindings, reader A: common part, Meta, Google

### Review A: common part (Q41.1501-1519), TADF2 (Meta), TADG2 (Google)

Read at origin/claude/specs-bindings bcb6f0144; TADS branch e9f327121; TADH 783d0a829; TADK 10c66fffe; TADG 497b3b327; TADY ae706f4b4.
Reading only; no test was run. Part A is byte-identical in all five specs (same md5 of the text between the marks).
"accounts.ts" = packages/server/src/advertising/transport/accounts.ts on TADH's branch.

Verdict: Part A is right in direction and safe on approval and on tenant isolation, but four points of it must be sharpened before TADS
builds from it (B1-B3, B5), and the hand-in of the shared ground cannot work as written (B4).

#### 1. The writer's five claims

(a) HALF TRUE.
- True: TADS Q41.1108 says "`objects` is given when `accountOf` is null **and always at Microsoft**". createAd names the account, so nothing
  would be given, and accounts.ts:724-732 answers `objects_missing` for role `identity`. Holds for Meta, TikTok and LinkedIn (an
  organization URN is an identity too; Part A names only Meta and TikTok).
- False as a statement about the plan: Google changes are NOT refused today. Every Google change names `customers/<n>`, names no identity, so
  with no `objects` line 732 answers FINE. They would be refused as `other_object` (718-719) only once `objects` is always passed with
  composed ids. So `namedAs` is made necessary by Part A's own first sentence. The text of Q41.1519,1 is right; the summary "as TADS plans
  it ... every Google change" is not. TADH's answer to the coordinator is confirmed line by line.
(b) TRUE. TADS Q41.1104,4 "`setEndDay:<n>`". A position over "ad groups not removed" skips one after a removal. (That key also breaks TADS's
  own key format `^[a-z][a-z0-9_]...`: capital letters.)
(c) TRUE. TADS Q41.1121 "claims the route `page` where the platform is Meta"; an agency's sign-in lists several customers' accounts.
  Safe. Cost: who claims first holds it; staff settle a wrong claim.
(d) TRUE and as narrow as it must be (TADL2 Q41.1588: one platform, kind, key, operation, input; three reads of this run under 60 s; one row
  under the group; word DRAFT; stops read again; `partial` keeps the money counted). BUT Q41.1519 does not contain it: only Q41.1508,2
  mentions it. "The chain session hands this text over" would lose it. TADS says it takes Q41.1588 itself: fine, write the reference in.
(e) TRUE. TADS Q41.1135,3 takes the end from ad groups for Microsoft (and LinkedIn) only; Meta's `stop_time` proves no end (notes.ts:66).
  TADSS15c already writes "the latest of its ad groups"; one function should serve both.

Approval: no addition skips one. Every wait returns through the claim and `guardChanges`.

#### 2. Coordinator's question: bare ids and composed ids

Two TENANTS' parts: cannot pass, provided (i) `owned` reads only rows of this tenant and account and (ii) the account check stays before it.
checkTenant compares every account the request names with the row first; at Google the account stands in every resource name. At Meta an
object-only request has no account, so there `owned` is the only defence; Meta's ids are not composed.

Two ROWS of one tenant: yes, that can pass.
- If `owned` is asked per bare id: rows `22~44` and `33~77`; a request for `adGroupAds/22~77` has 22 and 77 known: FINE. The door flattens
  `a~b` (readResource) and cannot see the pair.
- Worse, because it moves money: campaign 12 with budget 9 of campaign 15. Google's `setBudget` changes budget 9 AND ties campaign 12 to it
  (ads-wire-google/src/change.ts, setBudget). Same tenant, but the guard judged only campaign 12.
- "Our ids first, then the parts" (Q41.1519,1; TADSS10a) does NOT close it: `sameId` compares only the number before the first `~`, so
  `12~9~S` counts as known because `12~3~S` is stored, and `namedAs` of the id PASSED then lets 9 through.

#### BLOCKERS

**B1 (Q41.1519,1; before TADSS10a, 10b).** "the core first checks **our** ids with `owned`; only when all are known does it hand the door the
texts of `namedAs` for them". Replace by:
 1. For each id of `objectIds` the core finds ONE source: a stored text of this tenant and account equal to it, or an id this same change
    recorded (a create's answer, or a read of the same object in this run). A match by `sameId` alone is no source: `12~9~S` against stored
    `12~3~S` passes only when this run's own `read_budget` of that campaign gave `12~9~S`.
 2. The door gets `namedAs` of the SOURCE's text, never of the id the binding passed, and never looks up a part by itself.
 3. The core checks that each text of `namedAs` is a whole part of that id; else `wrong_account`.
 4. A changing step names at most one composed id (one for which `namedAs` gives more than one text). This stops mixing `22~44` with `33~77`.
 Cases: ad of another row under this group; budget of another campaign; swapped budget with and without this run's read; two composed ids.
 No change at the door; it must not split `~`.

**B2 (Q41.1519,4 with Q41.1503; before TADSS10b).** "A change that `refuse(...)` ended (`onError` gave no verdict) raises no alarm
`our_mistake`". But `refuse` is "an `ApplyStep` whose `build` throws a `TypeError` with a `WireError` as `cause`", exactly what the wires of
Meta, Microsoft and TikTok throw themselves (TADS Q41.1109, first line). The core cannot tell the two apart: either real wire mistakes lose
their alarm, or our refusals raise one, count for the breaker and do not pause. Give the refusal a mark of its own (an own error class) and
put it into TADS's core: it belongs to Part A, not to `platforms/shared/refuse.ts` of TADF2S08. Say too that "to lower something" is the
kernel's rule (pause, budget or end day that does not raise; guard.ts `isLowering`), else a refused lower BID at Meta (`bid_not_confirmed`)
pauses the campaign.

**B3 (Q41.1519, `raises?: true`; before TADSS09a).** "An operation outside `AdsWire.operations` that raises. Compared with `raising.ts` by a
test." Fail-open: a forgotten `raises` on an extra makes a spending request look like setup, and `assertOrder` lets it stand anywhere. Make
the core decide: a step whose operation has `effect: 'change'` and is not one of `wire.operations` must say `raises: true | false` and
carry a `name`, else it throws before anything is sent.

**B4 (Q41.1503; before TADF2 starts).** "hands it in as a pull request of its own **from its own branch** ... then it goes on". Against the
project's rules: autobuild/CHAIN.md, "Folders": a track's plan.json, state.json, steps "never reach `main` at these paths"; COORDINATION.md
section 3, 2: "**Not at the head:** ... do not push to the branch. Wait." A half-built track branch in the lane either carries its run files
into main or freezes the track. Make the shared ground a track (or at least a branch) of its own with its own archive. That also answers
"what if TADF2 is blocked": nothing in it needs Meta. The other four specs have no steps for it, so naming another lead later leaves work
without steps.

**B5 (Q41.1519, "Who builds it"; before the hand-over to TADS).** "before TADSS07b, 09a, 10b and 17 are built" is too short. The text also
touches 09b (facts, `findPlace`), 10a (`owned`, report ids), 11a/11b (routes, identity, names), 13/14 (end day), 15c/16 (`partial`,
`asset`), 20b (`shareLeftMinor`), 24a (breaker). TADS's own list to the coordinator covers all but 20b: `shareLeftMinor` has no step there,
and without it no managed Meta campaign ever starts (Q41.1548,9: "Null in a managed account: `not_confirmed`, no start").

#### SHOULD

**S1 (Q41.1502) registration after the first pass.** "never false again" and "A new API version keeps the binding registered". So after a
version change, or when a money point later reads `differs` or a new one is added, RAISING goes on on unread facts. Keep the binding (pauses
need it), but let the claim refuse raising changes while a money point is not `confirmed` for the wire's present `apiVersion`.
Otherwise question 3 is answered well: the live tool writes the file on a staff machine, a commit carries it, only `development` and `test`
(LOCAL_ENVS; an unset APP_ENV is not local) register without it. A deployment cannot do it by mistake unless APP_ENV is set to one of these.

**S2 (Q41.1549) Meta cannot go live without having spent.** `cap_restart` is in `money`, and Q41.1557 says "needs an account that has already
spent; with a new one the tool says so and leaves it open". Decision 8 takes `bid_unit` out for exactly this reason ("Else Meta could never go
live without spending first"). TADF2-1 does not tell the owner. Say in HUMAN_TODO that an own account with past spending is needed.

**S3 (TADF2-2) no way to confirm `bid_unit`.** The tool prints "costs money, not part of this check" and the frame refuses activation, so no
command can ever set it. Fine as a refusal, but name how the point is written later.

**S4 (Q41.1519,3) `onError` is asked for too many classes.** Only `auth` and `billing` are excluded. A verdict on `rate` or `quota` skips the
hold of the account; one on `conflict` ends a create that exists instead of reading it back by its marker. Allow it for `invalid`,
`permission`, `policy`, `notFound` only.

**S5 (Q41.1531,6) a refreshed Performance Max ad.** "a new ad group **key** in the plan ... TADA writes these versions". TADA's Q41.1426 says
the opposite: "**the same ad key holds the new text**". Built literally: a lone `create_ad`, refused as `asset_group_needs_new_group`, by
Q41.1534 without alarm; the old text runs on; TADA's `swap` retries up to 14 times and only then alarms. TADA must be asked now
(it is being built). The kernel allows it: 20 ad groups, one ad each.

**S6 KPI numbers.** KAD26-31, 43 mean the same in all five bindings (one text). But A3's "TADO has 32 to 35, TADC 36 to 38, TADX 39 to 42" is not
yet true: origin/claude/specs-tado still uses KAD26-29, specs-tadc-tadx KAD26-32. Those specs must be renumbered before they are built.
KAD44-46 (TADB2) and 47 (TADG2) are not used by others in what I searched.

**S7 (Q41.1537/1541-1543) the Business Profile is a track of its own.** S04, S05, S16, S17, S18 use nothing of the binding and touch the
connector framework, workflows, `tenants.close` and TADA. It is ordered (Q41.20) and a separate connector is right (revoking would cut
Google Ads), but inside TADG2 it holds back or is held back by ads. Split it: 5 steps that need only main (S18 also TADA).

**S8 `not_confirmed` can open the breaker for everybody.** TADS Q41.1137 counts every failure but `rate`, `quota`, `auth`, `policy`. Meta's
`check_cap` and `check_end_days`, Google's `check_start` end `not_confirmed` when a person changed something or a cap is missing: more than 20
in 10 minutes stop raising at that platform for all. Exempt a failed check before a start; nothing was sent.

**S9 step size.** S06 lists over ten core files and nearly all members; "at most about 770 lines ... a dozen files" (A4) will not hold. Moot
once TADS builds it.

#### NOTES

- N1 Google Q41.1533,2: `read_budget:2` and the second refusal can hardly happen: Q41.1519,8 drops reads of older runs and a run has 17 useful
  seconds. Delete them.
- N2 Q41.1519,8: a start whose three requests never fit one run begins again without end, and `paced` never counts. Safe, but unseen: add an
  alarm after some hours. The same for `wait`, tried every 24 hours without an end.
- N3 Part A could be smaller, not by much. Members used by one binding only: `idsOf`, `whenFine`, `joined` (Google), `findPlace`, `phones`
  (Microsoft), `identityRefusal`, `markerSettleMinutes`, `language`, `holds: 'account'` (TikTok), `identityNames` (LinkedIn), `shareLeftMinor`,
  `payerName` (Meta). `whenFine` and `identityNames` are comfort and could go; the rest is needed.
- N4 Migrations: 4195 and 4196 stand on no branch; 4195 lies in TADV's block (design: 4190 and the nine after it), TADV uses 4190-4192. Free.
- N5 4108: no double claim any more. On TADY 4108 is `ads_charges.paid_at` (SPEC line 6 and TADYS09d) and PLAN_REVIEW line 146 says "The
  hardening migration would now be 4109". Line 93 there still says 4108; line 141 withdraws it. No 4108 file exists yet.
- N6 Google `linkBilling` through the tenant's door with no `objects`: passes checkTenant and reach.ts as the spec says. Its five conditions
  in `callWire` are the only guard; keep Fable review 1 on it.
- N7 The own pace key for Data Manager is needed: noteAnswer stores a 429 on the account; a wait the platform names holds safety requests too
  by TADH's comment ("waits out at most 60 seconds of our own doubling").

#### Money, per platform

- Meta: no hole found. Campaign made PAUSED, budget sharing off, Advantage audience 0, strategy always sent, ad sets always with an end, no
  start without a cap read back. "No start without a cap" plus "no bid with an amount" is enough as a second net behind the guard, and
  testable with the speaker; the true unit and restart behaviour only by S2's live check. Raises after the start are held by the guard alone
  if a later cap fails; the spec says so.
- Google: no hole found. Own budget (`explicitlyShared: false`), PAUSED, end day always, shared budget refused, start checked against the
  judged row. There is NO hard limit at Google until invoicing: the guard and daily pauses are all. The spec says it plainly; the owner's
  "never past the money received" rests at Google on the kernel's margins.

#### Isolation

No way found for one tenant to reach another's account, Page, form or target through Meta or Google, given B1. Identities only from this
connection's list, claimed by route; Google targets inside `customers/<own>`; Meta datasets only from the account's own list; the closed list of
`fields` (Q41.1552,3) closes the known hole for connected accounts, reach.ts for managed ones.

#### Steps of TADF2's shared ground once TADS builds Part A

- S05 stays (names; check that all points are there). S06 falls away.
- S07 falls away for TADS's files; NOT for TADM and TADI: the Page route claimed with `namedAs`'s text on TADM's side, TADI's route
  clean-up at TikTok and LinkedIn, needs and texts. Ask those two tracks, or keep a small S07.
- S08 stays without `refuse.ts` (B2). S09 stays; the third argument of the fake (`fake.ts`, `page.ts`) can be asked of TADH now, since it is
  not merged: then no binding edits the door. S10 and S11 stay and can be one step if size allows; S12 stays.
- S13 stays but shrinks to S08-S12: the Fable review of Part A belongs to TADS's steps.
- So 6 to 7 steps (S05, S08-S13) remain, as a track of their own (B4). S14 stays. S15 loses the end-day function; the cap rules (newest cap
  only, start waits 15 minutes, cap with the first launch, daily reread) stay unless TADS takes them.

Free before TADM: TADF2 S01-S04 truly free (its wire is in main). TADG2 S04, S05 free; S01-S03 wait for TADG, which is not in main yet.
S08-S12 need TADS; TADM only for the managed cases and `start`.
120 against 42 steps: the additions are explained and I found none that is invented or built elsewhere, except S06/S07 now. Mergeable:
TADF2 S26+S27 into one review if the Fable budget is short, S29+S30; TADG2 S07 into S08, S25+S26.

#### Not checked

TADB2, TADT2, TADL2 beyond what Part A cites (Q41.1588-1590, Q41.1578-1579); platform documentation (every "confirmed on Meta's/Google's page"
is unread); EUROPE/NEAR_EUROPE lists; the KAD30 numbers; TADC's and TADI's specs beyond single requirements; part 39's hand-over text itself;
the full TADM spec; all wire files (I read Meta's change, campaign, bid, account-of and Google's change, ids, campaign); no code was run.

## The bindings, reader B: Microsoft, TikTok, LinkedIn

### Independent review B: TADB2 (Microsoft), TADT2 (TikTok), TADL2 (LinkedIn)

Read at: specs `bcb6f0144`; door TADH `783d0a829`; kernel TADK, wire TADB and TADS from their branch heads; LinkedIn and TikTok wires, `origin/main`.
Short names: `accounts.ts`, `reach.ts`, `request.ts`, `platforms.ts` = `packages/server/src/advertising/transport/` on TADH's branch.
"Run" = I ran the real `checkAccount` and `staysInAccount` in a scratch copy, with sample requests I wrote and `secrets.ts` stubbed. Everything else is from reading.

#### Verdict
None of the three may be built from as it stands: one blocker each, all with the same cause. The specs read the door at `576191d8`. `reach.ts` (`staysInAccount`, run for every **managed** account, `index.ts:137`) came in the later commit `783d0a829`, and no spec mentions it. All three fail closed: nothing leaks or overspends, but managed accounts cannot work. I found no way for a binding to start or raise spending without the guard.

#### Blockers

##### B1. TADT2 Q41.1579, 1: the change to `identity_authorized_bc_id`
Quote: "`identity_authorized_bc_id` moves from `identity` to `manager`. It must then equal the account row's `parentExternalId`, and `listIdentities` of our BC passes." (also B1: "Q41.1519 point 1 brings the first through, Q41.1579 the second").
- **What happens at 783d0a829 (run).** With the change, `checkAccount` accepts both the ad and `/identity/get/` with our BC. `reach.ts` then refuses both, because its `tiktok` rule rejects any id of role `manager`. So the list does NOT pass, and **every ad of a managed account is refused too**: Q41.1578, 1 allows only `BC_AUTH_TT:<id>:<our BC>` there.
- **Is TADH's leak real?** Yes as a danger of the requirement, not live in today's code. `checkAccount` alone would let the list through with OUR token, and only `reach.ts` stops it. A builder who follows the sentence must loosen `reach.ts`, and then it is open. TADT2 itself says what comes back: "`listIdentities` there shows all TikTok accounts linked to our BC" (Q41.1578, 4); so does TADM Q41.1233 ("other tenants' too"). The names would reach our server; no spec sends them to a tenant's screen.
- **Connected accounts** use the tenant's own token and do not pass `reach.ts`. There the move to `manager` is right.
- **Is TADH's proposal sufficient?** The direction is right, four things are missing:
  1. The ad must still get through: `reach.ts` needs an exception for exactly `POST /open_api/v1.3/smart_plus/ad/create/`, member `identity_authorized_bc_id` in the body, equal to the row's parent, `vouched` true. No other path, never in a query.
  2. `sendManager` has no row for it. TADM Q41.1212 adds three rows and `/identity/get/` is not one, so TADM's own check (Q41.1233, "only when that list has it") cannot be sent by anyone. Needed: `GET /open_api/v1.3/identity/get/`, target `account`, always, `shared`.
  3. That row alone would break the connected way: `checkDiscovery` refuses every path of the manager's table that is not in `DISCOVERY_SHARED` (`accounts.ts:434`, `777-783`). The path must be added there, or a tenant can no longer list its own identities.
  4. "Filter by owned identities" is not enough at the first link: the identity is not owned yet. The core must compare the list with the ONE id staff entered for this tenant's request, whose route is free or already this tenant's, and give back only yes or no.
- **Text to put in place of Q41.1579, 1:** "`identity_authorized_bc_id` has the role `manager` and must equal the row's `parentExternalId`. In a managed account it may stand only in the body of the Smart+ ad create, with the identity vouched for (`reach.ts`). `/identity/get/` with our Business Center stays refused at the tenant's door, in every version. TADM asks it through `sendManager` (a row of its own, also in `DISCOVERY_SHARED`), compares the answer with the one id staff entered for that tenant, and keeps, logs and returns nothing else. Attack cases: the list asked through `sendWire` for a managed row; B's identity in A's answer; the BC in the query of the create."
- Q41.1579, 3 ("A test runs TADH's `checkAccount` over every request of every case") must run `staysInAccount` as well. That gap is why this was not seen.
- (a) `call_to_action_id` as `object`: right and stricter.

##### B2. TADB2 Q41.1568 and Q41.1569: two services the door refuses for managed accounts
Quote (Lines this track adds): "the host `adinsight.api.bingads.microsoft.com`; without it `stopAutoApply` cannot be sent". And Q41.1569, 6: "**Which door.** `sendWire`, the tenant's."
- Run: for a managed row `reach.ts` returns false for `AutoApplyOptInStatus/Set` and for insertion orders search, add and change. On `clientcenter.` it allows only `/CustomerManagement/v13/Account/Query`; outside `campaign.` it allows only that and the two report paths.
- Effect: `readAutoApply` is "always" sent before `campaign` (Q41.1559), so **no campaign can be made in any managed Microsoft account**. The hard limit can never be set either, and it exists for managed accounts only.
- Fix: name `transport/reach.ts` in the table and in Fable review 1, with exact entries:
  - `POST /AdInsight/v13/AutoApplyOptInStatus/Query` and `/Set`, account header required.
  - `POST /CustomerBilling/v13/InsertionOrders/Search`, only with one predicate `AccountId` `Equals` the row's account. Without it the answer may hold other customers' orders.
  - `POST` and `PUT /CustomerBilling/v13/InsertionOrder`, only with `AccountId` in the body; for `PUT` also `vouched`.
- TADH's point about "objects must be given" (`accounts.ts:729`, only `campaign.`): the Ad Insight requests as specified name no object, so the host needs no such rule. It is the **billing `PUT`** that names an order `Id` on `clientcenter.`, where the rule does not hold today.
- Exact path and body: the paths are named (Q41.1558 table; billing ones shortened with "…/"). The Ad Insight **body is not**: only five names, and "Not verified" says its form is open. S02 must fix one form in a fixture before TADH reviews the entry.

##### B3. TADL2 Q41.1586, `imageState`
Quote: "`GET /rest/images/{urn}`; 200". Run: refused for managed accounts. `LINKEDIN_PATH` ends at `images`, with nothing behind it. `image_ready` stands before every `create_ad` with a new picture, and the wire's ads need one, so **no ad can be made in a managed LinkedIn account**.
Fix: `images/<urn of an image>`, GET only, `vouched`. `organizationsLookup` is refused there too; harmless while only discovery with the tenant's own sign-in uses it, but the spec must say it is never sent for a managed row.

#### Should

**S1. TADT2 Q41.1576, 4: the reach of an unknown budget is wrong, and staff are not told.** Quote: "The guard then refuses every raise in that account (`unknown_budget`)". The kernel refuses raises in **all accounts of the tenant, at every platform** (`packages/ads/src/guard.ts:711-737`, `isMissing` over `costs.values()`); Q41.1581 of the same spec says so. One active Smart+ campaign of a person's with a self-raising budget in a connected TikTok account stops the tenant's Google and Meta raises too. Microsoft's shared budgets do the same (TADB2 Q41.1567, 3). Safe for money, bad for "fully automatic". Correct the sentence; use the treatment of Q41.1581 (rest of that account's limit) for a person's unknown budget too, or raise a need for the tenant. For our own campaigns add an alarm: today the change only ends `failed`, `not_confirmed`.
 If TikTok never sends the word: `budget_known` is a money point, so `everPassed` stays false and the platform is never registered. Nothing starts and staff see it in readiness. That part is right. The gap is the word vanishing after go-live.

**S2. TADB2 Q41.1559/1568: a reading for information can block connected accounts.** `readTagging` and `readAutoApply` are sent "always", but in a connected account "the tenant's settings stay". A permission error of Ad Insight there ends the create. Say: in a connected account an error of these two reads is noted and the create goes on.

**S3. TADB2 Q41.1570, 1: housing, employment, credit.** Refused, as it must be; but the planner does not know. TADA has a skip reason `category` and I found no rule that uses it for Microsoft; its order for `urgent` puts Microsoft second. A roofing, staffing or mortgage firm would get a budget share whose campaign fails at each launch. Ask TADA for the rule; name it under "asks".

**S4. TADL2: the 21st conversion rule.** Quote (Out of scope): "it could replace TADC's new rules, should its cap of 20 per account ever be reached". TADC Q41.1715 answers: at most one new rule a day and 20 per account, then the alarm `results_target`. After that, wins from newer campaigns have no rule and are not reported. I found no 20 in the wire or its research file: it is written as TADC's cap. The better way is already found (`PUT /rest/campaignConversions/…`): build it as a seventh extra (door path needed), or state the loss and who repairs it.

**S5. Scale: numbers are right, but nothing acts on them.** See below. Q41.1514 only writes the number into the RUNBOOK and HUMAN_TODO.
 - Managed accounts have a brake elsewhere that no spec uses: TADM's `slots.<platform>` (defaults active: Microsoft 20, TikTok 1,000, LinkedIn 1,000).
 - Connected accounts have none.
 - TADO's `ads_quota_near` fires at 80 % of `daily_limit`, which is null for all but Google, so it does not measure this.
 Require: the measured KAD30 number is the ceiling for `slots` plus connected accounts; above it a new account waits with a staff task; an alarm at 80 % of our own pace.

**S6. TADL2 Q41.1588, the exception.** As narrow as its purpose, with one gap. It cannot be used to raise without the guard: it holds only inside a claimed, judged `set_status` of a campaign; the only live child must be a `DRAFT`; `start` alone may follow; a failure is counted in full and paused. The gap: point 3 (budget and end day equal the row the guard judged) is checked only by the binding, though the entry `under` holds both values and Decision 4 says "The core checks the exception, not the binding". Add to the core's list: `dailyMinor` and `endDay` of that row equal the mirror's and are not null; the group and the campaign are `ours`; `state_group` says `DRAFT` or `PAUSED`.

**S7. TADT2S02 is not free.** It edits `W/{index,notes,create-ad}.ts`. TADM edits `src/{transactions,index,notes}.ts` of the same package and writes "TADT2 starts after this track". Let S02 add only new files, with the lines in `index` and `notes` after TADM.

**S8. The batch error that names no entry (Microsoft).** Real: `src/errors.ts`, `byIndex` with `isOpen`; `src/results.ts` note "of several with the outcome unknown". The common part asks for the trait in each speaker; TADB2's own text (Q41.1570, 5; S04; S15) never names it and has no planted fault. Add it to S04 and S15 with the expected result: `unsure` without a click id, sent again with one.

**S9. Common part, for the other reviewer: "the two kinds TADC sends, `qualified` and `won`".** TADC's spec on `claude/specs-tadc-tadx` makes one target of kind `won` and puts `qualified` out of scope. One is out of date. With two kinds the 20 rules of S4 are used up twice as fast.

**S10. Microsoft: a running campaign that loses its places.** Places are read only before a start (Q41.1563). When a person deletes them, our campaign runs worldwide until its next start. Money stays within the budget, but it buys the wrong clicks. Add a daily read of places for active campaigns (3 requests each) or write it down as an accepted risk; also for ad groups with places of their own ("is not checked").

**S11. Work that belongs to TADS.** Not platform matters, yet put behind TikTok's or LinkedIn's name: `created_twice`, pausing a create that came out different (TADT2 Q41.1574, 5; Q41.1577, 5), stops read again between steps, the mirror written from `keep().object` (TADL2). TADS is still building: hand them over now, else four tracks edit `changes/claim.ts` in turn.

#### Notes
- N1. TADT2 Q41.1579, 4 (`objectIds` `[]`, the form asked of `owned` first) is safe: the request names the account and the form is checked before each request. But Q41.1509 wants every named id in `objectIds` "for every step of every case"; name this exception there.
- N2. `day_of_row` is a money point and needs a real click at a special hour. Microsoft cannot go live until our own account has run ads by hand. LinkedIn's `figures_unit` also needs an account that has spent. Tell the owner early.
- N3. A places file above 8 MiB packed means no Microsoft campaign ever (`places_not_ready`). The spec calls the size "a hope". Ask staff for the size first.
- N4. TADL2's KAD30 table leaves out accounts watched every 60 minutes: 24 instead of 8 requests, 51 a day, above the 43 that 5,000 accounts allow. The other two specs count this.

#### The questions
**1. Money.** Microsoft: the order is as the wire asks, stricter than needed ("no other row exists"); a missing place, 4526 or an empty list never starts; `{}` is `unknown` and read back; insertion orders only with `billingId` and a confirmed point, and the kernel refuses a cap in a connected account (`isTheirCap`). TikTok: S1; the credited account is compared by TADM's `targetOf`, the `sendManager` target and the live lock `transfersPassed`; for unlisted spending the kernel takes a lifetime item as known, so other accounts pass and the sum stays within the limits. GMV Max is invisible and the spec says so. LinkedIn: S6; `setGroupTotal` is built, not used, and the guard relies on nothing.
**2. Isolation.** No live leak found; B1 is the one requirement that would open one. TikTok identities are claimed for one tenant by their bare id: who claims first keeps it, staff settle. LinkedIn receipts: TADL2 rightly leaves the key to TADI Q41.1602 (`submission_key` = `at` in milliseconds). Two submissions collide only when LinkedIn gives the same id AND the same millisecond.
**3. Leads.** Without TikTok's notification a tenant loses speed, not leads: 10 minutes instead of seconds, longer above 266 forms, with TADI's alarm `leads_behind`. Automatic plans never use TikTok for leads (TADA: "at TikTok always, because its forms are made by hand"), so this touches forms made by hand. Results: S4, S8.
**4. Scale, recomputed.**

| | Arithmetic | Result |
| --- | --- | --- |
| Microsoft | 68+32+16+2+3 = 121; 216,000/121 | 1,785: right. Near a limit 185: 1,167, right |
| TikTok accounts | 345,600/58.6 and /66.6; mean 73 | 5,900 / 5,190 / 4,730: right |
| TikTok forms | 9 x 144 = 1,296; 345,600/1,296 | 266: right |
| LinkedIn | 216,000/(144+6) | 1,440: right. Reading 216,000/35 = 6,171 |

 All are estimates from specs. Measurable by KAD30, which passes from 1,000 tenants on. What happens above the number: S5.
**5. Steps.** Nothing invented. Beyond the design's 8 each: wire extras, speaker, cases, two reviews, live check. TADL2S07 and S08 shrink or vanish if TADS takes the lines (S11). Could merge: TADB2S14 with S15 (Microsoft has no leads), TADB2S02 with S03, TADL2S02 with S03. Keep apart: everything on money.
 Really free: TADB2S01 and S05 now; S02 to S04 only from TADB's branch, since the Microsoft wire is not in `main`. TADT2S01 and S03 yes; S02 no (S7); S04 for leads and results, its transfer part only in half without TADM's extras. TADL2S01 to S04 yes.
**6. Numbers.** KAD44 to 46 only in TADB2; KAD26 to 31 and 43 shared as said. 4197 and 4198: no other use found on the branches searched. `platform/4197` holds no tenant data, so the platform schema is right and no key by tenant is needed; `tenant/4198` only widens a check on an existing table. No SQL joins both schemas. Not measurable as written: "opens" of B2 and B3 until the door has the paths.
**7. Asks to other tracks.**

| Ask | Really missing? | Judgement |
| --- | --- | --- |
| LinkedIn `DELETE` | The method is allowed (`request.ts:17`); only the pair in `RESTLI_METHODS` is missing (`request.ts:27-32`), used for an ad alone | TADH is right; needed, safe. The path passes `reach.ts` (run) |
| Host `adinsight…` | Missing (`platforms.ts`, `connectors/types/microsoft-ads.ts`) | Needed, safe when added last (`store.ts:289` compares `fixed[0]`); not enough: B2 |
| `call_to_action_id` | Missing (`accounts.ts:83-90`) | Right |
| `identity_authorized_bc_id` | Is `identity` (`accounts.ts:86`) | B1 |
| `reach.ts` for all three | Not asked | B1, B2, B3 |

**8. Literal building.** B1 to B3, S1, S7.

#### Not checked
No vendor page opened; no platform fact confirmed. No test suite, KPI or migration run. Q41.1581's figures read from the kernel, not run. Part A, Meta and Google only where needed. TADS and TADM are largely specs, so claims about their code cannot be proven yet. The LinkedIn and TikTok wires were read in part, the insertion-order pages only through the research file. Step sizes (770 lines) not estimated.
