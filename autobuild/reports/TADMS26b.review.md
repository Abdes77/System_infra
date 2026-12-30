# TADMS26b · review

No fault was found in what the code does. Five rules had no test: each could be broken and every test stayed green. Each has one now. One comment said more than the code does and was corrected. No frozen contract file was changed by the step or by this review.

## Found and changed

All tests are in `packages/server-admin/test/advertising/managed.test.ts`.

1. **Medium, test missing: the Page a check is about.** A request can hold Page 1 and, in `identity_wanted`, the name of another Page that was refused. With the comparison of the two ids taken out, staff were shown the name of the other Page and could have allowed the wrong one. Test: `the name that was sent, else the one we would send; the Page by its own name only`.
2. **Medium, test missing: two changes of one version at once.** Without the row lock in `presentSetting`, three of four changes at once were stored, each over the one before. The builder's test had only two first settings. Test: `of four changes of one version at once one is stored`.
3. **Low, test missing: `mayAct` in the list for staff who may only read.** The pure view was tested, but not that the handler gives it the caller's right. Nothing could be done with it, because `tasks.done` has its own right. Test: `who may only read sees the answers and may give none`.
4. **Low, test missing (two rules): which legal name stands in the name to type.** Neither "the name that was sent comes first" nor "the default legal entity comes last" was tested. Test: that of point 1.
5. **Low, comment: `readTenant`** said it gives the name "we would send". The server also asks Stripe when nothing else has a name (`readDetails`); the list does not, and `nameToType` is null then. Null is honest and a list should not call Stripe, so only the comment in `packages/server-admin/src/procedures/advertising/managed.ts` was changed.

## Attack case M7-12: the briefs are right, the case is wrong

- Q41.1226 says "`accounts.get` shows the exact name to type". It does not say "only".
- The spec's own list of screens names it for the tasks, under `admin.advertising.tasks.*`: "what to do, the link, the name to type; end it with a note".
- The other rule the case could rest on, Q41.1266's "No answer holds a credential, a lead's value or a platform's raw message", does not name it. Contract section 6, point 33 wants every procedure complete in one call.
- To do in `packages/server/test/advertising/managed/attacks/leaks.json`, before TADMS26 is built: the third line of `expect` becomes "the exact name to type is in accounts.get and tasks.list, and in no other answer of staff". Not changed here: the file is not this step's.

## The deviations the builder names

- `spendingRefused` is a constant: right, it is the closed answer and the gate comes with TADMS25b. The brief of TADMS25b does not name the constant, so it has to be told (below).
- `finder.ts` and `finder/catalogue.ts` unchanged: right, they are about the finder of leads.
- `month` tested with a row written in: right, no code can put that parameter before TADMS25a.
- Size: more than twice the aim. The brief named no cut and half of it is tests; accepted.
- `page_access` refused for Google, Microsoft and TikTok: not in the spec's table, but right. The task could never end there, and TADMS16e pairs it with Meta and LinkedIn too.
- `trade_value` names its trade: right, a member that was there is filled.
- Money without manage changes nothing: right, a contract names one permission, and it is the stricter reading.
- The staff audit row holds the new value except for our name and address: right by contract section 4; the others are switches, counts, codes and TikTok's numbers.

## Seen and left as it is

- `tasks.add` writes the task and then the customer's audit row, in two databases. If the second write fails, the caller gets an error and the task stands without that row; the row that says who opened the workspace is there. The order is the better of the two.
- A list that shows 100 customers opens 100 workspaces, four at a time, and writes a row in each log. The brief asks for exactly this.
- `managedSettings.get` reads `platform.staff_audit` by action and that table has no index for it. Only staff changes stand there.
- Setting `slots` replaces it whole: a platform left out goes back to its default numbers, which can be higher than what was set. It wants the right for money and the present version, and `get` gives all values. The screen (TADU2) must send all five.

## Checks

One of them was red once: `pnpm test packages/server-admin packages/api-contract-admin` failed in `packages/server-admin/test/lifecycle/writer.test.ts` (over its 5 s, not of this step) while `kpi:k2` ran beside it in this lane and other lanes worked. Alone the file passed (15 tests), and the whole command passed when run again: 162 files, 2634 tests, 8 skipped. No limit was changed.

For the orchestrator:
- The line of M7-12 above.
- TADMS25b must replace `SPENDING_REFUSED` in `packages/server-admin/src/procedures/advertising/managed.ts` by `managedSpendingRefusal()`; its brief does not say so. Otherwise staff are told "refused" for good.
- TADMS14 should use `accountName`, and must store what was sent under `legalName` in `advertiser`, because the list reads that member.

Lines for docs/DECISIONS.md:
- TADMS26b (review): attack case M7-12 gives way: the name to type stands in `accounts.get` and in `tasks.list`, because the spec's list of staff screens names it for the tasks and Q41.1226 says nowhere "only".
- TADMS26b (review): `nameToType` in the list of tasks is null when only Stripe knows the legal name, because a list asks no outside service.

Lines for autobuild/FINDINGS.md:
- TADMS26b review (not of this step): `packages/server-admin/test/lifecycle/writer.test.ts`, "s3: a writer cut off after append, resumed from the last cursor, gives the same file", ran over its 5 s once in 2 runs of `pnpm test packages/server-admin packages/api-contract-admin` on a busy machine; it passes alone. The limit was not raised.

Ran:
- 31 planted faults in the handlers, the views, the audit list, the contract's rights and `account-name.ts`, in groups, each time with `managed.test.ts` and where it applies `views`, `coverage`, `logged` and `account-name`. 26 were caught at once; the 5 above only after the new tests. Among them: the right for money taken out, `tasks.add` and `managedSettings.set` open to `read`, the redaction taken out, our address in the audit row, a database's message in the log, the task written before the customer's log, `not_read` as `nothing_to_check`, the cursor without microseconds, an old version accepted. All were taken out: the diff of the tracked files has the same checksum as before, and a search for the faults finds none.
- On the final files, all in lane 6: `tadm-checks.mjs` `needs tadh`, `apart`, `contract` and `scope TADMS26b`: exit 0 each. `tadm-checks.mjs tests` with the three files of the brief: exit 0. `pnpm test packages/server-admin packages/api-contract-admin`: exit 0 in the second run, see "Checks". `pnpm kpi:k2 --gate`: exit 0, 23830 of 23830. `account-name`, `tasks` and `links` tests of `managed/`: exit 0, 269 tests. `phases.sh`: typecheck, lint and check exit 0.
- Not run: `save` and the full `pnpm verify` (lane rule).

Read:
- The brief, the builder's report, the whole diff and every new file; contract sections 1 to 4, 6 (points 5, 11, 19, 29, 30, 31, 33, 37), 7 (`views`) and 8; Q41.1204, 1223 to 1227, 1230, 1231, 1260 to 1262, 1266 and the list of staff screens; the briefs of TADMS26a and TADMS26, and the lines of TADMS14, 16e and 25b that concern this step; `leaks.json`.
- Callers and readers: `tasks.ts`, `settings.ts`, `rules.ts`, `details.ts`, `identity-store.ts`, `request.ts` (a new round), `views.ts`, `tenant-access.ts`, `audit.ts`, `auth/names.ts`, `fleet/health.ts` (`mapLimit`), `platformApi`, `defaultEntity`, `finder/catalogue.ts`; migrations 4120, 4121 (`ads_slot_take` against `readPlaces`: the same count) and 4122 (index, `ads_task_put`); every place that lists the names of staff access.
