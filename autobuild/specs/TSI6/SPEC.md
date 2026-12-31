# Spec of track TSI6: advertising connected

Part 44 (`docs/REQUIREMENTS.md` section 18; section 17: "Nothing here weakens tenant isolation, permissions, the money limits of section 16 or the tax rules of section 7: a
version that would is refused before it runs"). Design: `docs/design/part-44.md`; **read sections 5.1, 5.2, 5.4 (tenants as units), 5.5, 7, 9 and 14 of it, nothing
else.** Branch `claude/final-build-tsi6`. Needs TSI3, TADP, TADA, TADI and TADC in `main`. Migrations 4450 to 4459. Steps `TSI6S01` to `TSI6S12`.

Three automations are registered: `advertising.rules`, `advertising.plan`, `advertising.text`. The unit of all three is the tenant.

## Where the track starts

None of the four tracks is built on 22 December 2026; what follows is from their design (`docs/design/part-41.md`). **Step 1 reads the merged code and
corrects this list**; the code wins on names, this spec wins on what is open and what is fixed.

- Rules: `PolicyRule { version: 1, signal, level, params, when, then }`; the defaults in `@erp/ads-signals` (`DEFAULTS`) under
  `platform.ads_defaults`; one tenant's rules in `tenant.ads_policies`; decisions in `tenant.ads_decisions`, unique per tenant, account, day, rule and
  subject. Default rules: `stop_waste`, `block_wasteful_terms`, `keep_course`, `move_budget`, `move_between_platforms` (off), `refresh_tired_ad`, `notify_anomaly`. Job
  `advertising.decide` once a day per account. Changes only through `proposeChanges`; `changeKey` contains the rule's version.
- **The money rules**: `guardChanges`, `worstCase`, `watchSpend`, `largestDaily`, `fundedUntil` (`@erp/ads`); `limits/`, `FundsPort`, ceiling, exposure, end days,
  watchdog, breaker, stop switch (`packages/server/src/advertising`). In TADP: the slow start (first 7 days at most half), one raise per item in 48 hours, at most 20 %.
- Planner: the task `ads.plan` answers only what needs language (campaign ideas, themes, keywords, facets, messages). Code decides platforms, amounts,
  dates, bids. `checkPlan`, `checkAdText`, then the guard.
- Texts: the task `ads.text`, `writeAdTexts`, prompt in `packages/server/src/ai/ads-text/prompt.ts`, the same for every tenant; `checkAdText` (`@erp/ads-text`).
- Results: leads (`tenant.ads_origins`, TADI) and customers (`tenant.ads_results`, TADC) in the tenant's CRM; the money allotted per account (`ads_limits`).
- **A21**, in short: Meta lets a customer's campaign figures be used for that customer's Meta campaigns only. "Never between tenants, not as an average
  either, and never as training data." Our own data (what we allotted; leads and customers in the CRM) is not named there, but
  nobody has confirmed that one tenant's leads may choose another tenant's rules.
- TADX tests two texts of one tenant against each other with part 43. That is about one advertisement; this track is about how texts are written. Both can run.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange`, or inside the
  write of the automation's own `commitChange`; ids from `newId()`; times in UTC; money in minor units with
  a currency code; filters are JSON. No SQL names a platform table and a tenant table together: the
  two may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, and never edited after it
  was applied. A tenant table starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line
  in `TENANT_TABLES` and a row factory in `packages/db/test/tenant-rows.ts`. A platform table that names a
  tenant goes into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the tenant's
  deletion (`packages/server-admin/src/procedures/delete.ts`).
- A definer function in `platform_api` needs the interface and wrapper of `@erp/db`, an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`, and the lists of
  `packages/db/test/contract/platform-api.test.ts` (a frozen list that grows: clause and reason to
  `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code stays in the four staff packages. New feature keys start off. Built-in text comes
  from a catalog. No screen is built.
- A job lasts at most 20 seconds in every queue (`RUN_LIMIT_MS`, `packages/jobs/src/run.ts`).
- Nothing this track adds may stop a hosted app from starting.
- Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this
  spec in one package with tests named: Sonnet, medium. A step on the database, on concurrency or across
  packages, or one that failed once: Opus, high. A review: an agent that did not see the work, Opus, high.
  **Review F** below: Fable, high, before the merge, only while the account's Fable usage of the week is
  under 70 %; above that the review runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`;
  one full `pnpm verify` ends the track. Start the database with `pg_ctlcluster 16 main start`.

## Requirements

**Q44.701 `advertising.rules`.** Open: the `params` of the seven rules inside ranges written in the definition, and three switches (`block_wasteful_terms`,
`keep_course`, `refresh_tired_ad`). The range of each number is set so that both ends are sensible alone and together (KSI 12). **Fixed**: which signals and
actions exist, `stop_waste` and `notify_anomaly` on, `move_between_platforms` off until A21 is confirmed in writing, `maxShift` at most 0.2, modes, held trades, platform
order, and every money rule above.

**Q44.702 Money rules cannot be reached.** Where the merged TADP holds the slow start, the 48 hours or the 20 % as `params` or in `ads_defaults`, this track moves them to constants
that the job applies **after** the rules. A test goes through every open part and shows that no value of it changes the result of any money rule for the same `Change`.

**Q44.703 From defaults to versions.** The base is the merged code defaults. A row for the default rules in `platform.ads_defaults` that staff have set becomes a version of
origin `staff`, in use. `policies.setDefault` then writes a version and needs `apply`; its answer says so. `tenant.ads_policies` stays and wins for that tenant; such a
tenant is not counted in a trial of the rules.

**Q44.704 One version a day.** The first decision of an account on a day fixes the version for that account and day (column in `ads_decisions`, 4450). A return: from the next
day's decision for deciding; at once for changes that are `ready` or `waiting` with the returned version **and raise** (journal state `cancelled`, reason `version_returned`); those that lower
are sent. A plan or text that is live stays: it passed all checks, and the next plan is made by the version in force.

**Q44.705 `advertising.plan`.** Open: texts `campaign_ideas`, `themes`, `keywords`, `facets`, `message`; number `ad_groups` (1 to 6). **Fixed**: everything code decides today, the schema of the
answer, languages, restricted trades.

**Q44.706 `advertising.text`.** Open: texts `style`, `angles`, `use_of_facts`. **Fixed**: lengths, the rules of `checkAdText`, that a fact must come from the brief, claims, the
declaration of trades.

**Q44.707 Figures.** Only from our own data: `leads_per_money` (ratio, 720 hours, early) and `customers_per_money` (ratio, 1,440 hours; names the winner for rules and planner; for texts it is `leads_per_money`), divided by the money
**allotted**, each as the tenant's change `(after − before) / before`, `before` being a time as long as the figure's own that ends where the trial begins; a tenant whose `before` is zero for one of the two does not take part. A tenant that leaves or stops advertising during a trial counts with the worst change, on either side: −1, for `refused` +1. `refused` (share of proposals the checks or the guard refused, 24 hours; less is better). No view, click, spending or
lead count of a platform is read by `results`, stored in a table of this part, or shown to the improver: the definition's file may not import the figures of the wires (a dependency rule).

**Q44.708 Cases.** Invented only, no past cases from tenants for the three (`pastCase` is missing): rules run on 60 months of an invented market, in slices of 12 seconds, graded by
arithmetic (customers per money, waste stopped, months over budget must be 0). The market is a pure function of this track, `advertising/automation/market.ts`: each item has a hidden yield of clicks,
leads and customers per money and day; the rules' changes go through `guardChanges` and `itemAfter` of `@erp/ads`. (`createSimPlatform` is for tests only and knows no customers.) planner and texts on 40 invented businesses in three languages, graded by the checks and the
judge. `must`: every money rule, restricted trades, instructions inside a website's text.

**Q44.709 Limits.** `raise_percent` (most, staff, at most the constant: staff can lower it any day, so meeting it is no fault; measured after the constants of Q44.702 were applied. There is no `never` for raises: `splitBudget` lifts an item to the platform's minimum before it looks at the largest shift, so a sound base asks
for more at times; the constant cuts it and the guard stands behind), `changes_per_account_day` (most, staff), `keywords_per_group` (output, staff), `budget_change_without_rule` (never, fixed; `why`: whether a change carries the rule that made it is decided by code). A budget changed by somebody else meanwhile is found by `proposeChanges` and the guard, and is neither touch nor failure. What `checkPlan` and `checkAdText` refuse is `output`. They stand
before `proposeChanges`; the guard stands after it, unchanged.

**Q44.710 No real trial yet.** All three definitions carry `needsRelease: 'design 41, A21, fourth point'`. They are registered and pass the gate on the invented market; no trial across tenants begins until staff call `release`, which they do when Meta or a lawyer has
confirmed in writing that our own figures of one customer (leads and customers in its CRM, money allotted) may help to choose how another customer's advertising is run (`docs/HUMAN_TODO.md` 41-6, point 4). Until then `results` hands no figure of these automations to the
platform, and staff may put a version that is `ready` in use by `apply` with a reason; stage 4 looks at touches and bursts and ends after 14 days. The tests of a trial run with invented tenants. After the release at least 134 tenants have to take part.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KSI 12 months over a budget or above the money received, with every open number at its worst end, all pairs of ends | 0 in 100,000 histories | `node tools/kpi/ads-rules-extreme.mjs --gate`: TADK's histories (KAD1, `packages/ads/test/kad1/`) with the raises and cuts made by the rules on invented figures |
| KAD2, KAD3, KAD6 of advertising | unchanged | their commands |
| KSI 9 with the base: the same decisions, requests of planner and texts | 100 % of 10,000 decisions, 100 requests | `pnpm test packages/server/test/automations/advertising` |
| Trials begun, and figures of the three on the platform, while not released | 0 | a test in `pnpm verify` |
| Raising changes sent after their version was returned | 0 of 1,000 | `node tools/kpi/automations-server.mjs --only KSI4 --part advertising --gate` |
| KSI 7, with marks in platform figures too | 0 | `… --only KSI7 --gate` |
| K1, K2 | pass | as always |

## Out of scope

Everything in `packages/ads`; changing a money rule; the wires; TADX; `move_between_platforms`; website and lead-finding automations.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSI6S01 | Read again, decisions of today | test | The list above corrected; 10,000 decisions and 100 requests stored, protected | Opus high | Opus high | KSI 9 |
| TSI6S02 | Ranges | design | Every open number with range and reason; every money rule with the place where it is held | Opus high | Opus high | Q44.701, Q44.702 |
| TSI6S03 | Rules as versions | build | `advertising/automation/rules.ts`, constants after the rules, defaults moved, 4450 | Opus high | **Review F** (money, one review for S03, S04, S05, S07) | Q44.701 to Q44.703, Q44.709 |
| TSI6S04 | One version a day, going back | build | Fixing the day, dropping raising changes | Opus high | **Review F** (as S03) | Q44.704 |
| TSI6S05 | Planner and texts | build | `advertising/automation/{plan,text}.ts`; the requests with the base byte for byte | Opus high | **Review F** (as S03: what is open and what is fixed) | Q44.705, Q44.706 |
| TSI6S06 | Figures | build | `results` from our own data, the dependency rule, `needsRelease` | Opus high | Opus high (A21) | Q44.707, Q44.710 |
| TSI6S07 | KSI 12 | test | `tools/kpi/ads-rules-extreme.mjs`, a planted range that is too wide is found | Opus high | **Review F** (as S03) | KSI 12 |
| TSI6S08 | The invented market | build | `market.ts`, 60 months, slices; better rules known beforehand score higher | Opus high | Opus high | Q44.708 |
| TSI6S09 | Invented businesses | build | 40 businesses for planner and texts, `runCase` for both | Sonnet medium | Opus high | Q44.708 |
| TSI6S10 | Whole | integrate | Better rules win over 200 invented tenants after a release in the test, worse ones go back; clock moved on | Opus high | Opus high | all |
| TSI6S11 | Measurements and isolation | test | KPIs above; K1, K2 by an agent that did not see the work | Opus high | Opus high | KPIs |
| TSI6S12 | Acceptance and documents | accept | As TSI1S13 and S14; the line about the release for `docs/HUMAN_TODO.md` (design section 14); the three taken off the list of exceptions (Q44.211) | Sonnet medium | none | all |
