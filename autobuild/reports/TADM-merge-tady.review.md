# Review of the merge of `main` 37dc321c4c (TADY) into TADM

Reviewed: the merge c97a5df8b3 and the repairs 45e58b8f04, as they lie in lane 4. Only what joining the two sides decided.

## What was looked for

- `packages/server-admin/src/lifecycle/delete.ts`: every place where the two parents differ (the diff of the result against each parent, not
  only the marked conflicts), with `open-funds.ts`, `open-refunds.ts`, `lifecycle/alert-rules.ts` and `procedures/delete.ts`. Whether a
  deletion of a tenant with money of both kinds can pass over either money, cancel or settle something for a tenant it then refuses, hang
  without an alert that sends, forget one wait because the other began, or answer staff with a wrong reason.
- The other files both sides changed (27 without docs/ and autobuild/): every line either side added is in the result, and every line of
  the result that neither parent has is a join that was meant (counts, comments, the two queries of the alerts).
- The failures of the broad run of this lane (`.tmp/m4t.log`: 9 files, 14 tests).

## Found and changed

1. **Serious. A deletion of staff settled the prepaid money, and cancelled the subscriptions, of a tenant it then refused with `ads_money`.**
   `check` asks a deletion of staff about the platforms only when the tenant has a place (`adsMoneyOf`). A closed account loses its place
   (`ads_slot_closed`), so the usual closed tenant with deposits has none: its deletion went on to `holdForFunds`, which ended collection and
   paid back what was left, then cancelled the subscriptions, and failed at the line with `ads_money`. That is the opposite of what the merge
   decided ("a deletion of staff that fails with `ads_money` must not have ended the customer's advertising before"). After `check` nobody
   asked before a settling either (`retain`, `objects`), for an automatic deletion too.
   Changed: `holdForFunds` asks the tenant's database for money at a platform right before every settling (`adsMoneyBeforeFunds`), of every
   tenant; money there ends the slice as everywhere else (`stoppedByMoney`: one of staff fails `ads_money`, an automatic one waits a day);
   no answer from that database is a wait, as when the settling has none. Settling needs that database anyway, so a deletion of staff
   loses nothing. In `objects` the kept rows are no longer written again for such a stop (they did not change).
   Proven by the new test: with the question taken out, the deletion of staff answered `queued` with a refund under way instead of `failed`.
2. **Moderate. After a wait for prepaid money at the line, an export that staff started meanwhile was not waited for.** TADM's rule is
   "whatever a deletion waited for, `objects` waits for an export too", decided by `c.waiting`; TADY's `holdForFunds` sets `c.waiting` to
   null in `retain` once the money is settled, so the deletion went past the line under a running export.
   Changed: the cursor remembers that such a wait is over (`waited`, set where `holdForFunds` clears the wait after `check`, taken away
   at the line); `objects` asks for an export when it waits or has waited. Proven by the new test: without it the deletion ended `done`
   under the running export.
3. **The test that was missing**: `packages/server-admin/test/export-delete/delete-both-money.test.ts`, six cases on a tenant with real rows
   of both kinds and the Stripe stand-in: an automatic deletion and one of staff (tenant without a place) with platform money first (nothing
   asked of Stripe, subscription active, no credit note, `deletion_stuck` and `deletion_due` name it, `deletion_advertising` does not), then
   prepaid money (its own `waitingSince`, `deletion_advertising` after 14 days, the other two silent), then platform money again while the
   refund is open, then neither; platform money that comes in at the line while the prepaid money is settled (both kinds of deletion: mark
   taken back, tenant writable, nothing paid back twice, no kept file written again while it waits); prepaid money that comes in at the
   line while the platforms are settled (back to `retain`, paid back, the export waited for, the last pass holds every row); and
   `tenants.delete`, which answers `ads_money`, then `advertising_refund_open`, then `ads_money` again for the deletion that waited, then deletes.

Nothing else was wrong in the joins: the order in `check` and in `endWritesUnless` (refunds, platforms, prepaid money), `progressOf`, the
three kinds of `waiting`, `refusedIn`, `retain` with TADY's condition, the two queries of `deletion_due` and `deletion_stuck`
(`ads_money` named, `refunds` and `advertising` left to their own alerts), `LIFECYCLE_RULES`, the platform rows of `deleteTenant` and
`settleFunds: false` in the phase `platform`. Each value of `waitingFor` has an alert that sends: `refunds` `deletion_refunds`,
`advertising` `deletion_advertising` (queued and running, staff and automatic), `ads_money` `deletion_stuck` (only automatic deletions wait
for it). No frozen contract file was changed by the merge, the repairs or this review. No file was copied from elsewhere.

