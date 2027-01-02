# Fable reviews owed (one list for the whole build)

Until 22 December 2026: The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

**Changed on 22 December 2026** (the owner: "Fable should be used when it is required"): the reviews no longer wait for the end. `autobuild/COORDINATION.md` section 13 names the four kinds of review that are required on Fable; a line below of one of those kinds is still owed and is done now, as each account's Fable usage allows; every other line is closed as done on Opus. The keeper of main sorts the list once.

Sorted on 31 December 2026 for the lines of chains A, B and E: 272 rows are closed and taken off, each with its evidence in `autobuild/reports/fable-owed/SORT.md`; 248 were left to do; what is left of them now stands under "What chain E still owes".

Done on Fable on 2027-01-01 and taken off the list: 16 rows, the log tables, the staff side and background error reports (`autobuild/reports/fable-owed/logs-staff.md`). No company can read or change another's log, and no high or medium finding. LS-1 to LS-4, all low (open; two are missing tests). 37 planted faults: 32 red, 2 halves of one double guard, 3 green (LS-3, LS-4). Two rows stay on the list for the part named in them.

Done on Fable on 2027-01-01 and taken off the list: 17 rows, workflows, for permissions and isolation (`autobuild/reports/fable-owed/workflows.md`). No stranger and no other company can start or feed a run, and nobody decides an approval who may not. WF-3 medium, WF-1, WF-2 and WF-4 low (open). 33 planted faults: 30 red, 2 held by a second check, 1 green (WF-4).

Done on Fable on 2027-01-01 and taken off the list: 17 rows, company sign-on (OpenID Connect, SAML) and the directory feed (SCIM) (`autobuild/reports/fable-owed/sso-scim.md`). Sound, and the tests can be believed: 151 planted faults, 139 red. SSOSCIM-R1 to R4, all low (open; three are missing tests). One row stays on the list for the rest of its merge.

Done on Fable on 2027-01-01 and taken off the list: 10 rows, restore and deletion of a company (`autobuild/reports/fable-owed/restore-deletion.md`). Isolation, sign-in and permissions hold. RD-1 medium, RD-2 low (open). 28 planted faults, 25 red; the 3 others are held by a second guard.

Done on Fable on 2027-01-01 and taken off the list: 3 rows, what the review of billing had left of sign-up, trials and plans (`autobuild/reports/fable-owed/signup-rest.md`). Nobody sees or finishes another person's sign-up, and no session has an unproven address. SR-1 medium, SR-2 to SR-5 low (open). 41 planted faults, 39 red.

Done on Fable on 2027-01-01 and taken off the list: 1 row, TWS1S12, the server of the websites of customers. Holds with conditions: no way from one company to another, and no version online without a person's yes. What it asked for was built as "repairs 1" of TWS1 (`docs/DECISIONS.md`) and read again (`autobuild/archive/TWS1/reports/TWS1repairs1.review.md`).

Done on Fable on 2026-12-31 and taken off the list: 15 rows, the request path, limits, record tables and the isolation tests (`autobuild/reports/fable-owed/request-limits-records.md`). Sound: no way found for one company to reach another's data, and the isolation suite can be believed. RLR-1 to RLR-5, all low (open; four are missing tests). 72 planted faults, 65 red. Three rows stay on the list for the part named in them.

Done on Fable on 2026-12-31 and taken off the list: 10 rows, the customer portal, its policy, public links and domains (`autobuild/reports/fable-owed/portal.md`). Sound. P-1 and P-2, both low and about availability only (open). 13 planted faults, all red.

Done on Fable on 2026-12-31 and taken off the list: 16 rows, payments, plans and sign-up of a paying customer (TUI08) (`autobuild/reports/fable-owed/billing.md`). The money paths hold: no way found to a second charge, a charge not shown, or another person's sign-up, workspace or payment. BIL-1 medium, BIL-2 to BIL-4 low (open). 45 planted faults, 43 red. Three rows stay on the list for the part named in them.

Done on Fable on 2026-12-31 and taken off the list: no row of its own (asked for after the review of the access policy), who may publish a configuration that gives rights (`autobuild/reports/fable-owed/publish-delegation.md`). The check holds for what the contract names, on publish and rollback alike. One medium and six low findings (open). 11 planted faults, 10 red.

