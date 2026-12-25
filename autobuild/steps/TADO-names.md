# TADO: names and questions TADOS01 answers

The report `autobuild/reports/TADOS01.md` has one line for each: `N01: <the name or the fact in merged code> path:line`, or
`N01: MISSING <what was searched>`; what is missing also stands under `Missing:`. `tado-checks.mjs answers` checks that each place exists.

- N01: `platform.ads_pace`: columns, and the name of the bucket that counts the whole app (`pacing.ts`)
- N02: `platform.ads_holds`, `ads_alarms`, `ads_managers`: columns; how long a row of `ads_pace` is kept
- N03: the closed list of alarm codes; is `scope_lost` in it, is `all` a platform there
- N04: `platform.ads_due`: columns, kinds; the rule of `ads_due_put`; the order in which `ads_due_tenants` hands out
- N05: `platform.ads_platforms`: columns, rows; does every write set `updated_at`, `ads_breaker_open` on an open breaker too
- N06: `platform.ads_exposure`: columns; which row `ads_exposure_put` locks, and until when
- N07: `platform.ads_routes`: columns; when `released_at` and `kept_closed` are set; does a closed managed account keep its route
- N08: `tenant.ads_settings`: columns; the default ceiling; how a stop by staff is told from one by the tenant
- N09: `tenant.ads_accounts`: columns; is there an instant of closing, else which column orders closed accounts; `first_active_at`
- N10: `tenant.ads_limits`: the row of the tenant's budget; `tenant.ads_figures`: levels, days, currency
- N11: `tenant.ads_changes`: states, `partial`, `wait_reason`, how `updated_at` is set; `moveChange` and `TRANSITIONS`
- N12: `tenant.ads_objects`: how a campaign of ours is known; `stopIn` and its condition for "may be active", word for word
- N13: what disconnecting and TADM's `force` leave behind: account, route, objects, changes in flight, structure reading
- N14: `adsReport`: signature, number of statements, what it does with a second currency
- N15: `fundsPort`, `summary`, `startFundsPort`; which member is what is left
- N16: `BudgetSharePort` and its `look?`; `startBudgetShare`
- N17: `platformSwitch`: path, arguments, answer, refusal codes, lock order; the ranking of its wake; the path of its test and what
  that test says of a tenant without a row of `ads_exposure`; does a repeated stop wake again
- N18: `STAFF_PERMISSIONS`: `advertising.read`, `.manage`, `.money`, and which roles hold them
- N19: the router `admin.advertising`: its members now, `platforms` among them; the file of `tenant.stop` and `tenant.start`
- N20: `dueLimit` of the watch schedule; how often a tenant's watch runs under a stop
- N21: under a stop, are reads held back until the pauses are out; when is structure read (once then, every 60 minutes, every 6 hours)
- N22: do the `platform_api` calls of a claim commit on their own, and when does a claim read the stop again
- N23: `platform.ads_slots`, `ads_tasks`: columns; which tasks staff must end
- N24: the wires of Google and Microsoft: `apiVersion`, `apiVersionSunset`, the table of error codes
- N25: `platform.automations`, `automation_events`, `experiment_index`: there or MISSING
- N26: `leads_off_at`, `events_off_at`, `public_off_at`, `results_off_at` of `ads_platforms`: which are there
- N27: TADR's `dailyRequests`: there or MISSING (contract section 2, "One number with TADR")
- N28: TADS's simulated platform and its tools for kills, for TADOS17
- N29: other alert rules on advertising and their codes, so that none is made twice
- N30: TADM's `platform_api.ads_closed_accounts()` (4126, TADMS05c): columns, who may call it, what fills it; for the alert on a managed account
  of a closed tenant (`autobuild/PLAN_REVIEW.md`, "Open until TADOS01")
- N31: the mounted path of fees and funds, as TADS's contract step names it
- N32: does TADS's `advertising.watch` run for a tenant whose account is restricted or shut (order 652)
