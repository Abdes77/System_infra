# Plan review, track TADO

20 steps. Free: TADOS03, TADOS02a, TADOS04, TADOS02b, in this order; then the pause; then TADOS01 and the rest.

## Decided by the planner

- **Free**, each judged against `main` of 23 December 2026. Cases (02a, 02b) are data; other tracks' words stand in them as text. 4180:
  the migrator applies every file not yet recorded, whatever its number, `check:migrations` knows no order, the foreign keys go to
  `platform.tenants` only. Health is a pure function of facts whose shape the contract fixes.
- **TADOS06 is not split** into the wires that are in `main` and the two that are not: the second half would cost another builder, review and
  full verify for about 100 lines, and nothing waits for the first.
- **Nothing else is split off as free.** The numbers of a stop come from one SQL query, so a function beside it would be a second
  implementation; contracts without handlers fail the staff coverage test.
- **TADOS01 has kind `integrate`**: only then does the run stop for its corrections, and a builder may not edit a brief.
- `autobuild/steps/tado-checks.mjs`: `scope`, `protected`, `save`, `verified`, `once`, `answers`, `since` were each tried red and green in a
  scratch clone, with a stand-in for `pnpm verify` and small commands. A real full run has not been made.

## Findings of the three critics

| No. | Applied | How, or why not |
| --- | --- | --- |
| S1 | yes | True: TADM's `force` sends nothing, and TADS keeps the route of a closed managed account with `kept_closed` for good |
| S2 | yes | As asked |
| S3 | yes | 150 minutes. The walk then has to read again after 45 minutes, not 60: 60 (structure) + 10 + 45 + 25 (a round) = 140. Path 9: at most 150 minutes |
| S4 | yes, with two columns more | S1 alone would hold up every later stop for ever, because an ordinarily closed managed account keeps its route. `open_accounts` and `quiet_since` in `ads_stop_checks` let such a pair leave the set; see "How S1 to S4 fit together" |
| S5 to S8 | yes | An unreadable first-timer's row goes when the tenant turns out to have no settings. S8 takes the planner's rule for "no figure ever read" |
| Shapes | yes | Contract section 4. Path 12 is proven in `read-tenant.test.ts` (TADOS07) |
| P1 | yes | Contract section 7, both briefs; `tado-checks.mjs since` compares with the commits `TADOS11: review` and `TADOS14: review` |
| P2 | yes | 02b has a reader file of its own, so that 04 and 02b own no common file |
| P3 | yes | Contract section 7. In a pair no builder runs `save`; the session does, for the first step too, because the second builder may still work |
| P4 | yes | `gate` does not look at the pause, `next` does (read in `ab.mjs`). The pause stands before the gate of 02b's **review**: after the build gate `next` is still needed to issue that review. One pause for all five needs, not two |
| P5 | yes | Contract section 2, with `erp_perf` in the list. Not run here |
| P6 | yes | Contract section 1 |
| P7 | yes | `verified` compares the whole code tree. A review that changed only tests may name them instead of a second full run, as before |
| P8 | yes | True: `git add` with one unknown path adds nothing, so `pathsHash` is the same before and after. `protected` runs in every step, not only in TADOS10. 29 questions in `TADO-names.md` |
| P9 | yes | The gate runs `pnpm verify` through `once`, so the review's gate does not repeat it. Its limit there is 3,600 s, because a green run takes up to 1,900 s; the plan's 1,000 s are unchanged |
| P10 | yes, as a note | 4180 keeps `daily_limit`. If TADR is in `main` first, the column gives way and stays unused; else TADR reads it. TADOS05 only counts and does not read the limit; its brief says so |
| P11 | yes | Next section |

**How S1 to S4 fit together** (Q41.1922)

| Pair | Answer |
| --- | --- |
| Has an open account | Confirmed when read (under 90 minutes) and structure (after the stop, under 150 minutes) show nothing; else running or not read |
| Disconnected before the stop | In the set and not read until one reading after the release; quiet then: out of the set |
| Managed account closed before the stop, route kept | Out of the set once a reading before the stop saw it quiet; a closing between that last reading and the stop is not read until the stop ends |
| Closed or disconnected after the stop | Confirmed when structure was read after the stop, and it does not age; else not read until the stop ends: it can truly not be asked any more |
| Force-closed or access lost with campaigns that may be active | Not read, at every stop, never running: nobody can pause them |

One limit is left and stands in the spec: a closed account leaves the set by our mirror, without a new question to the platform.

## Asks to the chain session

- **TADS (TADSS19b):** a tenant without a row of `ads_exposure` ranks **first** in the wake, not as the smallest (Q41.1921: nobody can say it is
  small). Its own test should say so, because TADO has to pass that test unchanged. If TADS keeps its rule, the session takes that test out of
  TADOS10's `protect`, and TADOS10 changes exactly that assertion, with a line in `docs/DECISIONS.md`.
