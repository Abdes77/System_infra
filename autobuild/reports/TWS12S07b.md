STATUS: DONE

Package tests: exit 0 (one run for TWS12S07a, TWS12S07b, TWS12S10; GitHub run 53135157114, its second attempt, red in the first: tests (1), verify, commit 81603b4b1638b09ecebecb1e131850ff5feac10f; code 7c2e5271728d18d74b614871; autobuild/handoff/TWS12/runs/TWS12S10.verify.json)
Verify: exit 0 (one run for TWS12S07a, TWS12S07b, TWS12S10; GitHub run 53135157114, its second attempt, red in the first: tests (1), verify, commit 81603b4b1638b09ecebecb1e131850ff5feac10f; code 7c2e5271728d18d74b614871; autobuild/handoff/TWS12/runs/TWS12S10.verify.json)

Joined: built on the second machine, claude/final-build-tws12-b 9ac08457f35aef1de2bceb8e28b38629740f444b (with the commits below it: 1cb6375d3bf2dd891cecb8ea9a03d642b8869b15, 9c90216242fc406b01209007e7fcab09477494d7), session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on fa3152c6690eb8a597250473e5a2fef81f865986; changed on both sides and put together by Git: packages/server-admin/test/sites/support.ts

# TWS12S07b · The reports for staff, watching all websites, and the seam for making one

Built on the second machine, on cdcee900.

## Done when

`bash autobuild/handoff/TWS12/side.sh` with `packages/db/test/` `site-reports` `site-measures` `site-states` `door-marks` `security` `contract`, `packages/server/test/` `isolation/` (`client-functions`, `platform-api`, `definer-temp-types`, `jobs`, `sites`, `sites-door`) `sites` `procedures/sites` `email/union`, `packages/server-admin/test/` `restore/outside` `export-delete` `sites` `fleet` `coverage` `gate/gate` `overrides/no-record-data` `tenant-access` `staff-roles/matrix` `lifecycle` `revenue/daily` `experiments/tick` `automations/part` `playbooks/work`, `packages/api-contract-admin/test`, `tools/kpi/test/` `site-report-page` `sites` `kws9`
→ 140 of 141 files, 5824 of 5825 tests, typecheck, lint and check exit 0. The one: `packages/db/test/site-states.test.ts`, "waits for a tenant that is being deleted", at its 5 s. It looked for the waiting writer in `pg_stat_activity`, where the role may not see another's query, so it always waited its full 200 rounds (3.6 s alone). It now asks `pg_locks` for who waits for this very connection: 41 ms, same assertions, 12 of 12 passed.

After the independent review (`TWS12S07b.review.md`, two repairs in `measures.ts`): the step's list in four runs, 5241 tests passed, then on the final code the touched files 190 passed, typecheck, lint and check exit 0. `slow` is now counted for GET and HEAD alone.

1. **Reports for staff** (`packages/server-admin/test/sites/reports.test.ts`): pages of 50 while new reports come in, none skipped or twice; state, tenant and website; each right alone; hostile text comes back as text; `close` twice and by two at once (the first note stays, `already_done`). No word of a report in an alert, a mail, an audit row, a console line or the company's log.
2. **The alarm `sites_reported`**: at three senders and not at eight reports of two; at 24 hours and not one second later; it ends when a report is worked off and when the website is stopped.
3. **The cleaning** (one transaction, where the clock of the database stands still): an e-mail address one second before and after 90 days; an open and a done report one second before and after 24 months; 5,000 rows in batches over ticks without time; a run killed at its second statement goes on; a second run changes nothing; a row somebody holds is passed by.
4. **`platform.site_measures`** (`packages/db/test/site-measures.test.ts`): 20 calls at once with the same websites in other orders lose nothing; 14 wrong rows and 6 wrong lists write nothing; a tenant whose row is locked by its deletion is left out and not waited for.
5. **`measured(app)`** (`packages/server/test/sites/measures.test.ts`): each kind; the answer is the very object the app gave, also while the table does not answer and when counting breaks; one statement in 30 s under 1,000 requests; at most 2,000 websites; a failed write is tried once more and then told as lost.
6. **The three alarms about all websites**: each at its threshold and just below it, over the edge of an hour; none has a tenant or a website in its params. `staff.sites.get` has the numbers of 24 hours.
7. **`staff.sites.build`** (`build.test.ts`): `automation_missing` and no trace today; with a stand-in builder, with one that fails, and with one that tries to put a version online: the store refuses a yes of the system and of staff.
8. **The time a request spends in the wrapper: 1.9 microseconds** (median of 10,000; the limit is 50).
9. The export of a company holds no number, its deletion removes them, a restore keeps them.

