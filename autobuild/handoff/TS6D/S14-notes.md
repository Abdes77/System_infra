# Notes for TS6DS14 (read at commit a8ca83b199, 31 December 2026)

By reading only: no test, typecheck, lint, frozen check or KPI was run. "SUSPICION" = read in the code, not proven.
Line numbers with `~` are approximate.

## 1. Brief and checks: what is no longer right

**Check 5 of plan.json (the comparison of `packages/db/src/copy`)**
- It takes the newest commit matching `^TS6DS13c: `. Today: cd66031adf `TS6DS13c: 13b built` (14:54:37Z). `copy/` is unchanged
  from there to a8ca83b199, so the check passes now.
- When 13c closes, `ab.mjs` adds `TS6DS13c: <title>` and later `TS6DS13c: review` (lines ~1172, 1311). An engine repair
  made in that review, after the full reading (14:34:38Z), would then be inside the baseline and never be measured.
  **Correction: use `^TS6DS13c: 13b built` in both places of the check** (13c's own checks already do).
- With no match (shallow clone) `git diff --quiet -- path` compares with the index and passes silently: require a non-empty
  hash. New untracked files in `copy/` are not seen by `git diff` either.
- S14 will change `copy/hooks.ts` (section 2). So the full `pnpm kpi:move --gate --log` (1,000,000 records, ~21 min) is
  needed, after the LAST change in `copy/`. Plan it at the end.

**The test check (timeout 1500 s)** lacks paths that the brief's own "Done when" names:
`packages/server-admin/test/tenant-access`, `packages/server/test/share`, `packages/server/test/regions`,
`packages/server-admin/test/lifecycle/archive.test.ts`. Since main, also worth adding: `tools/portal`,
`packages/server/test/advertising/funds`, `packages/server/test/automations`, `packages/server/test/personal`,
`packages/server-admin/test/lifecycle/advertising.test.ts`. For scale: 341 files took 554 s in merge 7.

**The other checks** (Verify line, review line, both `frozen.mjs`, lint, typecheck, check, K1): I saw no reason for any to
fail. The merge-7 report has `frozen.mjs --reviewed` at exit 0 after the commit.

**Names and lines in the brief**
- All paths exist. The "known red" names are shorthand without `.test.ts`; KINB9 is in
  `packages/server/test/inbox/ai/kpi.test.ts`. Not checked: whether each is still red after ac70546eec, which itself
  repaired some tests. Take the list anew from the first full verify.
- Correct: `hooks.test.ts` 102-109, 162; `schedule.test.ts` 178; `moves.test.ts` 402, 430; `import-schedules/fire.ts` 290.
- "Every merge" for the reviewer: add `TS6D-merge-main-7.md` + `.review.md`, merges a26a5edab6 and 6024badd3a, and the
  **repairs a8ca83b199, which nobody reviewed yet**. HANDOVER's "owed at closing" for e7da8fba1 is outdated as to reading;
  which model did that review is not stated.
- "A deletion waits for refunds or a move": it now also waits for advertising money (`waitingFor: 'advertising'`,
  `DELETE_FUNDS_WAIT_MS` 1 h, alert `deletion_advertising`). Add to the read list and the attack point:
  `lifecycle/{open-funds,retained,operations}.ts`, `packages/server/src/advertising/funds/**`.
- Part-30 section 9 lists `e2e/hosting-move.spec.ts` and `e2e/admin/moves.spec.ts`: not built here, put off to part 59.
- Design text that needs the narrowed rule: part-30 2.21 "Cross-region" (570-572), 2.23 (603), 1275-1282; part-31 744-749.

## 2. `cross_region`

**Today.** `crossRegionRefusal({from,to,hasFiles,handled})` in `packages/db/src/move-rules.ts` returns null if
`from === to || !hasFiles || handled`. So a tenant WITHOUT files may move from `eu` to `na`. `servingRegion` (`regions.ts`:
`eu`→eu, `na`→na, `ca`→na) is not used. Callers:
1. `move-schedule.ts` ~203 `moveProblems` (always `handled: false`): `moves.schedule`, `db:move schedule`, `drain`.
2. `copy/hooks.ts` `regionContext.refusal` (`REGION_RULE`): `preflight` (each start, resumed run, opening of the window) and
   `beforeSwitch`.
The code is already known to `PATHS` (`procedures/moves.ts:49`) and `databases/alert-rules.ts:62`.

**Change**
- `move-rules.ts`: refuse when `servingRegion(from) !== servingRegion(to) && !handled`, whatever the files; keep the file rule
  inside one serving region (`na`/`ca`). Its own message for the case without files.
- `hooks.ts`: do not open the source for files when the serving regions differ.
- `procedures/moves.ts` `mayLeaveFiles` (SQL `f.region <> d.region as apart`): fetch both regions, decide with
  `servingRegion`, and return before `staffTenantDb` when it is refused anyway; header comment too.
- `tools/db/move.mjs` `scheduleOne`: same. `drain`: it first sets `acceptsNew: false`, then would get one refusal per
  tenant. Between serving regions this is a property of the target: check before `setDatabase` and stop (`OF_TARGET` lacks it).
- `ARCHITECTURE.md` lines 813 and 4260 (the logged look `move`) and the test that names it; a line in DECISIONS that narrows Q30.58 (~19431).
- Known limit, for TS7F: "allowed with a hook" holds at preflight and window only, since the schedule passes `handled: false`.

**Tests**
- `packages/db/test/copy/hooks.test.ts` (main `eu`, other `ca`): the pure-function case `to:'ca', hasFiles:false` → null and
  the last case (162) change meaning; the file cases and the with-hook case still pass.
- `schedule.test.ts` 178-187, `moves.test.ts` 402-428 and 430-458: need main in `na`. The 409 in the last one comes from
  `staffTenantDb`, so it needs two regions of one deployment.
- Pattern to reuse: `twoRegions()` in `packages/db/test/copy/switch.test.ts` ~141-161.
- `packages/server-admin/test/tenant-access/logged.test.ts`, `ABROAD` = region `'logged-test'`, uses at
  1277, 1439, 1813: all three need the look into the source to happen, and the new rule skips it. na/ca does not work, because
  the tenant lives in the shared `main` (`eu`). Idea, NOT tried: in this test process map `'logged-test'` to serving region
  `eu` in `REGIONS`, and remove it after. Never change the region of the shared `main`.
- New: `drain`, `run --id --now` and a resumed run in `tools/db/test/move.test.ts`; `na`↔`ca` without files allowed, with files
  refused, a real move na→ca end to end.

**Is the brief clear enough?** The rule and its three places: yes. Not clear: what "nothing written to the target" means in
the window, how a test gets there, which pairs the old tests take, and `drain`. Text to add:

> **`cross_region`, precisely.** Compare `servingRegion(from)` with `servingRegion(to)`. Different: refused, with or without
> files, unless a hook handles it, and the source is not opened to look for files. Same serving region but different region
> (`na`/`ca`): refused only with files, as today. Decide it in `crossRegionRefusal` only; `mayLeaveFiles` and `db:move` use it
> and do not open the tenant's database when the answer is already no. `db:move drain` asks before it sets
> `accepts_new = false`, and stops with one refusal.
> "Nothing written to the target" is asserted at the schedule and at the first preflight. In the window the target already
> holds the copy; assert there: route and region unchanged, target still `incoming` and never `active`, source `active` again,
> no state `switching`, the move not switched.
> To reach the window, the region must change during the run: at `source read_only` set `platform.databases.region` with
> `session_replication_role = replica` (the trigger `databases_region_fixed` forbids it otherwise), and put it back after.
> Existing tests that need a permitted other region use `na`→`ca` with `twoRegions()` of `switch.test.ts`. `logged.test.ts`
> cannot: its tenant lives in the shared `main` (`eu`). Keep its three looks alive another way; do not drop an assertion.

## 3. Audit row of a member change when a window opens in between

**Today, three separate transactions:** (a) `assertTenantWritable` (`hosting/writable.ts`) asks and lets its lock go at once;
(b) the sign-in library writes in the platform database; (c) `recordChange` (`auth/changes.ts`) writes audit row and event in
the tenant's database. If the window opens between (a) and (c), (c) is refused: the change stays, its audit row is missing, and
the caller gets `TENANT_MOVING` or a reported 500 (`refusedTooLate`). For an invitation the missing event also means that the
mail is never sent.

**Places.** Named by the brief: invite (`procedures/members.ts:372`), revoke (`:397`), leave and accept (`instance.ts`
~789, ~950, ~984), `sso/membership.ts:164`, `scim/users.ts:516`, `routes/sso.ts:219`.
Not named: the later part of `members.remove` (`members.ts:440`, `afterRemoveMember`), `auth/index.ts:348`,
`afterRejectInvitation`, `beforeAcceptInvitation`.

**Options**
1. **Recommended: hold the tenant's shared hosting lock across the library's change.** One `commitChange` whose `apply` calls
   the library and which writes the audit row and event itself. Pattern: `cancelInvitation` in `changes.ts`, with its undo.
   - The library's hooks must write into that open transaction (AsyncLocalStorage). A nested `recordChange` would queue
     behind a waiting exclusive `setHosting` until its 1 s lock timeout, and take a second connection place of the tenant.
   - Cost: a tenant transaction stays open during platform writes. Left over: the tenant commit fails after the library
     committed; that needs the undo, or option 2 for that case.
2. Write the intention first, repair later: pattern `scim/provision.ts` (`scim.access.remove`, `recordLost`). Survives a
   crash; needs a job, and the row comes late.
3. Undo the change on refusal. Fine for an invitation, not for leaving or accepting.
4. Leave and document: contradicts REQUIREMENTS section 9.

**Test:** at the seam between (a) and (b), and between (b) and (c), start `setHosting(..., 'read_only')`. Expected: the window waits
and the row exists, or nothing changed at all. One case per place.

## 4. What main brought and neither merge review looked at, by risk

1. **Owner tools that write as `migrator` without the move guard (SUSPICION).** The role skips `hosting.enter`
   (`tenant-db.ts` ~1079), so a write during the window can land in the source after the verification and be lost at the switch
   (same shape as the repaired M1). Neither file mentions `withToolLocks` or `move-guard`:
   - `tools/config/storage.ts --to-documents | --to-rows | --to-patches` (~177)
   - `tools/money/default-entities.ts --tenant` (`repairTenant`, ~170; the online step at 87 is covered by `db:online`)
   Guarded: `feed:reset`, `db:logs switch`, `db:storage revert`, `portal:end-links`, `db:online`. Suggested: a check that every
   writer with `tenantDbFor(..., 'migrator')` in `tools/` uses the guard or stands on a list with a reason.
2. **An outside call is done, then the record of it is refused (SUSPICION)**
   - `connectors/oauth/refresh.ts` `storeSurely`: the vendor already rotated the token (named by the brief).
   - `advertising/funds` PROCEDURES (`setBudget`, `settleVoids`, `attemptCharge`, `payInvoice`, `endTry`): the jobs were
     repaired in the merge, the procedures were not looked at.
   - `refund.ts` `continueRefund`: has an idempotency key, stays `sending`.
   - `webhooks/deliver.ts` `recordOutcome` (~570): the claim is counted, the outcome not; the POST may go out twice.
   - `schedule/calendly-sync.ts`: a new subscription is made at the provider, then `store` is refused.
3. **Last attempt: a hosting refusal taken for a final failure (SUSPICION).** `packages/jobs/src/run.ts` queues a hosting refusal
   again, but only if the handler throws it. These handlers act on `ctx.lastAttempt` first, sparing at most `TenantBusyError`:
   `share/send.ts` (~220, ~440), `jobs/intake-run.ts:152`, `import-schedules/fire.ts:290`, `tenant-payments/look.ts` (340, 424,
   467), `jobs/{print-render:205,reports-export:219,workflows-step:353,formula-recalc:104}`, `inbox/send/job.ts:840` (swallows).
   Harm only if the window closes between the refusal and the closing write; otherwise that write is refused too and the job
   comes again. One shared helper "is this the run's own failure?" would settle all.
4. **Deletion with refunds, advertising money and a move together.** `settleFunds` calls Stripe in `check` and again in `objects`
   without looking at a move (`delete.ts` ~1660-1700). Probably harmless, since a closed tenant gets no new move. Prove all
   three waits at once: `progress.waiting`, `waitingFor`, reopen and cancel, `pastCheckSql`, `keyLostSql`.
5. **Writes swallowed in a window.** `personal/forget.ts` (erasure in batches, may stop halfway: must the caller repeat?
   SUSPICION); `automations/with-version.ts` (`unit_not_stored`: decided and logged); `screens-shared.ts` `noteOpening` (named).
6. **`@settle` still loops, not repaired.** `overtaken` (`run.ts` ~421) is always false for it, as `jobByName('@settle')` is
   undefined; `waitOf` (~557) queues it again every 30 s.
7. **Not read in full by either review:** `lifecycle/delete.ts` (2,004 lines), `retained.ts` (`endWritesUnless`), main's screens,
   builder, workspace app and industry packs.

Looked at, nothing found: every `create table tenant.*` has a policy in `copy/policies.ts`; no new platform table holds a
database id; `billing.webhook_waits` and the jobs `advertising.funds`, `-closeout`, `automations.results`, `personal.sweep` are
repaired; `portal/signin.ts` writes before it mails; `files:move-logos`, `tenant:restore`, `credits:run`, `billing:revenue` do
not run as migrator.

## 5. Already done: only confirm

- New time given while the runner opens the window (TS6DS08b): repaired in TS6DS11a's review (`still: {windowAt}`,
  `window_changed`), with tests.
- Notices by region: TS6DS12 (migration 3031), with na/ca cases. Still to prove: a whole move na↔ca.
- All ten isolation cases of 5.4: `autobuild/reports/TS6DS12.md`.
- Every change of `tenant_moves.state` into `copying` or `read_only` goes through `setState`: holds by reading.
- T11F points (`sourceOf`, `logLink`, `purgeTenantBatch` in `DIRECT`/`OPENER`, `unreachedArchiveRuns`): hold by reading.
- `lockMoveDatabases` for two tenants to one target; the preflight look by key (TS6DS12).
- Merge repairs: `end-links` guard, webhook 503, `keyLostSql` for advertising, four jobs, deletion beside a switch with
  advertising rows, the na→ca switch case.

Still open from earlier reports: `moves.schedule` to another region for a tenant that is `read_only` by its own move answers 500
instead of `open_move` (low; after section 2 only for na/ca); TS6DS07e findings 2 and 3; `db:move run --watch` does not look at a
scheduled move of a closed tenant before its lead time; the note on `max_locks_per_transaction`.
