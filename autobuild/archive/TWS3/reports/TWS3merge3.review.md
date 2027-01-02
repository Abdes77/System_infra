VERDICT: PASS

# TWS3, merge 3: independent review of d0c3e0a265, 201c1b39b0 and ecbc34b83d

Nothing of either side is lost, and no code has to change. One thing should be written down (finding 1). I read and compared with scripts of my own; I ran no test, no server and no database, and changed no file of the repository.

## Changed frozen file

- `docs/contracts/tenancy.md`, the only one of the 54 that differs from either side. All 54 match `tools/contract-frozen.json`.

## Findings

1. **SHOULD: no reading of KWS9 covers the code as merged, and `autobuild/kpi.json` does not say so.** KWS9 is main's reading, as ordered. Its part (d) names `sample-door`, `sample-caller` and `report`, 7,500 cases. Our old reading, which this one replaces, had the two samples with `consent`, `consent-back` and `unasked`, 12,500 cases, and not `report`. So a reader of `kpi.json` can tell only from the list of names that our three are missing. Only `autobuild/reports/TWS3-merge-3.md` says it, under "For the chain session", and the brief of S18 does not run KWS9 again.
   Repair: one line at the end of `docs/DECISIONS.md` (or in the report of S18): KWS9 in `kpi.json` was taken on main without `consent`, `consent-back` and `unasked`; part (d) alone was tried on the merge with all six, 0 of 15,000 twice, 0 lost, recorded nowhere else. The reading itself stays as it is.
2. **NOTE: the other readings of ours are older than the merge too.** K1 (99 jobs; main adds the tenant job `billing.price-notice`), K2 and KWS11 are from S17; S18 runs all three again, and K4. KWS12 is from S16, so from before `jit` was switched off (6192). It stays NOT MET. The command in S18 runs it again in any case, because `visits/route.ts` and `visits/own-names.ts` changed since the review of S16. KWS1 and KWS2 stand: this merge changes nothing in `packages/site`, `apps/site` or `packages/server/src/sites`.

3. **NOTE: keeper 81 is not in `origin/main` as this worktree has it** (9b0cbaafe0); it is in our branch and its own. If it reaches `main` in another form, its files (`held-conn.ts`, `billing-meter.test.ts`, `throwaway.mjs`, a line in `FINDINGS.md` and one in `DECISIONS.md`) have to be looked at again.

## 1. Nothing lost

- **Two merge bases.** d0c3e0a265 has 95b113c9f6 and 4c9223faff (keeper-78 came to both sides apart from main). Each file was compared with both. A side counts as unchanged when it equals either base. The bases differ in five files; all five are main's now.
- **d0c3e0a265, by file:** 389 that only main changed equal main, 280 that only we changed equal ours, 18 were changed by both, and the merge report is new. No file is an exception.
- **The 18:** for every line, the count in the merge was compared with ours + main's - base, against each base. 14 come out exactly. The other differences, read by hand:
  - `docs/DECISIONS.md`: the one changed record line and the new merge line.
  - `packages/server/test/sites/door/drivers.ts`: one import line, which holds the names both sides use. `removeSiteNames` is used there no more.
  - `tools/contract-frozen.json`: the new hash.
  - `autobuild/kpi.json`: compared by key, see 4.
- The order of main's lines is kept in `DECISIONS.md`, `KPI_LOG.md`, `FINDINGS.md` and `FABLE_OWED.md`. The language files and `client-role.extras.json` parse, and no object in them has a key twice. No conflict marker is left.
- **201c1b39b0** changes no file: 9b0cbaafe0 is the same tree as its second parent, which we had. **ecbc34b83d** changes five files under `autobuild/archive/TOF3`, all equal to main's. Each has one merge base.

## 2. The contract and its record line

- Against main the file differs in clauses 2.5 (`site_consents`, `site_beacons`) and 5.1 (`insertBeacon`, and the three named functions in place of "they"), nowhere else. Every line main changed is there.
- **The changed line is true.** In git, fe639bfad9 has parents that hold `04e8b818` and `21d3deaa`, and itself holds `802bc451`. Against that main the text differs in exactly the two places the line names. Main's own merge line (`a6ba5ba1`) does name `21d3deaa` as a parent.
- **HOWTO step 3 allows it:** a hash can be a merge parent once, and "anything else is a change and needs its own record and review". It has both; `TWS3merge2.review.md` read that text and names the file by its full path. The same was done before (the line of merge 1, and one for `permissions.md`).
- **It is no way round the check.** The check asks a change line for a clause, a reason and a review, which is more than it asks of a merge line. What it no longer does is look the merge up in git; I did that, above. `tools/checks/frozen.mjs` is untouched.
- The new line (`778faee9` of `b7c0bf3c` and `a6ba5ba1`) is right: d0c3e0a265 has these two parents. By my own script every line for this file has known parents, each used once, a merge in git or a review that names the file.

## 3. Where no conflict showed

- **Offers and `sites.tracking`.** An offer after a plan has ended (6190) hands out its switched-off features in the same field as before. `serve.ts` takes them away through `applyTrial`, so the question, `/_s/v` and our answers go with them. `sites.visits` and `sites.visit-outcome` are `records` and read the plan's features, so what came before is still counted. The cleaning runs under `core`, also in a closed company. All this is as before the merge. Main's new cases in `gate.test.ts` cover `sites.core` and an offer without an end; there is none for `sites.tracking`, which takes the same way.
- **Jobs.** Main adds one job from an event, which names its own `account`, and no schedule. `packages/jobs` is unchanged by main, so `among` and `mayWait` are ours as they were. The lists that name jobs (`accounts.test.ts`, `schedules-may-wait.test.ts`, `exceptions.json`) need no line for it.
- **Feature keys.** Main adds none; it changes the description of `billing.offers`. `sites.tracking` stands in both lists.
- **6192 and 6012.** Nothing of ours sets or reads `jit`. KWS12 makes and migrates a database of its own, so it gets the setting. 6012 replaces one function, which nothing of ours calls.
- **The restore rule.** 3818 is the newest body; main has neither 3817 nor 4588. Main's new table `tenant_prices` is a platform table and has its line in `outside.ts`.
- **`drivers.ts` and KWS9.** Main's `perHour` is optional. Our three rules allow 24,000 an hour at a site, far above the 50 cases of a lane, and their drivers remove only their own company. `report` no longer removes the names of other sites, which is better for ours too.
- **KWS11 and KWS12** take from KWS9 only `randomOf` of `kws9-plan.mjs`, unchanged.
- `heldConn` lost its fourth argument (keeper 81); no caller is left that gives one.

## 4. `autobuild/kpi.json`

By key: KWS9 is main's whole (`pass: false`, not measured). KWS11 and KWS12 are ours whole, KWS12 `pass: false`. K1, KWS1 and KWS2 are ours, and main had not changed them. K4, K5, K6 and TOF3-KOF4 to KOF6 are main's, and we had not changed them. No key is a mixture. What the readings stand for: findings 1 and 2.

## Only read, or taken from the report

- That typecheck, lint, check and the tests passed, the 18 migrations ran, and KWS9 (d) passed with six endpoints: from `TWS3-merge-3.md`, not repeated.
- `node tools/checks/frozen.mjs --reviewed` was not run. My own script read the record lines of `tenancy.md` only.
- Main's offer and price code was read where it touches ours, not reviewed.