## Not changed, and why

- A deletion of staff of a tenant without a place and without prepaid money still cancels its subscriptions before the line finds money at
  a platform. That is TADM's own decision (its database may be away when staff begin), with its own test in `ads-lifecycle.test.ts`.
- `waitingSince` begins anew when one wait replaces the other. `deletion_stuck` names the deletion while it waits for a platform, so
  nobody is left untold; the 14 or 40 days of `deletion_advertising` count from the last time the prepaid money began to hold it.
- A settling more than an hour after the last one reads the invoices again and so changes kept rows: the line then finds `rows` and the
  kept tables are written once more (one pass of `KEPT_ROWS_PASSES`). A deletion that waited a day for a platform at the line pays that once.

## Not verified

- No full `pnpm verify` and no browser suite (lane rule). Run on the final files: typecheck, lint and check (all exit 0), the new test, and
  the test files named under `Ran:`.
- The 13 failures of the broad run outside `lifecycle/advertising.test.ts` are in TADY's engine tests and `experiments/figures.test.ts`,
  whose sources and tests are byte for byte those of main: all are time-outs at the default 5 s under load, or a case right after one in the
  same file. Run again two files side by side, five of the seven pairs passed and `set-budget` with `dispute` timed out again in other cases;
  each of the two passes alone. Not looked into further: they are not of the merge.
- The failure of `lifecycle/advertising.test.ts` in the broad run (`lines` 3, not 2) was the older text of `retain`; it passes on the final text.
- `deleteTenant` called directly (the tools `kpi/revenue-run.ts` and `rehearse/restore.mjs`) settles prepaid money and asks nothing about
  the platforms; no staff procedure calls it so, and it was not changed.
- What the admin screen shows for the reason `ads_money` (the general text of `deletionProblem`) was not looked at in a browser.

Lines for docs/DECISIONS.md:
- TADM merge of TADY review: a deletion asks the tenant's database for money at an advertising platform right before every settling of prepaid money, of every tenant and whoever asked for it (`holdForFunds`, `adsMoneyBeforeFunds`), because a deletion of staff asks in `check` only a tenant with a place and a closed account has none; no answer is a wait, never a reason to settle.
- TADM merge of TADY review: the deletion's cursor remembers that a wait after `check` is over (`waited`, until the line), so that `objects` waits for an export staff started during a wait for prepaid money as it does after the other two waits.

