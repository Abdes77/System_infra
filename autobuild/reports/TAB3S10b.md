STATUS: DONE

Seven alert rules about tests stand in `FLEET_RULES` after `experiment_figures_missing` (packages/server-admin/src/experiments/alerts.ts). Attempt 1 failed because its test file had 10 cases where the gate asks 21. The rules themselves were not changed in this attempt, only a comment was added. The test file was rewritten: each case plants its own rows, proves one thing and leaves nothing.

Verify: exit 0 in 3340 s

Done when:

- `needs TAB3S10b`: `tab3-checks: TAB3S10b has what it needs (TAB7, TAB1S08c, TAB2)`.
- `pnpm test packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts`: exit 0, 15 files, 149 tests passed.
- `tab3-checks.mjs passed 21 …/experiment-alerts.test.ts`: exit 0, 27 tests passed.
- The package of the rules (nothing in it was changed): `pnpm test packages/experiment-rules` 435 passed; `experiment-rules.mjs --only KTB6 --gate` exit 0, `0 of 100,000 broken`; `--plant all --gate` exit 0, `27 of 27 found`.
- `experiment-alerts.test.ts` has for each rule:
  - the condition at its border and none beside it: cases per rule, times to the millisecond; the winner stopped at the apply at 59, 60 and 61 minutes
  - platform and tenant, key and params: `platform and tenant` cases of each rule, and `look at one tenant when asked to, and always at the platform`. `experiment_watch_silent` has no tenant's form; a case shows that it says nothing of one
  - no unfilled placeholder, one email per alert and none at the second look, resolved when the condition goes: the helper `lives`, called for every rule
  - a mark planted in kind, subject, name, content, reason and codes is in no alert and no email: one case over all seven rules at once
  - an index in the plan of each statement on 10,000 touches and 1,000 tests; at most 200 rows, those with the lowest ids
- Beyond the brief, 15 faults were planted in the statements one by one (borders, missing conditions, the limit, the restriction to tenants): every one made a case fail. The file was restored and compared.
- The three phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `names …/en.json` (seven codes) and `tab2-files TAB3S10b`: exit 0.

Rule 14: nothing generic; the alert engine, the catalog and the test tools of this repository were used, and no search was made.

Settled details:
- An undo refused for an apply without a test (staff's own) has the alert code `experiment_undo_blocked_no_test` with the param `apply`; rule and key prefix stay `experiment_undo_blocked`. The words of the rule name a test, and there is none.
- The words of an alert do not name the tenant; the param `tenantId` does. One text serves both homes.
- Every "in the last" includes its border.
- A test that ended as `changed_since` and also has a refused undo is one alert, with the time of the refusal.
- `experiment_none_allowed` adds up the refusals of all limits of a test. The count is of the whole day (UTC) of each limit that refused in the last hour, because the table counts by day; the text says "that day".
- At most 200 conditions means that above 200 those with the highest ids are not told, and an open alert that falls out of the 200 closes.
- The plan test asks for the named indexes with `enable_seqscan` off, and with the planner as it stands only for the touches: 1,000 tests are so few pages that reading them all can be cheaper.
- Alerts of the fleet's own test: alert-rules.test.ts leaves the seven rules out of its list of opened alerts and of its emails, because they read the whole platform and so the rows of files that run beside it. What it states about the other rules is unchanged.
- No transaction was added to the lock order.

For later steps:
- TAB3S14a, a tenant's silent watch: it has no rule, because `watched_until` lies in the tenant and rules read platform tables only. It is safe by itself (after 3 hours `a` is given). A job that fails raises `jobs_failing`, but only from 20 open failures over all tenants on (`JOBS_FAILING_OPEN`). So one tenant whose watch is stuck, for example by a limit that stops its winner at the apply, is told to nobody. Judge whether that is enough.
- TAB3S14a, a tenant's test that ends as `stopped` with `changed_since` at the apply: staff are not told. The index row holds the outcome without its code, and `endOverChange` in packages/server/src/experiments/tenant-watch.ts tells the platform nothing. It is safe: what somebody set stays in use. If staff should hear of it, a `tell(…, 'engine.undo_blocked')` there is enough for this rule, but the row has no `winner` at that moment and `tell` then counts nothing, so the winner has to be passed.
- TAB3S10a: the texts say "look up the test by this id" and name no procedure.
- TAB3S16: docs/RUNBOOK.md holds one entry for the seven codes.

Deviations:
- "with a case" for `changed_since` holds for the platform; for a tenant see the second point above. A new column is out of scope and packages/server is not this step's.
- docs/RUNBOOK.md got an entry for the seven codes, beside those of the other rules.
- The KPI commands of the gate wrote their reading to autobuild/kpi.json and docs/KPI_LOG.md.

Skipped: none.