## Lists that count (for the joining)

| List | Was | Is |
| --- | --- | --- |
| `packages/server-admin/test/fleet/alert-rules.test.ts` (units, and four rows) | 21 | 25 |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` (units, and the comment) | 32 | 36 |
| `FLEET_RULES`, `fleet/locales/en.json` | | `sites_reported`, `sites_failing`, `sites_refusing`, `sites_entries_failing` behind `sites_look_failed`, before `ads_wrong_account` |
| parts of the tick: `revenue/daily`, `experiments/tick`, `automations/part`, `playbooks/work` | | `sites` between `revenue` and `health` |
| `gate/gate`, `overrides/no-record-data`, `api-contract-admin/test/sites` | | `staff.sites.reports.list`, `reports.close`, `build` |
| `tenant-access/logged`, ARCHITECTURE `sites_write` | | `staff.sites.build` |

## Deviations:

- **host.ts got one function, `keptSiteHost`** (and an optional `kept` of the resolver): the website of a name that is kept now, without asking. The answer of the app does not say whose it was. Asking the resolver would cost a second statement for every made-up host, which it never keeps.
- **"The last 60 minutes" are estimated from hours**: the hour that runs, and of the one before the part still within them. The table has no finer time.
- **The numbers are cleaned every hour**, the reports once a day, both by the part `sites`. Once a day would keep numbers up to 96 hours.
- **The part claims nothing before it works** and notes the day as done at the end. That is what lets a killed run go on; two at once take other rows (`skip locked`).
- **`sites_reported` counts any three within 24 hours**, not only of the last 24, for it has to end by being worked off and not by age.
- **`staff.sites.build` without an automation opens no tenant database**, so the company's log has no row of a visit that did nothing.

- **`packages/db/test/site-states.test.ts` (step S01) was repaired**, as said above. No limit was raised.

## Skipped:

Nothing of the brief.

## Used:

The fleet tick, its cursors and the alert engine (T11D); `staffTenantDb`, the staff audit and `cleanReason`; `addressesOf` and `mainAndFree` (S02); `siteHostResolver` (TWS1); the pattern of `door_count` (TWS18). No new package.

## Found, not repaired:

- A refusal shown as a page has no header `x-door`, so a robot that asks for pages counts as a request and not as `refused` (`/_s/report` answers `x-door` to a script only). S07a was to stay as it is.
- A hosted function that is frozen after its answer can lose its last write; a website with few visitors is then counted too low. The alarms need large numbers.

## For the chain session:

- **TWS8 adds `failed_entries`**: `addSiteMeasures([{ tenantId, siteId, kind: 'failed_entries', count }])` of `@erp/server/sites`, in the process of the site app. Until then `sites_entries_failing` cannot open.
- **TWS4 sets the builder** with `setSiteBuilder(start)` of the same entry, in the process of the staff API; it answers a `buildId` at once and works elsewhere. `staff.sites.get` then says `canBuild: true`.
- No page of the staff console shows reports, numbers or `build` yet; the procedures are there.
- Migration 4568 is used; 4569 is free.

## HANDOVER

Nothing is open of this step beyond the lines above.