Lines for autobuild/FINDINGS.md:
- TADM merge of TADY review: money at a platform is every deposit that was not refused for certain, a done one too, until TADMS23b; with the order "platforms first" no deletion settles the prepaid money of a tenant that ever deposited, and only TADY's daily closing job pays it back. Check when TADMS23b is built that the two fit.
- TADM merge of TADY review: a deletion of staff of a tenant without a place and without prepaid money cancels the subscriptions and then fails `ads_money` at the line (TADM's own test says so); asking the tenant's database in `check` whenever it answers would end that.
- TADM merge of TADY review: `waitingSince` of a wait for prepaid money starts anew after a wait for a platform came between, so `deletion_advertising` counts its 14 or 40 days from the later day; `deletion_stuck` speaks meanwhile.
- TADM merge of TADY review: `tenants.delete` answers with the reason in `progress.advertising` whenever the deletion is queued with `waitingFor: advertising`, also when this look ended at a running export (TADY's own text).
- TADM merge of TADY review: TADY's engine tests in `packages/server/test/advertising/funds` (`set-budget`, `dispute`, `dodges`, `job`, `paid-days`, `deletion`, `outside-refund`) and `experiments/figures.test.ts` keep the default time-out of 5 s and exceed it under load; a case after a timed-out one in the same file then fails on what that one left.

Ran:
- `git show --remerge-diff HEAD~1`, `git show HEAD`, `git diff HEAD~1^1 HEAD` and `git diff HEAD~1^2 HEAD` of `lifecycle/delete.ts` and `lifecycle/alert-rules.ts`; for the 27 files both sides changed, the added lines of each side that the result lacks and the lines of the result that neither parent has.
- `lane.sh run 4`: `vitest run packages/server-admin/test/export-delete/delete-both-money.test.ts` (6 passed; with both changes taken out of `delete.ts` 4 of 5 failed, then the file was put back).
- `lane.sh run 4`, two files at a time, on the final `delete.ts`: `lifecycle/advertising.test.ts`, `export-delete/ads-lifecycle.test.ts`, `export-delete/delete-advertising.test.ts`, `lifecycle/refunds.test.ts`, `lifecycle/delete.test.ts`, `lifecycle/line.test.ts`, `lifecycle/procedures.test.ts` (all passed).
- `lane.sh run 4`, the files the broad run found red: `funds/dodges`, `funds/job`, `funds/paid-days`, `funds/deletion`, `funds/outside-refund`, `experiments/figures` (passed in pairs); `funds/set-budget` and `funds/dispute` (3 time-outs side by side, both passed alone).
- `flock /var/tmp/tadm-lanes/lock/phases lane.sh run 4 autobuild/steps/phases.sh`: typecheck, lint, check exit 0 on the final files.

Read:
- `autobuild/reports/TADM-merge-tady.md`; `.tmp/m4t.log`.
- `packages/server-admin/src/lifecycle/delete.ts` (the runner and what the merge touched), `open-funds.ts`, `alert-rules.ts` (the diffs against both parents), `operations.ts` and `tick.ts` (creating and claiming an operation); `packages/server-admin/src/procedures/delete.ts`.
- `packages/server/src/advertising/funds/deletion.ts` (its head and `hasFunds`, `fundsUnsettled`); `packages/db/migrations/platform/4126_ads_closed_accounts.sql` (where a place loses its tenant).
- `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`, `delete-advertising.test.ts`, `packages/server-admin/test/lifecycle/advertising.test.ts`, `delete-support.ts`, `packages/server-admin/test/advertising/support.ts`; `packages/db/test/ads-pace.test.ts` (the changed case); `vitest.config.ts` (how a file is sorted); `apps/admin/src/views/tenants/overview.tsx` (the refused deletion).

## Second look: the guard, and main 0a1f28e748

Looked at HEAD 7c986bb480 (the merge of main 0a1f28e748 on top of the review's work).

**The source guard (`packages/server-admin/test/tenant-access/logged.test.ts`).** The entry for
`return await getTenantDb(tenantId, 'admin').read(adsMoney);` is right as `exempt`: `adsMoneyBeforeFunds` is called from one place,
`holdForFunds` of the deletion runner, so no staff request of its own opens the tenant; it reads the same one boolean of the tenant's
deposits and balances; and a deletion that stops there leaves its record in `platform.tenant_operations` as for the other two. The entry
is its own expression (the one of `adsMoneyOf` has no `await`), so each of the two names exactly one place. Nothing was loosened: the old
count `/\badsMoney\b(?!Of)/` of 3 and the new `/\badsMoney\b/` of 4 count the same things plus the one new read (the word boundary already
left `adsMoneyOf` out), the "not exported" and "named in no other file" patterns now take the third name in, and the body of the third is
held to no table name, one opener, that read, a scrubbed error and `return null`. One thing was less strict than for the first caller,
whose line is pinned with what follows the answer: added two lines that pin `if (money) return stoppedByMoney();` and the wait when the
database gives no answer. Not run (the lane's own run is under way); the pins were checked against the text of `delete.ts` by a script
that does what the test does, all true.

**The merge of main 0a1f28e748.** Five files had conflicts, all tests with lists or counts, and each holds both sides (the groups of
the staff contract, 66 restore with `ADS_KEEP` in the others, the inputs of both sides in `no-record-data`, both `CF-8` cases with the
closing braces between them, the guard). For the 26 other files both sides changed (without docs/, autobuild/, the lock file and the
count baseline): no added line of either side is missing, no line is in the result that neither parent has, and main's change sits in
the same context as on main (its diff against the base equals the diff of our parent against the result, two lines around each place),
`packages/**/src` first: `api-contract-admin` (`contract.ts`, `index.ts`), `api-contract/src/index.ts`, `db` (`contract.ts`,
`platform-api.ts`, both schemas, `tenant-tables.ts`), `server-admin` (`audit.ts`, `lifecycle/export-columns.ts`, `procedures/index.ts`),
`server/src/index.ts` and the three locale files. No doubled key in the locale files, in `client-role.extras.json`, in
`TENANT_COLUMNS` (155) or in `TENANT_TABLES` (168). Main's part is the personal layer (`personal_switch`, the cut of a restore's
counts in the export); it meets nothing of `lifecycle/delete.ts`, the alerts or the advertising code. No wrong join found.

Not verified here: no test and no phase was run in this second look; typecheck, the list tests and the guard are left to the lane's run
(`.tmp/scans.log`, `.tmp/m5.log`). Left in the working tree, not committed: the two added lines in `logged.test.ts` and this section.

Ran:
- `git diff HEAD^1 HEAD -- packages/server-admin/test/tenant-access/logged.test.ts`; `git show --remerge-diff HEAD -- packages tools/test` without the count baseline; for the files both sides changed, the three comparisons named above and the check for doubled keys.

Read:
- `packages/server-admin/test/tenant-access/logged.test.ts` (its head, the entries of `lifecycle/delete.ts`, the guard cases); main's diff of `audit.ts`, `export-columns.ts`, `procedures/index.ts`, `platform-api.ts`, `db/src/contract.ts`, the three `index.ts`.

## Third look: main ce3475a2dd and the exports

Looked at HEAD fef4125781 (parents 86684f2f3c ours, ce3475a2dd main; base 0a1f28e748) by reading only: no test, phase or typecheck was run.

**The merge.** Nothing wrong found, nothing changed.
- Files: every file main changed alone (153) is in the result as on main, every file we changed alone (424) as on our side; no file of
  either parent is missing but `autobuild/specs/TIP10/SPEC.md`, which main moved to `autobuild/archive/TIP10/SPEC.md` (there in the
  result); the result holds no file that neither parent has.
- The eight files both sides changed: no added line of either side is missing and no line stands in the result that neither parent has
  (but the two meant ones of the baseline); the line counts add up in each (`docs/DECISIONS.md` 18,825 + 264 + 114 = 19,203,
  `docs/ARCHITECTURE.md` 17,030, `docs/THREAT_MODEL.md` 2,210, `autobuild/FINDINGS.md` 1,028, both locale files 9,763, the lock file
  12,992). `docs/DECISIONS.md`: the three places hold both sides, ours first, each with its blank line before the next heading.
- Locale files: no doubled key in `en.json` or `ar-XB.json`, 7,435 texts in each.
- `tools/test/count-baseline.json`: the result is exactly our baseline with main's 22 changed entries (19 new files, 3 changed) put
  in, none of which we had changed; 3,543 files; the tests of the files add up to the stated 161,613 (161,021 + 592) and the skipped to
  89; in every file the names add up to its count; every entry has its file in the tree; the keys are in order.
  Not mended, because an entry comes from a test report and nothing may run now: five test files of ours have no entry yet and so are
  not guarded against a lost test: `packages/server-admin/test/export-delete/delete-both-money.test.ts` (this review's, 6 tests),
  `packages/permissions/test/matrix/part-41.test.ts`, and `deposit-need`, `details-procedures` and `invoice-rules` under
  `packages/server/test/advertising/managed/`. The guard only proves that no test of the baseline was lost, so it does not fail for them;
  the reports of the full run that is under way can give their entries.

**The exports (f86a91a5ee).** `packages/server/src/advertising/managed/index.ts` holds the ten statements that stood in
`packages/server/src/index.ts`, word for word but for the paths: the same 25 names, the same eight of them as types. `@erp/server` gave
out 229 names before and gives 204 by name plus these 25 now, the same set, none twice. No clash: it is the only `export *` of
`index.ts`, none of the 25 names stands in `index.ts` any more, the one thing declared there is `StripeClient`, and no file under
`managed/` has an `export *` of its own. Main did not touch `index.ts` in this merge. Whether the bundler's tree-shaking or the
dependency rules treat the star differently was not run.

Ran:
- `git show --remerge-diff HEAD`; the trees of both parents and the result compared; for the shared files the added lines of each side
  and the lines of neither parent; a script that rebuilds the baseline from ours and main's changed entries and adds it up; a script that
  lists the exported names of `index.ts` before f86a91a5ee and now.

Read:
- `packages/server/src/advertising/managed/index.ts`, the diff of `packages/server/src/index.ts` in f86a91a5ee, the head of `tools/test/count.mjs`.

## Fourth look: main 44b7b2e62c

Looked at HEAD 7aef44f261 (parents 14dca6d45f ours, 44b7b2e62c main; base ce3475a2dd) by reading only: no test, phase or typecheck was run.

**The merge.** Every file main changed alone (24) is in the result as on main, every file we changed alone as on our side, no file of
either parent is missing and none stands in the result that neither has. `autobuild/FINDINGS.md` (1,029 lines = 938 + 90 + 1) and
`docs/DECISIONS.md` (19,224 = 18,939 + 264 + 20 + the one line of the mend) hold every added line of both sides.

**`tools/test/count-baseline.json`.** Joined as said, checked file by file: of its 3,739 entries 3,410 are the same on both sides, 70
changed by main alone are main's, 191 are main's alone, 13 changed by us alone are ours, 48 are ours alone, the 7 that both changed
differently and our 5 that had none are, name for name, those of `/var/tmp/tadm-lanes/1/.tmp/first-run.json`. The tests add up to the
stated 171,736 and the skipped to 89; in every file the names add up; every entry has its file; the keys are in order.
No test of either side that exists is lost. 48 names of the two baselines are not in the result (41 of ours, 7 of main's), and the
run on the merged tree has none of them: titles with a list or a count (the groups of the staff contract, `80 keep` and `76 keep`,
`65 restore, 71 keep`, "the nineteen keys", "the seven moved files", "the five discovery needs", the exports of the TikTok wire), one
title we reworded (`importers.test.ts`), and 37 old names of eleven files (`apps/admin/test/page-data.test.tsx`,
`apps/client/test/page-data-chunks.test.tsx`, `overview-refusals`, `shell`, and seven more) that main's retaken list replaced by the
names those tests have now. The seven entries from the report hold every name of both sides for five files, and for the two others
all but the titles with a list or a count; what they add (43 names in the four isolation files) is main's own (`ads_fee_of`, `personal_switch`, `ads_charges`,
`advertisingFunds.*`, `personalSwitch.*`), nothing of the step that is under way in lane 1.
Not of this merge, and not mended (an entry comes from a report, and lane 1 holds a step under way): against that same report the list
still has 23 names the run lacks, which `count.mjs --compare` calls lost unless a moves file names them: the title of the feature keys
in `packages/api-contract/test/contract.test.ts` (main's personal keys), "has the eight feature keys" in `ads-connectors.test.ts`
(nine now), 12 titles of `isolation/cross-cutting.test.ts` that name a range of procedures, 2 of `fleet/ads-task-rules.test.ts` that we
reworded, 5 of `packages/db/test/ads-daily-look.test.ts` and 1 of `ads-tasks.test.ts` that hold an id made anew in every run (they can
never match), and 1 of `attacks/cases.test.ts` (lane 1's step). And the run has 126 names in 29 listed files, and 109 whole files of
main (its prepaid advertising money and its personal layer, about 3,400 tests), that the list does not hold: they are not guarded.

**The mend in `packages/server/test/billing/webhooks.test.ts`.** Right, and what each test proves is as strong as it was. Only an
event about a subscription is judged by its time (`subscriptionChanged`, `billing_event_older`: strictly older than the last one
applied). Both tests passed before only when their event and the stand-in's fell into the same second, and then took the path they
describe: the event is run, Stripe is asked, and what Stripe holds now is saved, not the event's word. With its time 60 s ahead the
event always takes that path, and is even newer than the one applied, which the rule treats the same ("a newer event is no
exception"). The other case, an older event that is dropped, has its own tests (`events-order.test.ts`, "an older event"). Nothing
later in either test depends on the time: the events that follow are of invoices, which the order does not judge, and a subscription
event notes no time for the clock while none runs (`changeClock`, `settled`).
The same race stood in a third test of that file, "a repeat of an old event that failed does not undo what a newer event did": it
builds its event, then `setQuantity`, then posts the event and expects `processed: true`. Mended the same way (`earlier.created += 60`,
with its reason). Looked at the other files under `packages/server/test/billing` that hold an event of a subscription
(`checkout-once`, `clock`, `events-again`, `events-order`, `debt-settled`, `revenue-webhook`, `deleted-workspace`, `change-race`,
`subscription-end`, `two-items`, `plan-follows`): each builds its event at the moment it sends it, after everything the stand-in
sent, or sets its time itself, or holds the stand-in's own events back; none has the race.

Left in the working tree, not committed: the four lines in `webhooks.test.ts` and this section. Not run.

Ran:
- the trees of both parents and the result compared; the added lines of both sides in the two documents; a script that sorts every
  entry of the baseline by which side changed it and compares it with that side or with the report, adds the counts up, and lists the
  names of either side the result lacks, each looked up in the report.

Read:
- `packages/server/test/billing/webhooks.test.ts` (the three tests, `seatEvent`, the uses of the stand-in), `packages/server/src/billing/events.ts`
  (the order, `subscriptionChanged`, `changeClock`), `packages/db/migrations/platform/5983_billing_event_order.sql`
  (`billing_event_older`), `tools/stripe-mock/server.mjs` (`buildEvent`, `setQuantity`), the places with an event of a subscription in
  the eleven other test files, `tools/test/count.mjs` (what `--compare` calls lost).