Done on Fable on 2026-12-31 and taken off the list: 21 rows, the sign-in core (`autobuild/reports/fable-owed/signin.md`). Sound: no way found to a session, or a stronger one, than the rules allow. Two low findings, SI-1 and SI-2 (open). 38 planted faults, all red. One row (TUI01's last merges) stays on the list with its permission half.

Done on Fable on 2026-12-31 and taken off the list: 18 rows, the access policy inside one company (`autobuild/reports/fable-owed/access-policy.md`). 17 sound, 1 with a finding: AP-F1 (medium, new, open). 40 planted faults, all red.

Done on Fable on 31 December 2026, before it came on the list: the rights review of track TUI10, by one review of the whole track (`autobuild/archive/TUI10/reports/TUI10rights.review.md`: accept, no must or should finding). The merge of bundle 21 after it was reviewed on Opus (`TUI10merge2.md` there). Nothing is owed.

Done on Fable on 31 December 2026, before it came on the list: track TAS1, by one review of the whole track (`autobuild/archive/TAS1/reports/TAS1S13.review.md`). Nothing is owed.

Done on Fable on 31 December 2026, before it came on the list: the rows of track TINB4, by one review of the whole track (`autobuild/archive/TINB4/FABLE_OWED.md`; the repairs, reviewed on Opus, in `autobuild/archive/TINB4/reports/TINB4closing-repairs.md`). Nothing is owed.

Done on 30 December 2026 and taken off the list: the nineteen rows of track TADY, by one review of its whole money code on the merged head (`autobuild/archive/TADY/reports/MERGE29.review.md`; its repairs, reviewed as usual, in `MERGE29R.review.md`).

Done on Fable on 29 December 2026 and taken off the list: the two rows of track TSI1, S11 with the two merges of main (`autobuild/archive/TSI1/reports/TSI1S11.fable.review.md`) and S12a (`autobuild/archive/TSI1/reports/TSI1S12a.fable.review.md`). No must finding; what they led to is in `autobuild/archive/TSI1/reports/TSI1.repairs2.md`.

Done on 25 December 2026 and taken off the list: the five rows of track TS9C (its reports `autobuild/archive/TS9C/reports/*.fable.review.md`, no must finding).

Done on 23 December 2026 and taken off the list: the design review of part 45 (`docs/design/part-45-review.md`, "Second review").

## What chain E still owes (1 January 2027)

The reviews stopped at the bound on the use of Fable (board order 1329), not because the list was empty: **105 rows** of chains A, B
and E and of the keeper are left. Each row stands below, with the part that is left where it was read in part.
The rows of chains C, D and F stand below as well and are not counted here.

| Subject | Rows | Kind | Advice: read before |
| --- | --- | --- | --- |
| Formulas, data sources, print, reports, CSV import | 14 | rights, isolation | the first paying customer |
| Settings store and design packs, scripts, offline settings, finder, browser memory; the unread rest of three merges, of the K2 cuts, of the log readers and of TUI01 | 19 | rights, isolation | the first paying customer, as far as a sold plan holds it |
| Connector sign-in, inbox, scheduling, knowledge (read, not run: `connectors-inbox.md`) | 13 | isolation, rights | one of them is in a sold plan |
| Inbox AI signals, the AI step of workflows, ad texts | 3 | the assistant | one of them is in a sold plan |
| Advertising door (TADH) | 21 | isolation, sign-in, money | advertising is switched on |
| Advertising spending guard (TADK) | 20 | money | advertising is switched on |
| Advertising wires: TikTok, LinkedIn, Meta | 15 | money, personal data | advertising is switched on |

## The rows

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md`. **Read in part on Fable; left: A in part: kind checks of tenant-store/loader not read** |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md`. **Read in part on Fable; left: A in part: config merge.ts, diff.ts not read** |
| T15V | T15VS01 | review of the shared vendor request (network boundary carrying the access point's key), done on Opus at high | commits `2658350058d1`, `d636cf7e` |
| T15V | T15VS01 (review repair) | independent review of the `closureMove` delete rewrite in `packages/permissions/src/server/org.ts` (permissions area), done on Opus at high: approve | `d636cf7e`; `autobuild/reviews/T15VS01-org-closure.independent-review.md` |
| T15V | T15VS04 | review of the Storecove access-point adapter (handles the API key), done on Opus at high | commits `16b2d0ed52a3`, review commit of T15VS04 |
| T15V | T15VS05 | review of the access-point stand-in tests and the key-leak proof, done on Opus at high | commits `029705199ead`, review commit of T15VS05 |
| T15V | T15VS07 | review of the harden step of both adapters (network boundary carrying the key), done on Opus at high | commits `6f5bce906b90`, review commit of T15VS07 |
| T15X | plan review | completeness critic of the plan done on Opus (Fable reviews wait for the owner); no step of the track changes isolation, sign-in or permissions | `autobuild/archive/T15X/FABLE_OWED.md` |
| T10A | T10AS05 | independent review (section 12) done on Opus at high; Fable second look owed: the job `print.render` and `print.outputs.cleanup`: the job acts as the person, one tenant per statement, nothing removed that is attached | `git log --oneline --grep '^T10AS05'`: 98892bc8, 11687f37. **Read in part on Fable; left: F: job files print.render/outputs.cleanup not read line by line, tests run** |
| T02B | T02BS20 | Independent review (isolation hardening of the whole track: attack cases, K1 self-test, tool env isolation) (done on Opus at high) | commits 28fa363..abfea3c. **Read in part on Fable; left: the env isolation of the measuring and rehearsal tools; the self-test leak that drops a policy, not run** |
| T10B | T10BS01 | independent review (section 12, permissions; frozen `docs/contracts/records.md` §6.7) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: `thenBy` of `store.totals` through the same policy and `fieldSql` path as `groupBy`, the unchanged SQL of queries without it, the record line | commits: 0581526a, a829d1af. **Read in part on Fable; left: F part: only use in print/load.ts read; store thenBy/loader code not** |
| T10B | T10BS13 | independent review (section 12, tenant isolation and permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the loader's report flag: exact counts, hidden measures as null, key labels and names, the deadline, every read through the person's store | commits: 2fcf7968, f11d357c. **Read in part on Fable; left: F part: only use in print/load.ts read; store thenBy/loader code not** |
| TINB | TINBS04 | independent review of resolveSocketTarget and mail-socket.ts (outgoing-call gate) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TINB | TINBS18 | independent review of the inbox.send job (exactly-once parts, suppression, secrets) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TINB | TINBS10 | independent review of the webhook route (mapping to the tenant, signature before write) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TINB | TINBS12 | independent review of the sweeper, the route reconcile and the received notification (isolation, routes) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TINB | TINBS14 | independent whole-track isolation review (design 6 and 13 L7) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| T19A | T19AS10 | independent review of `platform_api.script_run_target` and `scripts_of_tenant` (trust of the tenant id, no code returned, grants) and the frozen change to `docs/contracts/tenancy.md` §3 done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS09 | independent review of the script tables (`tenant.script_invocations` protected with `tenant_id` first, no client reach to `platform.script*`, restore kinds; tenant isolation) done on Opus at high; Fable second look owed | commits: see step |
| TOAU | TOAUS01 | independent review of integration_oauth and platform_api.oauth_state_put/peek/take (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; planted faults only in part** |
| TOAU | TOAUS03 | independent review of the OAuth token store (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; planted faults only in part** |
| TOAU | TOAUS07 | independent review of the schedule connections.oauth.refresh and the notification connections.oauth.failed (tenant jobs) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; planted faults only in part** |
| T21B | T21BS02 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `a184fbc8`, `d9833fcf`. **Read in part on Fable; left: F: offline/settings.ts not read (its isolation test ran)** |
| T21B | T21BS05 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `1f697cd9`, `8b449e62`. **Read in part on Fable; left: F: offline/settings.ts not read (its isolation test ran)** |
| TINB3 | TINB3S07 | independent review of takeover, signals, opt-out, the send-time withhold and inbox.handoff recipients (permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md. **Read in part on Fable; left: D: inbox/signals.ts not read** |
| TSET | TSETS03 | independent review of tenant.module_settings, platform.module_setting_presets and platform_api.module_setting_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS08 | hardening pass (13 attack cases, repairs) reviewed inside the independent whole-track review TSETS09 on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md. **Read in part on Fable; left: B: step not judged; code read under S04-S06, migrations/definer functions not** |
| TSET | TSETS09 | independent whole-track review (isolation and permissions of the settings registry) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md. **Read in part on Fable; left: B: step not judged; code read under S04-S06, migrations/definer functions not** |
| T07D | T07DS08 | independent review (section 12, tenant isolation) of `formula.reconcile`, `formula.recalc` and `writeComputed` writing records as the system; records.md §6.15; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS09 | independent review (section 12, permissions and isolation) of `RecordStore.computed` and `records.computed` reading under the reader's permissions with `partial`; records.md §1; done on Opus at high, Fable second look owed | commits: (filled at build). **Read in part on Fable; left: B: records.computed handler only; store method not read** |
| T07D | T07DS10a | independent review (section 12, tenant isolation) of `tenant.formula_links`, `computeJobValues` and `RecordStore.recompute` computing and writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10b | independent review (section 12, tenant isolation) of `formula.recompute` (record events and `formula.values.changed`, targets through `formula_links` and `record_links`) writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS15 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07d.test.ts`, the eight attack cases and three job cases, the review list of design 5 (T07D); extra scope added at the milestone refresh: `config.resolved` (`resolveConfig` applies `effectivePolicy`, no computed field or formula text over a hidden input, computed fields `readonly: true`; configuration.md §5.5, §5.8); done on Opus at high, Fable second look owed | commits: (filled at build) |
| TSCH | TSCHS07a | independent review of the Calendly connect flow (route claim, sealed key, subscription) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TDSN | TDSNS10 | Independent review, section 12 (design selection: settings, permission design.manage, feature key design.packs, the tenant table, the definer function and the public pack routes) done on Opus at high; Fable second look owed | `9cc76a7b`. **Read in part on Fable; left: F: platform definer migration and public pack routes not read (tests only)** |
| TDSN | TDSNS10 (review) | Review of the TDSNS10 repairs (done on Opus at high) | `650cc980`. **Read in part on Fable; left: F: platform definer migration and public pack routes not read (tests only)** |
| TKNW | TKNWS05 | independent review of the crawl's use of the gate (site policy, redirects, robots, private addresses) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS05.review.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TKNW | TKNWS11 | independent whole-track review (gate policy, redirects, robots, quote checks, prompt as data, AI allowance, tenant scoping) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| TKNW | TKNWS11 (review) | independent review of the whole-track review's repairs done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.review.md. **Read on Fable; left: read whole on 1 January 2027, no fault proven; the run of its tests and planted faults** |
| T11A | T11AS05 | independent review (isolation: remaining readers) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `a411bf0b`, `5e071e85`. **Read in part on Fable; left: the insides of export, restore and deletion where they read the dated log tables** |

## Track T06A: live updates (the change feed)

Owner rule of 9 December 2026: no Fable agent until the owner says so. Each review below runs on
Opus at high by an agent that did not see the work (the independent review of
`docs/REQUIREMENTS.md` section 12 and of every frozen-contract change); a Fable second look is
owed. The commits are filled in at closing. Open: 7, and up to 2 more (T06AS09 and T06AS10b owe a
line only when their reports carry `Fable owed:`, that is when they changed isolation or permission
code).

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
| T12E | merge of main, 22 December 2026 | independent review of the merge (frozen contracts, sign-in path) done on Opus at high in place of Fable; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except the merge commit `5dfd6c665` itself (the frozen files and the sign-in path it left were read in the diff against main `b97228fce`), still open | 5dfd6c665. **Read in part on Fable; left: the other 32 resolved files of the merge 5dfd6c665** |

## Track T21C: offline use in the app

Owner rule of 9 December 2026 (chain B): no Fable agent until the owner says so. Each review below
runs on Opus at high by an agent that did not see the work; it is also the independent review of
`docs/REQUIREMENTS.md` section 12 (tenant isolation, sign-in, permissions) and, for T21CS09f, of the
frozen-contract change. **Done on Fable at high on 23 December 2026, all 8, open: 0** (`autobuild/archive/T21C/reports/T21CSECURITY.review.md`: one medium finding, repaired). Before that, a Fable second look was owed for each (T21CS09 of the spec was split into T21CS09a, b and c by plan review round 1). Ids as re-planned on 21 December 2026.

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
## T05


- T15P T15PS01a: review of the fail-safe provider choice rule (`taxProviderChoice`) and the input checks that must never echo an address, id or key — commits: 4ac70b035, 910066b4b
- T15P T15PS03: review of the Stripe driver's calculations: the secret key in the Authorization header, the Stripe-Account header, no key or address in logs, the error mapping — commits: c7ee2e712, db3a80ff2
- T15P T15PS04: review of transactions and reversals: the key on two more posts and a read, the idempotency keys that decide whether a tax transaction is recorded twice — commits: e0ea62838, 0301033a6
- T15P T15PS05: review of the start-up refusal without `STRIPE_TAX_API_KEY`, the fake refused in production, and the test seam — commits: 7aabbaccd, 6c6f9a3b7
- T15P T15PS06: the security pass and threat-model rows of the adapter, and their review — commits: 718e1dc01, 3a18c9203
- T15P plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: 74f440bb7

## Track T06C: tenant limits

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T06C | merge of main (closing) | independent review of the merge resolution on the request path (host cache and front door beside main's workspace alias and staff gate), the CSV import paths and the merged frozen `docs/contracts/tenancy.md`; reviewed on Opus at high, approved | 593e1450, review b0cbc6a2. **Read in part on Fable; left: the CSV import paths** |
- T15J plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: af5f6f0bf
- T18P plan review: completeness and architecture critic, run on opus high instead of fable — no commits (plan)
- TIMPFB plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — no commits (plan)
- TADT TADTS03b: independent review of `accountOf`, which keeps one tenant away from another tenant's account, and of the credential placeholder (was fable high, ran on opus high) — commits: f7bc3a9b7, review commit of TADTS03b
- TADT TADTS06: independent review of campaign creation: stopped explicitly, a budget that cannot raise itself, one creation per request id, end days across clock changes (spending) (was fable high, ran on opus high) — commits: 4e2acffd, review commit of TADTS06
- TADT TADTS07: independent review of ad group creation: end day, bid, targeting that TikTok would silently ignore, restricted categories (spending) (was fable high, ran on opus high) — commits: 628ef282, review commit of TADTS07
- TADT TADTS09: independent review of the changes: a stop TikTok did not make must never read as success (was fable high, ran on opus high) — commits: 6b2faa22, review commit of TADTS09
- TIMPD1 TIMPD1S05: independent review of the matching and field decisions of part 40 (design D5 line by line; a person's value lost; two people as one), run on opus high instead of fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") — commits: 40c107625, 4ceb2acc5
- TIMPD1 plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: (none: plan only)
- TADK TADKS02: independent review of the spending rules in `CAPABILITIES` against the vendors' pages (was fable high, ran on opus high) — commits: 31f708d15, and the review commit (git log --grep '^TADKS02')
- TADK TADKS09: independent review of the cost cases (was fable high, ran on opus high) — commits: 85c067fa1, and the review commit (git log --grep '^TADKS09')
- TADK TADKS09B: independent review of the guard's and the watchdog's cases (was fable high, ran on opus high) — commits: 21db01ac7, and the review commit (git log --grep '^TADKS09B')
- T13F T13FS02b: second look at the AI step's runner (rendering as the principal, model input, injection frame; independent review done on opus high) — commits: 59ac122cd, 47dad7dc1, 5614e5096, 30515c96d
| T14E | T14ES01 | independent review of the three tenant tables and the revoked DELETE (tenant isolation, frozen clause; done on Opus at high) | `git log --oneline --grep '^T14ES01'`: 22a1163ce, 84069bec5 |
| T14E | T14ES02 | independent review of the race-safe create around commitChange (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES02'`: 8086baf53, c9334c689 |
| T14E | T14ES03 | independent review of the per-tenant default-entity online step run as the migrator (design 5 item 7; done on Opus at high) | `git log --oneline --grep '^T14ES03'`: 719f8a30c, 7e3e97fdb |
| T14E | T14ES04 | independent review of the entity write actions (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES04'`: fc8b4b2a2, 983c5944d |
| T14E | T14ES05 | independent review of the `money.entities.*` procedures (permissions, design 5 item 6; done on Opus at high) | `git log --oneline --grep '^T14ES05'`: 6c23a5b92, d7a18c93f |
| T14E | T14ES06 | independent review of `money.currencies.*` and `money.rates.*` (isolation, design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES06'`: 1fed96384, 1e007991b |
| T14E | T14ES07a | independent review of the rate source `rateSourceFor(tenantId)` (tenant isolation of rate reads; done on Opus at high) | `git log --oneline --grep '^T14ES07a'`: 47d3dc79d, 010f00b91 |
| T14E | T14ES08 | independent review of the procedure `money.rates.table` (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14ES08'`: 06b6d5999, c9db08c8b |
| T14E | T14ES09 | independent review of the store option `moneyCounts` (record store, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14ES09'`: 65b98917a, a9e7b21e5 |
| T14E | T14ES10 | independent review of totals in one currency: `convert`, `convertedTotals`, K2 case 2 (permissions; done on Opus at high) | `git log --oneline --grep '^T14ES10'`: 3085942bf, 4a7507a03 |
| T14E | T14ES12 | independent review of the hardening of the whole money path, K1 cases 3 to 9, K2 cases 1 and 2, threat model (done on Opus at high) | `git log --oneline --grep '^T14ES12'`: 00d320eaa, 3e0eaceed |
| T14F | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline --grep '^T14F: plan'` |
| T14F | T14FS02 | independent review of the entity check and the default fill in the save (tenant isolation, permissions; done on Opus at high) | `git log --oneline --grep '^T14FS02'` |
| T14F | T14FS03 | independent review of the company names read for paper and workflow texts (tenant isolation, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14FS03'` |
| T14F | T14FS04 | independent review of the CSV import and export of company codes, K1 case 11 (tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS04'` |
| T14F | T14FS05 | independent review of the hardening of the entity field, K2 cases 3 to 5, threat model (permissions, tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS05'` |
| T14F | closing | independent review of the split of K1 case 11's job test (tenant isolation, test file only; done on Opus at high) | `git log --oneline --grep '^T14F: K1 case 11'` |
| T14F | merge of main b97228fc | independent review of the merge (imports by a match field, exports from the copy, hidden fields, tenant isolation; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain.review.md`) | `git log --oneline --grep '^T14F: merge main b97228fc'` |
| T14F | merge of main 7e4746361 | independent review of the merge with T14K (isolation and matrix tests of part 14; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain2.review.md`) | `git log --oneline --grep '^T14F: merge main 7e4746361'` |
| TIMPFB | TIMPFBS07 | independent review (section 12) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TIMPFBS07'`; `packages/server/src/kept-files/` |
- TADK TADKS10: independent review of the item cost and `itemAfter` (money): a day on which a platform that keeps its published rule could spend more than the function says (was fable high, ran on opus high) — commits: bc27465a0, and the review commit (git log --grep '^TADKS10')
- TADK TADKS11: independent review of `worstCase`, the funds needed and the conversion (money) (was fable high, ran on opus high) — commits: 05f7484ec, and the review commit (git log --grep '^TADKS11')
- TADK TADKS12: independent review of the guard (money): each rule's order, what counts while judging, and an attempt to get two changes allowed that together pass a limit (was fable high, ran on opus high) — commits: 2524d12a6, and the review commit (git log --grep '^TADKS12')
| TADL | TADLS04 | second look at the address helpers, the credential placeholder and `accountOf` (review done on Opus at high) | `git log --oneline --grep '^TADLS04'`: c104bd50c, 115e16ce4. **Read in part on Fable; left: D: ids.ts, restli.ts not read** |
| TADL | TADLS08 | second look at the upload address check (the token leaves only to LinkedIn) and `createAd` (review done on Opus at high) | `git log --oneline --grep '^TADLS08'`: 2fde5e17f, 506c73391. **Read in part on Fable; left: D: ads.ts (createAd) not read** |
| TADL | TADLS11 | second look at the signature check of `leadHook` and the reading of leads (secrets, personal data) (review done on Opus at high) | `git log --oneline --grep '^TADLS11'`: cd5f75754, 246eae389. **Read in part on Fable; left: D: leads.ts not read, signature only** |
| TADL | TADLS12 | second look at hashing and the proof that no plain personal data leaves (review done on Opus at high) | `git log --oneline --grep '^TADLS12'`: 9a713b765, 63e2e19aa. **Read in part on Fable; left: D: results.ts not read, hashing only** |
| T14N | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline -- autobuild/archive/T14N/PLAN_REVIEW.md` |


## Track TADF: wire package for Meta

Run on Opus at high by an agent that did not see the work; the track's plan names no Fable at all.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TADF | TADFS04b (review) | independent review of money and time | f7ade1d03, 6156676de. **Read in part on Fable; left: D: time.ts not read** |
| TADF | TADFS10 (review) | independent review of lead forms, leads and the signature check of the lead notification | 3aa4410a7, 09d792146. **Read in part on Fable; left: D: leads.ts not read, signature only** |
| TADF | TADFS11 (review) | independent review of results: nothing plain of e-mail or phone leaves | 6953f99b2, 84d0d05eb. **Read in part on Fable; left: D: results.ts not read, hash only** |
| TADF | TADFS13 (review) | independent review of the harden step over the whole package | f978908f2, 2ab12899f. **Read in part on Fable; left: D: 13 files of the package; ad.ts, targeting.ts, leads, results, objects, figures unread** |
| T14K | T14KS01 | independent review of `tenant.country_pack_entities` and its revoked DELETE (tenant isolation, frozen clause tenancy.md §1.4; done on Opus at high) | 62c499b6f, 1fb89b790 |
| T14K | T14KS02 | independent review of the server module `packages/server/src/packs/` (the gate, and appliers run in the caller's transaction; design P11; done on Opus at high) | da85b4382, 197b40d20 |
| T14K | T14KS03 | independent review of the `money.packs.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 06996ee2f, 1105b64f6 |
| T14K | T14KS04 | independent review of the entity rules and the K2 rows and refusal cases of `money.packs` (permissions; done on Opus at high) | 90b5a20cf, a9982cf78 |
| T14K | T14KS05 | second look at the harden step: applier contract, `publishedSchemaIn(tx)`, races, threat model TK-1 to TK-6 (isolation; done on Opus at high) | 08854a5c3, f5c46a1f0 |
- TADT TADTS11b: independent review of the signature check of TikTok's lead notification (the only thing between an open address and the CRM) (was fable high, ran on opus high) — commits: 07e27148, review commit of TADTS11b
- TADT TADTS12: independent review of personal data: no plain e-mail or phone number in a request, an error or a refusal; consent respected (was fable high, ran on opus high) — commits: e300313c, review commit of TADTS12
- TADT TADTS13: independent review of moving money: direction and amount, a lost answer never sent again, the right account credited (was fable high, ran on opus high) — commits: 927da9b5, review commit of TADTS13
| part 58 | design review | DONE, 23 December 2026: independent review of the design (`docs/design/part-58.md`, the specs `autobuild/specs/TPO*`, `autobuild/tracks/part-58.json`) by an agent that did not see the work, arranged by the coordinator: changes needed first, 25 findings, all taken (design section 18). Second look the same day: all seven points that had to be changed are settled; four last text repairs were made as the reviewer worded them; ready to be cut | branch `claude/part-58-design` |

## T09F

- T09FS01 (review): what a user is given of a data source, who may edit one, and the changed clauses of `docs/contracts/configuration.md` (permissions, frozen contract); run on opus at high. Commits: 51ba20336, fad90f271. **Read in part on Fable; left: C partly: resolve.ts / procedures ranges only**
- T09FS03 (review): `dataSources.rows`: roles, the preview rule, the cache (permissions and isolation); run on opus at high. Commits: a83c4601b, e4ca1e581. **Read in part on Fable; left: C partly: resolve.ts / procedures ranges only**
- T09FS06 (review): the match branch of the job `records.import`, which writes records for a person (permissions); run on opus at high. Commits: 1c0df51ff, 89c6063d0. **Read in part on Fable; left: C not read; F read jobs/records-import.ts outside owed lines, no line verdict**
- T09FS09 (review; the spec's harden step T09FS10): the procedure, the cache, the firing and the match read end to end; run on opus at high. Commits: e483fca7c, 2f3786d55, 79f09567b.
- T09F first merge of main (review): the preview rule of configuration.md §8.3 applied to data sources (permissions, frozen contract); run on opus at high. Commits: 51220d571, 22a820f0a.
| chain D repair | sql-isolation slices | second look at the frozen tenant isolation contract test cut into slices (`packages/db/test/contract/sql-isolation.test.ts`; independent review done on Opus at high); the chain session arranges it | `git log --oneline --grep '^sql-isolation slices:'`; `autobuild/reports/sqlisolationslices.review.md` |
| TIMPK | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPK/PLAN_REVIEW.md` |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| TIMPP | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPP/PLAN_REVIEW.md` |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| T15I | T15IS14 | done 31 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15I-final.review.md`): independent review of the roles that may post and pay | `git log --oneline --grep '^T15IS14'` |
| T15I | T15IS06 | independent review of posting an invoice: who may, what is written as the system, the gap-free number | **done as required on 25 December 2026: `autobuild/archive/T15I/reports/T15IS06.review.md`**; `git log --oneline --grep '^T15IS06'` |
| T15I | T15IS07 | done 31 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15I-final.review.md`): independent review of the proof of gap-free numbers and balanced amounts | `git log --oneline --grep '^T15IS07'` |
| T15I | T15IS09 | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15I-owed-09-10-12.review.md`): independent review of credit notes: rights, amounts, the change of the credited invoice | `git log --oneline --grep '^T15IS09'` |
| T15I | T15IS17b | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15IS17b.review.md`): independent review of the payments a deletion keeps: which tenant's rows go into the files and which are removed | `git log --oneline --grep '^T15IS17b'` |
| T15D | T15DS11 | second look at the whole track, whose reviews were done on Opus at high: the guards (T15DS01, migrations 1510 and 1515), the tables (T15DS02) with the restore change under `packages/server-admin/src/restore`, the registry and schema rule (T15DS04), the store writes (T15DS06, T15DS07), the system writes (T15DS08, T15DS08b), the isolation and permission cases (T15DS10), the dry run and the number rules of T15DS11 | 64456f2ec d6726c82e (S01), cfb0813d3 3b1fec3e1 (S02), ffc633ffa a5e93cce4 (S04), 89ce83e24 bdbe4e508 (S06), cccd4231d 406b51fac 49ef60310 (S07), ccdf08c2b add2dcb3b (S08), a300ef2d5 62a61e0a1 6694df5e0 (S08b), 66a44082b 81414c9e8 (S10), with the commits of T15DS11 |

## Track TS9B: stored totals in the record store

Planned on Opus at high; the commits are filled in at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |

## Track TIMPV1: the source interface, its test kit, Pipedrive

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPV1 | plan review | completeness and architecture critic of the plan and the nine briefs (runs on Opus at high) | daf554283, 7695e3788; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S04 (review) | independent review of the runner `packages/server/src/intake/sources/run.ts` and the word `import` in `ConnectorCallSource`: which connection, tenant and operation a source can reach, the V lines of the design review (runs on Opus at high) | 1cca0c6ee, 58f89f525 |
| TIMPV1 | TIMPV1S05a (review) | review of the Pipedrive connector: a token with write rights, only GET, only the fixed host (runs on Opus at high) | 30e93cac4, 051083250; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S08 (review) | independent review of the hardening of the runner, the kit and Pipedrive, by an agent that saw neither the build nor the step (runs on Opus at high) | af18fa096, 73f6cced3 |
| TIMPVJ | TIMPVJS08 (review) | independent review of the sign-in entry of jobber (review runs on Opus at high) | passed on 25 December 2026: no fault found in the sign-in entry, the connector or the source; two tests added, 60 planted faults each turn a test red; P1 of the shared code stays open at high; commits: 3583631c6, 3550d6f78 |

## TIMPA

| TIMPA | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPA/PLAN_REVIEW.md` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
| TIMPS1 | TIMPS1S02 | the independent isolation review of the nine tables (migrations 4000 to 4003), done on Opus at high | `git log --oneline --grep '^TIMPS1S02'`: 8fa2cec9d, 100c3010f |
| TIMPS1 | TIMPS1S04 | the independent permissions review of whose project it is (projects, runs, procedures), done on Opus at high | `git log --oneline --grep '^TIMPS1S04'`: ae248e887, b02a93b00 |
| TIMPS1 | TIMPS1S05 | the independent isolation review of the file kind of a source and its uploads, done on Opus at high | `git log --oneline --grep '^TIMPS1S05'`: 77fa5f813, 6d4bc2c31 |
| TIMPS1 | TIMPS1S06d | the independent review of reading a scanned file into staging and showing staging, done on Opus at high | `git log --oneline --grep '^TIMPS1S06d'`: f9a83d1c9, 3268dbc5e |
| TIMPS1 | TIMPS1S07 | the independent permissions review of the targets of a plan and of saving it, done on Opus at high | `git log --oneline --grep '^TIMPS1S07'`: ac11258ba, e6b2a7131 |
| TIMPS1 | TIMPS1S09a | the independent review of the mark: who can write it, what it makes quiet, done on Opus at high | `git log --oneline --grep '^TIMPS1S09a'`: a972a268b, bbedf38c5 |
| TIMPS1 | TIMPS1S09b | the independent review of settling the ledger of a run, done on Opus at high | `git log --oneline --grep '^TIMPS1S09b'`: c85cb389f, 01511729d |
| TIMPS1 | TIMPS1S10b | the independent isolation review of what a restore does with imports, done on Opus at high | `git log --oneline --grep '^TIMPS1S10b'`: 9e7b09ed9, 07dd6a17a |
| TIMPS1 | TIMPS1S11 | the independent review of the whole track (isolation, permissions, the mark) and its repairs, done on Opus at high | `git log --oneline --grep '^TIMPS1S11'`: c238cb8e3 and its review |
| TIMPS1 | all of the above | **Done on Fable on 25 December 2026** by an agent that did not see the work: the whole track at 556afb7fa and the repairs at 27e80fea0, no MUST. It did not read `propose.ts`, the second half of `plan.ts`, nor most isolation cases; those stand on the Opus reviews | `autobuild/archive/TIMPS1/reports/TIMPS1-isolation.review.md` |
- TLFC second repair (part 39): TLFCS23, bounds and grants of migration 3902, clause 1.10 of `docs/contracts/tenancy.md`, the seven questions about the import's bucket key (was fable high, ran on opus high, verdict pass: `autobuild/archive/TLFC/reports/TLFCS23.review.md`) — commits: `TLFCS23: built, not yet reviewed` and `TLFCS23: the independent review and its repairs`


- TADH TADHS03: independent review of the sign-in dialects (state, session, the code's name) (was owed to Fable, ran on opus high) — commits: 9fbb2ea92, 9cd35587f
- TADH TADHS04: independent review of TikTok's token exchange (sign-in, credentials) (was owed to Fable, ran on opus high) — commits: e89d3b571, 8e3d4b389
- TADH TADHS05: independent review of the five connectors, keys and variables (was owed to Fable, ran on opus high) — commits: 04956ec47, a4a832914
- TADH TADHS06: independent review of the pacing and alarm tables and their definer functions (was owed to Fable, ran on opus high) — commits: f394eb283, 4c76ef7e8
- TADH TADHS07: independent review of the manager table and its functions (credentials) (was owed to Fable, ran on opus high) — commits: 34c06bbf2, d958c447f
- TADH TADHS08: independent review of the staff procedures (permissions, credentials) (was owed to Fable, ran on opus high) — commits: 554c34203, d6bb21bed
- TADH TADHS09: independent review of opening, sealing and refreshing manager credentials (was owed to Fable, ran on opus high) — commits: 1bb0e5257, 1653cb948
- TADH TADHS10: independent review of the manager sign-in tool (credentials) (was owed to Fable, ran on opus high) — commits: 0b6710d36, 45b597e16
- TADH TADHS11: independent review of the larger request body in the egress gate (was owed to Fable, ran on opus high) — commits: 9b887f585, 705ca06e1 **Read in part on Fable; left: F read egress/src/request.ts (no fault) outside the owed lines; TADH change not judged by name**
- TADH TADHS12: independent review of the request, account and secret checks (tenant isolation) (was owed to Fable, ran on opus high) — commits: 559ae53a7, 64b526865 **Read in part on Fable; left: D read transport request.ts, accounts.ts; secrets.ts not read**
- TADH TADHS14a: independent review of `sendWire` for connected accounts (isolation, credentials) (was owed to Fable, ran on opus high) — commits: fa2d58c17, f5ad3582d **Read in part on Fable; left: D read transport index.ts; connected.ts not read**
- TADH TADHS14b: independent review of discovery, signed-in accounts and the fake (was owed to Fable, ran on opus high) — commits: 698850498, 903ff0578
- TADH TADHS15: independent review of the managed door, `sendManager` and Page tokens (isolation) (was owed to Fable, ran on opus high) — commits: 576191d80, 783d0a829 **Read in part on Fable; left: D: door index/request/accounts read; managers.ts, managed.ts, page.ts not read**
- TADH TADHS16: independent review of the whole door after the attack step (was owed to Fable, ran on opus high) — commits: 58fba5bf0, e0aa2c335 **Read in part on Fable; left: D judged the door (4 files); managed/connected/managers/pacing/reduces/page/discovery/secrets unread**
- TADH TADHS16b: second look at what the last reviewer changed (was owed to Fable, ran on opus high) — commits: 2c31d414e
- TADH TADHS16c: independent review of the results' pace key, the pause reserve and LinkedIn's `DELETE` (was owed to Fable, ran on opus high) — commits: 25ffe5a91, fc46d3470
- TADH TADHS16d: independent review of what a managed account may ask besides (isolation) (was owed to Fable, ran on opus high) — commits: 05f0172f7, 21376540a **Read in part on Fable; left: D ran staysInAccount/checkAccount attacks; managed.ts not read**
- TADH TADHS16e: independent review of pauses leaving at every billing stage (was owed to Fable, ran on opus high) — commits: 70bcd2be9, c34602a22
- TADH TADH-merge-main: review of the merge of `main`, with the repair of migration 4100's scan (was owed to Fable, ran on opus high) — commits: 2d45ccf3b
- TADH TADH-merge-main-2: independent review of the merge of `main` 21abb65dc, with the repair of the first hop of a sign-in (`routes/oauth-callback.ts`: 503 or 429 while the tenant's database refuses) and the second look at that repair (was owed to Fable, ran on opus high) — commits: f5c4e8d62 and the commit "TADH: review of the second merge of main"
- TADH TADH-merge-main-3: independent review of the second merge of `main` 0f71ee659 (was owed to Fable, ran on opus high) — commits: b57175db7
- **TS6B, stop B, the security review** (run on Opus at high on 25 December 2026, week's Fable usage 86 %): prompt autobuild/steps/TS6B-security-review.prompt.md, read at commit 743aee5a8, report autobuild/reports/TS6B-security-review.md. To be done once on Fable after the last repair step, before the track lands (orders 871, 874, 877: one reading); it covers the repairs TS6BS14 to TS6BS14d and the merges of main too. **CLOSED on 30 December 2026**: done at high effort on head 52f643df09, report autobuild/archive/TS6B/reports/TS6B-security-review.fable.md (six low, five repaired, one filed as TS6B-F22 and F23). What came after that head was read by other reviewers, step by step and merge by merge; the merge of main 833fdb67bb had a reading of the same kind on 31 December (TS6BmergeMain833fd.review.md).
| TUI17 | TUI17S01 | independent review of inbox.conversations.replyOptions and its rights done on Opus at high; Fable second look owed | 5c13fe7ae, a92529d4f, 50d358352. **Read on Fable; left: read on 1 January 2027, not judged; its tests and planted faults** |
- TADW TADWS10b review: independent review of the AI task ads.text, website text and CRM data as untrusted input, no tool that writes (design part 41, 10.1); was fable high, ran on opus high (autobuild/CHAIN_C.md difference 4) — commits: b48bb269e, 6c9f2dca6

## Track TADB: Microsoft wire

Each ran on Opus at high. Open: 0. The four reviews on Fable of 25 December 2026 have 11 low findings in all
and planted 176 faults, of which 166 turned a test red; the findings are repaired
(`autobuild/archive/TADB/reports/TADB-followup.md`). The two other lines are closed by `autobuild/COORDINATION.md`, section 13.


## Track TADG: Google Ads wire

Written with the plan (22 December 2026): builders may not write here. Each review runs on Opus at high by
an agent that did not see the work (`autobuild/CHAIN_C.md` difference 4); a Fable second look is owed.
The reports are `autobuild/archive/TADG/reports/<step>.review.md` after closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TUI04 | TUI04S01d, second and third look | independent review of the rights code the step review changed itself (`upgrade-check.ts`: what computed fields newly show, a role's conditions) (runs on Opus at high, the week stood at 74 %) DONE on Fable 31 December 2026: one gap (a field's default formula), repaired and read again by another Fable reviewer, accepted: autobuild/archive/TUI04/reports/TUI04S01d.fable.review.md, TUI04default.review.md | 3768ca977 |
| TUI04 | TUI04S01f | independent review of the upgrade notice for API keys and outgoing webhooks that act as a role (permissions) (runs on Opus at high, orders 871 and 872) DONE on Fable 25 December 2026, accepted, no fault: autobuild/archive/TUI04/reports/TUI04merge3.review.md | a079b2be9 and `git log --grep '^TUI04S01f'` |
- TADK TADKS13: independent review of the watchdog (money): what can be spent between two looks and until a pause works, at each platform, over midnight and over the end of a month (was fable high, ran on opus high) — commits: c9a576529, and the review commit (git log --grep '^TADKS13')
- TADK TADKS13A: independent review of the totals (money): can any month of any set of zones still end over the total by a change the guard allowed, and can the watchdog miss one; three results at a month end by hand (was fable high, ran on opus high) — commits: 9d207b816, and the review commit (git log --grep '^TADKS13A')
- TADK TADKS13B: independent review that no answer and no test changed (money): own inputs, the code before the step against the code after it (was fable high, ran on opus high) — commits: 74ff0ae72, and the review commit (git log --grep '^TADKS13B')
- TADK TADKS13C: independent review of the three rules (money): is any later month still dearer than what was judged, is a raise refused that a healthy tenant needs, and is there one more place where "not read" counts as "nothing"; the review also made every change raising that costs more in the real next month (was fable high, ran on opus high) — commits: 3e23d2be6, and the review commit (git log --grep '^TADKS13C')
- TADK TADKS14: independent review of the four functions (money), above all the search in `largestBudget` (was fable high, ran on opus high) — commits: 9a02b522f, and the review commit (git log --grep '^TADKS14')
- TADK TADKS15: independent review of the simulated platform against the vendors' pages: does it spend all that each page allows, as early as it allows (Meta's page could not be read) (was fable high, ran on opus high) — commits: 9f6a7b32d, and the review commit (git log --grep '^TADKS15')
- TADK TADKS15B: independent review of the three rules (money): can a platform still spend more than the worst case on the day of any change, is there a change that lowers it wrongly, and does the test see both (was fable high, ran on opus high) — commits: 40b2bfffa, and the review commit (git log --grep '^TADKS15B')
- TADK TADKS15C: independent review of the four rules (money): can a change that arrives at any minute up to 60 after its verdict cost more than was judged, at any week or month end, is anything lower than before, and does the test see both the old `w` and the old look of the guard (was fable high, ran on opus high) — commits: cdf725330, and the review commit (git log --grep '^TADKS15C')
- TADK TADKS16: independent review of the generator and the stand-in: does the stand-in help the guard anywhere (reads the truth, repairs, waits), and which dangerous story can the generator not make (was fable high, ran on opus high) — commits: cc64d1b5c, and the review commit (git log --grep '^TADKS16')
- TADK TADKS16B: independent review of the watchdog's proof (money): can the stories reach the worst moment between two looks at every platform, and does the test see a watchdog that is too slow (was fable high, ran on opus high) — commits: 09468bc20, and the review commit (git log --grep '^TADKS16B')
- TADK TADKS17: independent review of the checks and of every mended function (money): do the checks compare with the truth, and could a violation go unseen (was fable high, ran on opus high) — commits: 69fdb019a, and the review commit (git log --grep '^TADKS17')
- TADK TADKS17B: independent review of the measurement and of every mended function (money): can the command say "0" when something was not run (was fable high, ran on opus high) — commits: b4a38edee, and the review commit (git log --grep '^TADKS17B')
- TADK TADKS18: the independent proof itself (design 10.1) and the review of every function mended in it (money) (was fable high, ran on opus high) — commits: 3473d654d, and the review commit (git log --grep '^TADKS18')
- TADK TADKS18, second review: the money lines the first review changed itself (`item.ts`, `spend.ts`, `guard.ts` of `packages/ads`), read by a reviewer that saw neither the step nor its review (the plan named fable high for the review of TADKS18, ran on opus high) — commits: e46e6c659, 7b676ef01; report: autobuild/archive/TADK/reports/TADKS18-second.review.md

## Track T15K: tax setup

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T15K | T15KS02 | independent review of the three tax tables, the revoked UPDATE and DELETE of `tenant.tax_vat_checks` and the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus at high) | 9fc379815, 8ec364d04 |
| T15K | T15KS03a | independent review of the tax settings and the pack applier `tax` (money; done on Opus at high) | 0a437b8c8, 25191ed38 |
| T15K | T15KS04 | independent review of the tax registrations, done twice (order 231; `autobuild/archive/T15K/reports/T15KS04.second-review.md`; done on Opus at high) | 4aa072144, e416371b2 |
| T15K | T15KS05 | independent review of the VAT checks: evidence, cap, the call outside a transaction, done twice; the second found that a newer `invalid` check was passed over, repaired (`autobuild/archive/T15K/reports/T15KS05.second-review.md`; done on Opus at high) | 5cc2dfd3a, f3273a351, 544462225 |
| T15K | T15KS06 | independent review of the nine `finance.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 3f714a17b, 95cbc4aae |
| T15K | merge 5 | independent review of the merge of main b069e2035 with the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus) | d2001516e, 25e9849a2; `autobuild/archive/T15K/reports/T15Kmerge5.review.md` |
| T15K | merge 6 | independent review of the merge of main 3ba862cac (done on Opus) | 1519ac313; `autobuild/archive/T15K/reports/T15Kmerge6.review.md` |
| T15K | merge 7 | independent review of the merge of main fccd63fb6 (done on Opus) | b4bc49393; `autobuild/archive/T15K/reports/T15Kmerge7.review.md` |
| T15K | merge 8 | independent review of the merge of main f4948a84c (done on Opus) | c9743483d; `autobuild/archive/T15K/reports/T15Kmerge8.review.md` |

## Track TIMPL1

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPL1 | TIMPL1S06 | independent review of tenant isolation and permissions of the shelf of learned profiles: definer functions, publishing, what staff see (done on Opus at high) | `git log --oneline --grep '^TIMPL1S06'` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
- TIMPU1 plan review: completeness and architecture critic of the plan (was fable high, runs on opus high; autobuild/CHAIN_C.md difference 4) — commits: cfdc8ce46; done on Opus, sufficient by the rule of 22 December 2026
- TIMPU1S12 the independent look at `@erp/intake-docs` as the sender of a hostile document, by an agent that did not see the work (was fable high, runs on opus high, build and review; autobuild/SPEC.md of TIMPU1, "Independent review") — commits: cd4e3880a, 4bf6a5830; done on Opus, sufficient by the rule of 22 December 2026
- Keeper repairs 2: independent review of the cuts to K1, K2 and the selftest (tenant isolation, required on Fable; ran on opus high) — commits: b8cdba558, 23b8b06e9, same report **Read in part on Fable; left: the cuts to K2 and the worker rule**

## Track T20C: portal fair use

**Closed on 24 December 2026.** T20CS01, T20CS02 and T20CS03 (the sign-in repair d40810833 included) were read
on Fable at high together with the merge of main dcf8366bc, by an agent that did not see the work: approved
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`). The plan review is closed as done on Opus,
sufficient by the rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13). On 25 December a second agent
on Fable read `limits/quota.ts`, `fair-use.ts`, `procedures/limits.ts`, `tools/kpi/limits-child.ts`, the ceiling's use and
every later commit at 8bcbf0c96: safe to push, no MUST; a third read the merge with main 9d38f8b31 at d08fa217b: safe to push, no MUST
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`).

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TWS18 | merge of main | independent review of the merge of main 25691b4a5 (rights of the `door_*` functions, `withinLimit` in place of `answerWithin`, clause 1.7 of docs/contracts/tenancy.md), done on Opus at high because the account's usage was at 74 to 77 %; the door itself was reviewed on Fable (TWS18S14, S14b) | first parent of 1e87863c1; autobuild/archive/TWS18/reports/TWS18mergeMain.review.md |
- TUI06 last merge: second look at the isolation review of the merged browser memory (main's refusal rule and the running imports; `isOutsideFailure`), done on opus high because the week's usage was over 70 percent (order 886) — `autobuild/archive/TUI06/reports/TUI06MERGE2.review.md`, `packages/runtime/src/data/{cache.ts,errors.ts,RuntimeDataProvider.tsx}`
- Bundle E1 last merge: second look at the review of the merge 6d93e2130 (tenant deletion with main's point of no return, quotas, isolation, permissions), done at high effort by an agent that did not see the work, because the week's usage was over 70 percent (order 886) — verdict and repairs in `autobuild/handoff/BUNDLE_E1/BUNDLE.md` **Read in part on Fable; left: the joined files of the merge 6d93e2130 other than the line of a deletion, open restores, sign-in rows, the quota rule, limits.status, the feature list and the list of fleet rules**
- TUI01 part A, last merges of main (pull requests 244, 246 to 248, 251, 254): the review of permissions and sign-in ran on opus high because the account's Fable usage of the week was over 70 percent (order 886) — `autobuild/archive/TUI01A/reports/TUI01-merge3.review.md`; look at `packages/server/src/procedures/{money,import-schedules,builder,members,me,billing}.ts`, `apps/client/src/{router.tsx,api.ts,own-api.ts,gate.ts,screens}`. **Read in part on Fable; left: the permission half (procedures money, import-schedules, builder, members, me, billing; apps/client/src/router.tsx and screens)**
- TWS9 merge at the head (TWS18's b01011cb8 into 0f94d4f09): the review of the joins ran on Opus on 25 December 2026, still owed on Fable (money, tenant isolation) — commits: 354ec32ef2, 7e160c7bba; reports `autobuild/reports/TWS9head.md`, `autobuild/reports/TWS9head.review.md`
- T12H merge of main 5067f0a71 (3f606898a): the review of tenant isolation and permissions (the reach in purge, migrate, jobs; tenancy.md §1.7, §2.5) ran on opus high because the account's Fable usage could not be read; approved, no finding of medium or more — `autobuild/reports/T12HmergeMain2.md`, `autobuild/reports/T12HmergeMain2.review.md`
- T12H merge of main 13d894911 (b1a85b39d and the commit after it): the review of tenant isolation and permissions (regions with the reach, the questions of a deletion, tenancy.md §1.7, §2.5, §4.1) ran on opus high because the account's Fable usage could not be read; approved, two low findings repaired — `autobuild/reports/T12HmergeMain4.md`, `autobuild/reports/T12HmergeMain4.review.md`
| T15I | T15IS10 | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15I-owed-09-10-12.review.md`): independent review of who may record and void payments, and of the amounts kept | `git log --oneline --grep '^T15IS10'` |
| T15I | T15IS12 | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15I-owed-09-10-12.review.md`): independent review of the isolation and permission cases of invoices (design section 5, reviewer item 6) | `git log --oneline --grep '^T15IS12'` |
| T15I | T15IS16b | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15IS16b.review.md`): independent review of the place of a service: which country gets the tax, on every path of a line | `git log --oneline --grep '^T15IS16b'` |

## Track TIMPVG: Google Sheets and Google Contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVG | TIMPVGS09 (review) | independent review of the hardening of both Google sources, by an agent that saw neither the build nor the step (runs on Opus at high). Read by the chain session on the stronger model with TIMPVGS08a (`git show 80fe906a5:autobuild/handoff/reviews/timpvg-fable-s09.md`); its list is built in TIMPVGS10a and 10b | 39a1f182c, 4f41d90f3 (base b4628d121; from S08a on: bdcaf5422) |
| TIMPVG | TIMPVGS10a, 10c (call.ts) | second reading of the cleaning in `connectors/call.ts` on the stronger model, done by the chain session (`git show d2c0a59bc:autobuild/handoff/reviews/timpvg-fable-s10a.md`); its list is TIMPVGS10c, of which the chain read `cleanOf` and `cleanOutput` itself | 126806750, eef7fe02c; da274de24, a887c02a3 |
| TIMPVG | join 2 (review) | independent review of the joined cleaning of secrets in `connectors/call.ts` and of `sources` of the Google and Microsoft connectors, by an agent that did not see the work (runs on Opus at high): `autobuild/handoff/TIMPVG/JOIN2.review.md` | 9e5bc430b6 |

## Track TIMPVM: Outlook contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVM | TIMPVMS03 (review) | independent review of the connector `microsoft_contacts`: the sign-in to Microsoft (addresses, scopes, refresh and rotation), only GET, only the fixed host, links cut to their token (runs on Opus at high) | 3e3fb9aa2, 9cfa0ae61 |
| TIMPUR | TIMPURS01B (review) | the last part of the required review of a guard of part 44: limits of time and memory, damaged files, deliberate breaks against the tests (the Fable review ended early after the main part; these run on Opus at high). The review of the next step on the same guard, S01C, covers them again | the commit is named when it is in main |
| TIMPUR | TIMPURS01C (review) | the required review of a guard of part 44, the step after S01B (runs on Opus at high: the Fable review of S01B ended early on this kind of work) | the commit is named when it is in main |
- T12H, done on Fable on 31 December 2026: the merges of main 5067f0a71, 13d894911, e7da8fba17, 5656e4d24 and 44b7b2e62 (both T12H lines above included): approved, one SHOULD, repaired in the track — `autobuild/reports/T12HmergesOwed.review.md`
| TIMPS | TIMPSS12a | whole track: isolation, permissions, the import mark (steps S02, S03, S05 to S09b), done on Opus at high; done on Fable at high before the step, repairs reviewed on Opus and read on Fable at high (62c187dab8, d19d0b1263: no MUST). Nothing is owed | a11e721ac8, a9efa5bd89, 6a63960076, 4f82f7b967, 18e45c6cca, 58b5b7bd89, 2a6b04d205, ca425c0ffc, fabf59fff0, 3e01e0f28a; the repairs are the commit `TIMPSS12a: …` |
- TIMPU3 TIMPU3S06: independent review of pictures in the model adapter and the reading (hidden text, bytes in logs, a wrong caller's picture): done on Opus, sufficient by the rule of 22 December 2026 — files: packages/server/src/adapters/model-files.ts, packages/server/src/intake/documents/{extract,join,picture-answer,picture-loop,pictures}.ts, packages/server/test/intake/documents/pictures-attack.test.ts
| T15I | T15IS17 | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15IS17.review.md`): independent review of the hardening: rights, system writes and money under attack | `git log --oneline --grep '^T15IS17'` |
| T15I | T15IS17a | done 30 December 2026 (on Fable, `autobuild/archive/T15I/reports/T15IS17a.review.md`): independent review of the order of refusals in the record store and of invoicing.*: whether any refusal tells a draft from a posted document; and of "T15I repairs 2" (5297a6dd2a, money) | `git log --oneline --grep '^T15IS17a'` |
| TUI09 | TUI09S06a (review) | review of what the assistant may write into block settings (`tools/ai/block-catalogue.ts` and its table), done on Opus at high | `f9a35d8009`, `878c80dbe8`; `autobuild/archive/TUI09/reports/TUI09S06a.review.md` |

## Track TAB3: applying, watching and returning

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TAB3 | TAB3S14a (review) | independent review of applying, watching and returning (guards of part 43, first part of two; done on Opus at high) | git log --oneline --grep '^TAB3S' |

## Track TUP1: order and hiding

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TUP1 | TUP1S11 (review) | a second look at one change made after the track's required review (TUP1S09, done as asked on 31 December 2026, `autobuild/archive/TUP1/reports/TUP1S09.md`): becoming a member and a restore take the note `gone_since` off (`countLeavingAnew`); reviewed by another agent at high effort, `autobuild/archive/TUP1/reports/TUP1S11.review.md` | git log --oneline --grep '^TUP1S11' |
| TOF2 | TOF2S10 (review) | the one review of the whole diff of S02 to S10 (money: no amount charged but the one shown, nobody moved off the price they hold); reviewed on the second strongest tier at high effort, `autobuild/archive/TOF2/reports/TOF2S10.review.md` (order 1420) | git log --oneline --grep '^TOF2S10' |
| TWS3 | TWS3S17 (review) | the required review of tenant isolation: can a cookie, token, ticket, page view, version or id of one company, site or person count for another; the one write without an audit row (`insertBeacon`, clause 5.1 of docs/contracts/tenancy.md); `siteVisitors.*`; `recordSiteStep` (questions A1 to A4 of autobuild/steps/TWS3S17.md; runs on Opus at high, order 1420) | the commits are named when S17 is closed |

## Track TWS12 (the staff side of websites), 1 January 2027

The account's Fable usage stood at 68 percent when the review was due; the chain session had it done on Opus, high, by an agent that did not see the work (order 1420).

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TWS12 | TWS12S14 (review) | the required independent review of the track: what staff see of companies, who may stop a website and use the switch for all, a stopped website coming back, the main domain given to another company or name, a report as a way in, the look and its limit; every definer function of the migrations 4565 to 4568 (runs on Opus at high) | everything of the track since 213ab6694f; the commit is named when it is in main |
| TWS12 | TWS12S14b (review) | the second look at guard code that changed after the review of S14: `packages/server/src/domain-release.ts` (the main domain stays at the hosting when its company is deleted) and the files of this track's list that the merges of `main` changed or joined, each named in `autobuild/reports/TWS12S14b.fable.review.md` (runs on Opus at high) | the merges 549007c45a and 406d36dd79 and the step TWS12S14b; the commit is named when it is in main |

## Track TOF1: offers, second half

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TOF1 | TOF1S08a (review) | independent review of the staff page for offers (three looks, done on Opus; `autobuild/archive/TOF1/reports/TOF1S08a.review.md`) | git log --oneline --grep '^TOF1S08a' |
| TOF1 | TOF1S08b (review) | independent review of the start values, the check on offer names and the browser test of two offers (done on Opus; `autobuild/archive/TOF1/reports/TOF1S08b.review.md`) | git log --oneline --grep '^TOF1S08b' |

## Track TOF1, second half: an offer without an end

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TOF1 | TOF1S09a (review) | independent review of money: migration 5998 (`billing_state`, `meter_note`), who applies an offer, the signup on an offer without an end, the seats of an offer with a card; done on Opus at high (Fable at its weekly limit, board order 1420); part of S10's one Fable review of this half | git log --oneline --grep '^TOF1S09a'; `autobuild/archive/TOF1/reports/TOF1S09a.review.md` |
| TOF1 | TOF1S09b (review) | independent review of permissions and money: `billing.takeOffer` and its order of locks, the number of users read under the lock, `members.remove` and `members.revokeInvitation` in a locked workspace, migration 4203; on Opus at high (board order 1420); part of S10's one Fable review of this half | git log --oneline --grep '^TOF1S09b'; `autobuild/archive/TOF1/reports/TOF1S09b.review.md` |
| TOF1 | TOF1S09ab (review) | independent review of permissions and money: `kindsKey` of `me.get`, offers without an end and with kinds can be saved, the seats of an offer with a card at save, publish and offering again; done on Opus at high (board order 1438); part of S10's one Fable review of this half | git log --oneline --grep '^TOF1S09ab'; `autobuild/archive/TOF1/reports/TOF1S09ab.review.md` |
| TOF1 | TOF1S09c (review) | independent review of the page that goes on with the next offer: what it says of costs and losses, making room, one call per press, an answer after another person signed in; on Opus at high (board order 1420); part of S10's one Fable review of this half | git log --oneline --grep '^TOF1S09c'; `autobuild/archive/TOF1/reports/TOF1S09c.review.md` |
| TOF1 | TOF1S09c, after it (`noPrice`) | independent review of one additive value of `billing.status` and of what `/billing` offers on a plan without a price; on Opus at high (board order 1420); part of S10's one Fable review of this half | git log --oneline --grep '^TOF1S09c, after it'; `autobuild/archive/TOF1/reports/TOF1S09c.review.md` |
| TOF1 | TOF1S10 (review) | the required independent review of the whole second half, up to the join with main 468f041ce8 (permissions and money: offers, limits, imports, the next offer, the free version, how it meets TOF2's prices); three looks, on Opus at high (board order 1438) | `autobuild/archive/TOF1/reports/TOF1S10.review.md`; git log --oneline --grep '^TOF1S' |

## Track T12I: audit chain, erasing and exporting one person, 2 January 2027

One review of the whole track, before the part that puts it to use lands. The first part (T12IS01 to T12IS03j) lands before it: nothing in the product calls it, and the check `erase-importers` keeps it so. Each step was reviewed by a fresh reader that did not see the work.

| Track | Step | Review | Commits |
| --- | --- | --- | --- |
| T12I | whole track | isolation, permissions and personal data: the chain of the audit log, the list of places where a person is, emptying a record in the record store (hidden fields, other tenants' ids, copies, the search index), what the history and the audit view answer afterwards, and the steps T12IS04 to T12IS14 when they are built | `git log --oneline --grep '^T12IS'` |

## Track TOF3: offers with places and prices

Fable stood above 70 % of the account's week (board orders 1420 and 1455), so these reviews were done by another agent at high effort that did not see the work.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TOF3 | TOF3S04b (review) | money and sign-up: an offer is shown, stored and paid at its own price, and never without the offer; `withoutOffer`; no payment page after a refused trial of such an offer. `autobuild/archive/TOF3/reports/TOF3S04b.review.md` | git log --oneline --grep '^TOF3S04b' |
| TOF3 | TOF3S04c (review) | money, a write by staff: which price an offer may name, the question to the payment service before the transaction, opening an offer again. `autobuild/archive/TOF3/reports/TOF3S04c.review.md` | git log --oneline --grep '^TOF3S04c' |
| TOF3 | TOF3S03b (review) | money and sign-up: the last place of an offer, taking over one's own place, the page that is ended, how many places may be held unpaid. `autobuild/archive/TOF3/reports/TOF3S03b.review.md` | git log --oneline --grep '^TOF3S03b' |
| TOF3 | TOF3S05 (review) | money and sign-up: the price of an offer as staff choose and save it, `unsold` of `signup.terms`, the way on without the offer after a refused trial. `autobuild/archive/TOF3/reports/TOF3S05.review.md` | git log --oneline --grep '^TOF3S05' |
| TOF3 | TOF3S09 (review) | money and who may use a workspace: an offer after a plan that has ended; `billing_state`, `workspace_end`, `tenant_take_offer`, `tenant_next_offer`, the token meter and the price held (`4247`, `6190`); done on Opus at high (board order 1420). `autobuild/archive/TOF3/reports/TOF3S09.review.md` | git log --oneline --grep '^TOF3S09' |
| TOF3 | TOF3S10 (review) | money and who may use a workspace: who takes an offer after a plan that has ended, from a shut workspace and beside a purchase; `billing.takeOffer`, `billing.status`, `plans.save`, the mails about the end; done on Opus at high (board order 1420). `autobuild/archive/TOF3/reports/TOF3S10.review.md` | git log --oneline --grep '^TOF3S10' |
| TOF3 | TOF3S11 (review) | money and who may use a workspace: what a company is told of an offer before it cancels, until the last day and after it (`6191`, `billing.status`, `/billing`, the form of a plan); done on Opus at high (board order 1420). `autobuild/archive/TOF3/reports/TOF3S11.review.md` | git log --oneline --grep '^TOF3S11' |
| TOF3 | TOF3S06 (review) | money, a write by staff: another price for one company, when it may count, what ends it, the two rights it needs, the note of a purchase. `autobuild/archive/TOF3/reports/TOF3S06.review.md` | git log --oneline --grep '^TOF3S06' |
| TOF3 | TOF3S07 (review) | money moved by a job: who is told of another price and when, the change at the payment service for the next period, a run that is stopped or doubled, the two alerts. `autobuild/archive/TOF3/reports/TOF3S07.review.md` | git log --oneline --grep '^TOF3S07' |
| TOF3 | TOF3S12 (review) | the one required review of the whole diff of S01 to S12 (money and who may use a workspace), with the alert `billed_before` after a price was ended. `autobuild/archive/TOF3/reports/TOF3S12.review.md` | git log --oneline --grep '^TOF3S12' |
| TOF3 | TOF3JIT (review) | a setting of every database (`6192`, `jit` off): touches every statement of every server; done on Opus at high (board order 1420). `autobuild/archive/TOF3/reports/TOF3JIT.review.md` | git log --oneline --grep '^TOF3JIT' |
| F (keeper) | keeper 80 (review) | isolation, the answer for a company that does not exist: platform migration `6012`, `tenant_present_offer`, and the look through the other definer functions in `language sql` (docs/DECISIONS.md, "Keeper 80"); done on Opus by an agent that did not see the work | git log --oneline --grep '^keeper-80' |
| TWS1 | TWS1S12 | independent review of the website server, required before the merge: tenant isolation (host to tenant, a name on one surface, the triggers behind the yes, kept answers, the role check of health.ts) and permissions (who may say yes, the preview token, `lockExempt`, the staff's setting); done on Opus at high; Fable owed by COORDINATION section 13 point 1; files: `autobuild/archive/TWS1/steps/TWS1S12.md` | `git log --oneline --grep '^TWS1S'`, `autobuild/archive/TWS1/` |
- T12HS08c (ce87d1d2a0 and the review's 6f8172854a; advertising money of one tenant as staff tasks: money and staff rights): reviewed on opus high, because the account's Fable usage stood at 68 percent (board order 1420); two findings, both repaired — `autobuild/reports/T12HS08c.review.md`
- T12H merge of main 5a021f0f7d (8372ec6540, repairs a2930e671e: role rights on the websites' guards, the offers and the assistant's tables; the reach in deletions and restores): reviewed on opus high, because the account's Fable usage is at its limit (board order 1420) — `autobuild/reports/T12HmergeMain10.md`, `autobuild/reports/T12HmergeMain10.review.md`
- T12HS10 (e918aede2d and the review's closing commit after it; one-off upgrades through the rollout tick, plan and rollbacks as staff tasks: tenant isolation, staff rights, a frozen clause): read before its gate and reviewed on opus high (board order 1420); four medium findings repaired — `autobuild/reports/T12HS10.review.md`
- T12HS08d (f66b448b53 and the review's 25b2b2a371; the comparison with platform invoices as one staff task for each tenant: money and staff rights): reviewed on opus high (board order 1420); one medium finding repaired, one test added, two limits written down — `autobuild/reports/T12HS08d.review.md`
- T12HS15c (1757c3f619, built beside the run; which role reaches a standby, the addresses of `erp_ops` in a switch): reviewed on opus high (board order 1420); three repairs by the reviewer — `autobuild/reports/T12HS15c.review.md`
- T12HS09a (89a69c3d16 and the review's 969bb84de6; making a tenant, the count before a deletion, the isolation run and the events of a reopened workspace as staff tasks): reviewed on opus high (board order 1420); three findings repaired — `autobuild/reports/T12HS09a.review.md`
- T12HS16a (5542712fcc, built beside the run; the operator's command that takes `erp_admin` its rights and gives them back): reviewed on opus high (board order 1420); eight repairs by the reviewer — `autobuild/reports/T12HS16a.review.md`
- T12HS09b (a256c4d74c and the review's closing commit after it; exports, deletions and restores leave the request through their queues: tenant isolation, staff rights, money of a deletion): read before its gate and reviewed on opus high (board order 1420); one medium and eleven low findings, all repaired or written down — `autobuild/reports/T12HS09b.review.md`
- T12HS15b (`git log --oneline --grep '^T12HS15b'`; the start check of the staff API: `erp_admin` with a right in a database in state B, replica mode for everybody, rights of `erp_ops` past row security; tenant isolation and permissions): reviewed on opus high, because the account's Fable usage is at its limit (board order 1420) — `autobuild/reports/T12HS15b.md`, `autobuild/reports/T12HS15b.review.md`
- T12HS13 (`git log --oneline --grep '^T12HS13'`; companies are told of a staff export: a row and an event in the tenant's own database, an email to its admins; tenant isolation): built on the second machine and reviewed on opus high (board order 1420) — `autobuild/reports/T12HS13.md`, `autobuild/reports/T12HS13.review.md`
- T12H merge of main 9751f78ce8 (e3a96c6884 and the repairs to e7b56290bb: the websites' guard and the restore rule for either staff role, the role check of a dedicated database, main's prices, offers, visitors): reviewed on opus high (board order 1420) — `autobuild/reports/T12HmergeMain11.md`, `autobuild/reports/T12HmergeMain11.review.md`