- **TADS:** under a stop, structure once when the pauses are out and then every 60 minutes. Without it `done` comes late and goes again after
  150 minutes until the next reading.
- **TADS, TADM:** an instant of closing on `ads_accounts`, if there is none (question N09): it orders the closed accounts of a pair.
- **TADR:** `daily_limit` and `dailyRequests` are one number; the later track reads the other's.

## Warnings of validate

- "milestone M0 has 4 steps but no integrate step": TADOS01, kind `integrate`, is the next step after them and compares all four with merged code.

## Open until TADOS01

- **A managed account of a closed tenant that still spends** (asked by the chain session, 23 December 2026: "its own red line, from the
  account-level figures"). It is our money. No free step has it, and it does not fit into `adsHealth` as it stands: a tenant that is not
  active gets no overview row (Q41.1908) and is left out of the lists (Q41.1940), so a reason there would be seen by nobody. When TADOS01
  is done, the session adds it by `replan`, with the case first: what TADM's closing leaves behind (`closed_at`, the cap; the chain
  session passes on TADM's answer), who still reads account-level figures of a closed tenant (no job of its own runs), and where staff
  see it. Proposed: a critical alert rule in TADOS15 with the reading in TADOS07 and TADOS08; `health.ts` only if closed tenants get a row.
  **Decided by the chain session, 23 December 2026:** the proposal is taken (alert rule in TADOS15, reading in TADOS07 and TADOS08, by
  `replan` after TADOS01). TADM is asked for the reading after closing: a platform job over its own table of managed accounts, no tenant
  job and no tenant rows, once a day until the account is gone or closed at the platform; it names the reading. If TADM has not answered
  by then, the rule is written against a port with a stand-in, and the report says that nothing feeds it yet.
  **TADM's answer, passed on by the chain session, 23 December 2026** (its contract 6.23 to 6.27 on `claude/final-build-tadm`, migration
  4126, step TADMS05c; the merged code wins, question N30): `platform_api.ads_closed_accounts()`, for `erp_admin` only, one row per watched
  account of a closed tenant: `slot_id, platform, external_id, tenant_id` (null: deleted or forced)`, currency, since` (never null)`,
  read_at, read_ok_at` (last whole reading)`, failed_since, new_minor` (spent after closing)`, new_at, running, capped`.
  - Two alerts: critical when `new_minor > 0`; stale when `coalesce(read_ok_at, since)` is older than 36 hours. A failed reading never
    counts as zero, and an unknown `new_minor` is not "nothing spent".
  - It is a platform reading, so TADOS15 calls it itself; TADOS07 and TADOS08 need nothing for it.
  - `tenant_id` can be null: the subject of the alert is the account (`slot_id`), not the tenant.
  - The runbook (TADOS19) says that Google without invoicing and Microsoft have neither closing nor cap, so there this alert is the only
    net, and what staff do then.
  - TADM is one of the five needs of the pause, so no stand-in is needed unless TADMS05c is missing from the merged code.
  - From TADM's report on that step (`autobuild/reports/TADMS05c.md` on `claude/final-build-tadm-c`, where the function exists under this
    name): an account that is closed at the platform but still listed there comes back into the function once a day until it was looked at.
    So the critical rule does not go by `new_minor` alone, else it opens again every day for old spending: it also asks whether `new_at` is
    newer than what the last alert already told. The stale rule can show wrongly in the same hour: it waits for the next look.

## Changed on 24 December 2026

- TADOS05 and TADOS06 no longer wait for TADOS01: the spec's "Order" says they need only TADH, and only the wires. Every other step stays
  behind TADOS01. At this date none of the five needs is in `main` (dcf8366bc); TADH is pull request 184, at the head of the lane.
- Not split, again: a half of TADOS06 for the three wires in `main` would cost a builder, a review and a full run, and nothing waits for it.
- **Screens** (owner, 23 December 2026; `autobuild/CHAIN.md` "Screens are built with their feature", `docs/REQUIREMENTS.md` section 23, builder
  rule 16; confirmed by the chain session on 24 December): "no screen" in the spec no longer holds. At the `replan` after TADOS01 the
  session adds steps for TADO's four staff screens (Overview, Changes, Alarms, Manager accounts), in the design of
  `autobuild/designs/vanyre/`, each with its browser test and `pnpm test:a11y`. Limits: the shared shell is TUI01's, so what it lacks is
  reported to the chain session and not built; staff code only in blocks-staff, api-contract-admin, server-admin and apps/admin; a screen
  that cannot be finished before TUI01 is in `main` is reported as not built. The row "Manager accounts" in `autobuild/UI_DEFERRED.md` goes
  when that screen is built.
- **K1**: the four tables in `NOT_COMPARED` are accepted by the chain session; the Fable review of TADOS14 reads that line and the test that
  `erp_client` has no right on them (`packages/db/test/ads-overview-tables.test.ts`).
