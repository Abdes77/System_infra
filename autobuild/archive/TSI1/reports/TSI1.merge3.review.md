# TSI1: independent review of the third merge of main (514e4bcc48)

**Verdict: accepted. No MUST, two SHOULD (readings, no code).** The reviewer did not see the work; nothing in the product was changed.

## Findings
- **SHOULD 1**, `autobuild/kpi.json:6`: the K1 reading is main's (157 tables, 79 jobs). The merged code has one table (`automation_units`) and one job
  (`automations.results`) more, so K1 has no reading of it; K4 (line 20) likewise. The merge report says so. The isolation folder was not run whole here.
  Repair: `pnpm kpi:k1` on the merged code before the track is closed, and record it.
- **SHOULD 2**, `tools/accept/suites.json:24,31` and `docs/acceptance/suites.json`: `test:e2e` (236) was read on the track before the merge, `test:a11y` (46) on main
  without `e2e/a11y/automations.spec.ts`. Playwright now lists 237 and 47, so the floors would not notice one lost test.
  Repair: run both suites on the merged code, then `node tools/accept/run.mjs --floor --raise`.
## Checked
- **Nothing lost.** The track's change against the merge base and the merge's change against main were compared line by line: they differ only in the joined lists,
  counts, titles and readings. No line of main or of the track is missing from `DECISIONS.md`. Lines removed against main outside the track's
  own files: counts, titles, comments, sentences that became false, and code the track changed before (tick, sweep, extraction).
- **Staff roles and procedures**: both lists whole; `support` got neither `payments.refunds` nor `automations.*`; both groups wired; six reads are read-only, the three
  writes are audited; `automations.write.content` is redacted, and main's redactions stand.
- **Tables**: `automation_units`, `shared_screens`, `shared_screen_opens` are `keep`; 75 and 70 are right (main 74 and 69, plus one); export columns of all three.
- **Client role**: main's two grants, our one and three functions, nothing else. **Feature keys**: three, off, and left out of the test plans.
- **Deletion**: main's new `delete.ts` still locks the tenant's row before ours deletes totals and switches; `tenantRowsLeft` covers the units.
- **Regions and closed workspaces** (new in main): our sweeps go through the tenant's own schedule; the staff's tick visits every region by design; `automations.results` stays
  `drops`, so a closed workspace never runs it.
- **`screens.share.expire` in `exceptions.json:95`: truthful.** It removes ended shares, addresses and notes, and also closes a sending stuck for a day
  (`share/store.ts`, `expireShares`), which `DECISIONS.md` leaves out; that is housekeeping too, by fixed times, with no choice about a customer.
- **Limits and tests**: none loosened; each floor is the larger of both sides. Our tests that set the automation hooks run in `node-isolated` or `node-fresh`; frozen files are main's.

## Run here (one at a time, all exit 0)
Vitest: 14 files, 224 passed (gate, coverage, no-record-data, export and deletion, roles, tables, isolation of automations, client functions, accounts, seed);
33 files, 1,522 passed (isolation jobs and platform functions, regions, automations, tick, sweep, settling). Checks `automations-registered`, `region-sweeps`, `job-account`,
`frozen`, accept `--floor`. Not run: `pnpm verify`, the browser suites (only listed), K1, K4, the split run.