- **Orders 477 and 484 of the board** (24 December 2026), for the `replan` after TADOS01; check first that pull request 216 is in `main`:
  - Lock order: a staff procedure that locks a tenant takes the tenant first, `packages/server-admin/src/tenant-lock.ts`. For TADOS08 (Q41.1908
    locks the tenant `for key share` first already), TADOS10 and TADOS14. TADOS10 compares it with Q41.1921 (the wake locks the tenants, the
    row of `ads_platforms` comes last) and reports a contradiction instead of choosing.
  - Money on the screens: digits from the one table in `@erp/money`, never `Intl`, never `/100`.
  - A screen with its own cache of a person's data outside the query clients listens to `onOtherUser` of `@erp/runtime`.
  - Google bills surcharges by country on top of the account's budget (up to 5 % in Austria, 2 to 3 % in the United Kingdom, Spain, France,
    Italy and Turkey, none in the United States), and they are not in the spent figure: wherever a staff screen shows "spent" for Google, it
    says that this is the platform's cost before surcharges, until the money track settles a reserve. The runbook (TADOS19) says it too.

## Asked for the staff screens (chain session, 25 December 2026)

**This replaces "Screens" above.** The screens of part 41 are tracks of their own, TADU1 to TADU5 (specs in pull request 224); TADU2 builds
the staff's Overview, One tenant, Changes, Tasks, Manager accounts and Money on TADO's procedures and needs TADO in `main`. TADO builds no
screen and writes no row in `autobuild/UI_DEFERRED.md`: its row "Manager accounts" goes when TADOS06 is closed, TADOS19 copies no rows, and
each step report has `For the screens:` with what a screen must show. The notes on money digits and on Google's surcharges stay as facts the
answers carry (currency, `spentBeforeSurcharges`), since the screens are not ours.

To do by `replan` after TADOS01, each with its case or test:

| Asked | Where | How |
| --- | --- | --- |
| Contract types as early as possible | a new step TADOS01a, straight after TADOS01 | the zod schemas and types of the thirteen procedures in `packages/api-contract-admin/src/advertising/`; mounted when their handlers exist (TADOS13, TADOS14) |
| The staff member's name beside each staff id | TADOS13 | `stopped.by` (`platforms.list`), who set the facts and who switched the overview off: `{ id, name }`; staff tables are read only in `packages/server-admin/src/auth/` (`names.ts`), one more statement of the twelve; the name only, no address: `staffNames` answers the e-mail when the name is blank, so its answer is not used as it stands (rule of `staffDisplayName`: null then). For ids that TADS's and TADM's procedures return: theirs |
| How many tenants and campaigns a stop would touch, per platform and for `all` | TADOS13 | `platforms.list` gives the entry `all` its counts too, each tenant counted once. Tenants: the same condition as the wake of `stopPlatform`, so that the number asked and the number woken agree; campaigns: from the overview, with how old it is and how many tenants are not read |
| Live check owed or done | TADOS13 shows it, TADOS14 sets it (`platforms.setFacts`) | nothing stores it today: a nullable `live_checked_at` in `ads_platform_facts`. 4180 is not in `main`, so the file is corrected and no new number is needed; if it is in `main` by then, ask the chain session for the number |
| Waiting places and our pace | TADOS13 | from TADR when it is in `main`; until then null and a line in the hand-over, as Q41.1945 does |
| Microsoft's two account settings and its refused places file | hand-over line | from TADB2, later; null until then |
| The mounted path of fees and funds | question N31 of TADOS01 | they are TADY's procedures; TADO uses the path TADS names in its contract step and gives no second one |
| One call per screen, a feature key per procedure | TADOS13, TADOS14 | already so (Q41.1940, `admin.core`); the review checks it |

**From TADS's plan of 25 December** (`15614b35d` on `claude/final-build-tads-e`; planned names, merged code wins): `ads_accounts.closed_at` (its
03a, answers N09); the budget hint `budget_usd_cents` beside the exposure (05b) and the order of a stop (19b); a repeated stop changes nothing
stored and wakes again (19b); `updated_at` strictly forward (05b); path `admin.advertising.funds.*` (25a, 26a). All fit TADOS10 and TADOS11.

**Order 652** (jobs in a restricted or shut account run only when named on a list): TADO has no tenant job. Its parts `adsQuota` and
`adsOverview` are parts of the staff worker's tick, read only and never pass `runJob`, so they run in every billing stage. But a stop rests on
TADS's `advertising.watch`: question N32 of TADOS01: is it on that list for restricted and shut accounts? If not, such a tenant is counted
like one whose key is off (`keyOff`), and never as done.

**Ruling on staff names** (chain session, 25 December 2026): TADS adds `staffDisplayNames(ids: readonly string[]): Promise<Map<string, string | null>>`
to `packages/server-admin/src/auth/names.ts`, null for a blank name or one that holds an address. TADO adds none of its own; TADOS13 answers
`{ id, name: string | null }` with it. TADO's steps that return staff ids all come after TADS is in `main`, so no stand-in is needed.
