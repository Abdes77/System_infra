# Plan review of track T20B (portal roles and data)

## Round 1, 23 December 2026

Three read-only critics (`opus` at `high`): completeness and architecture; step design; model, effort and cost. The track session
decided D1 to D6; the planning agent checked each claim against the code before applying it. All claims held; where the code asked for
more than the finding said, the last column says so. The plan went from 11 to 15 steps.

### Decisions of the track session

| Id | Decision | What was done |
| --- | --- | --- |
| D1 | Nothing in the engine runs on Fable; one Fable review of the whole track by hand | `models` is haiku, sonnet, opus; every review opus at high. `steps/T20B-fable.md` is the prompt (scope, design 5.4, attack questions, report form, repairs check). New step T20BS09b fails while `reports/T20B-fable.md` is missing, is of other code, or has a finding without an answer; a MUST cannot be left. T20BS10 fails while the same reviewer has not written `REPAIRS: approved`. T20BS02 is on opus: with D2 it is no longer one list entry |
| D2 | A rule naming `user.portalRecord` is held only by an unconditional rule | T20BS02 with permissions.md §2.14; the attack in T20BS06. Two additions: `covers` has no schema, so it cannot tell which link leads to the rule with the variable: once a target names it, every `via` rule of the target is judged so; and an option `linked`, which T20BS03 passes for every portal role, because the link rule and the rule on the linked type can sit in two portal roles given one after the other |
| D3 | A portal role needs no `access.rules` | T20BS03 item 4, both ways. Addition: an operation that turns a draft's portal role into a member role is compared with nothing; compared with its own earlier body, two operations would be a way around the key |
| D4 | `portal.records.computed` | T20BS05b; `formulas.plans` is a decision line and a deferred row (T20BS11, checked) |
| D5 | A time-out of K1 or K2 is red | The branch is gone from the script, the briefs and the gate file. T20BS03a makes K1 cheaper first. K2 measured here: 56 and 62 s idle against its 100 s |
| D6 | The variable may stand in an `in` list | SPEC Q20.22; also Q20.19 to Q20.26, the KPIs, the frozen clauses, a new section "Departures from the design" and the step outline |

### Completeness and architecture

| Id | Finding | Applied |
| --- | --- | --- |
| C2 | `copyRolePlan` loses `audience` | T20BS03 item 7, test in `copy.test.ts`; true: the `add` body lists its members by name |
| C3 | `workflows.start` compares raw role ids | T20BS03 item 5 with the attack case, and a report line per other `getUserRoleIds(`; every review searches for it (gate file, Fable prompt) |
| C4 | Dead ids in `role_ids`; `record: null` | T20BS06: a changed address or record drops them and judges the roles kept, `null` included |
| C5 | The portal's quota refusal | T20BS05c item 3: `store.allows` first, then the quota, then the create. The contract's data schema of `QUOTA_EXCEEDED` requires numbers, so the error goes out without data; the planned `meta.quota` was dropped, the check sits in the handler |
| C6 | configuration.md §5.1 | T20BS01's clauses |
| C7 | Golden file from the unchanged `resolve.ts` | T20BS01, first action. The gate runs file and test against a checkout of the start, so one written later fails (`t20b-checks.mjs golden`) |
| C8 | One feature set per judgement | T20BS04: `portalFeaturesOf` and `portalConfigFeatures` in `packages/config/src/portal.ts`, the same set in the cache key, with tests |
| C10 | Two effects of dropping role-less views | §5.12 and the resolve test (T20BS01), HOWTO and a deferred row (T20BS11) |
| C12 | A portal role as `runAs` | T20BS03 item 6 with the existing code `missing_ref`, the answer for a role that does not exist; in `check` also for the other role places. Staff publishes are not judged, as today: such a run ends `role_gone` |

### Step design

| Id | Finding | Applied |
| --- | --- | --- |
| S1 | `foreseen` deadlocks | Removed whole. The gate writes `docs/acceptance/k3-vs-base.json`; T20BS11 quotes both medians and the check compares them. Worse than the start stays red, a miss the start does not share too |
| S3 | A cheaper `createWorld` | T20BS03a, before T20BS03. `crmPin()` runs inside each `buildTenant` and is shared too. `portal-data.test.ts` never calls `createWorld`; T20BS05b's ids go into the document of `provisionDoc` and the existing insert |
| S4 | Wall time against the suite's own limit | `within kpi:k1`, `within kpi:k2` |
| S5 | Split of T20BS05 | T20BS05a (move; sonnet), T20BS05b (reads), T20BS05c (writes, files, export) |
| S6 | Schema files | Allowed in T20BS05b and T20BS05c: `src/schemas/**`, `src/contract/{records,files}.ts` |
| S7 | Isolation cases that break on writes | Both places named (about lines 296 and 832) with the one adaptation allowed |
| S8 | The verify record | Committed entries stand unchanged and in order; a green entry needs its kept log and vitest report with their hashes; the hash takes every file but `docs/` and `autobuild/`; T20BS10's gate always runs |
| S9 | `alone` | Built: one repeat per hash, and only when every failed file is a test file the track did not change and passes alone |
| S10 | Attack titles from a JSON report | `attacks`; it runs the file, so the test lists beside it leave that file out |
| S11 | Seeding K3 | `k3seed` (seed, migrate, online), its own check in T20BS08 and T20BS10 |
| S13 | Three documents that count five variables | Named in T20BS11 and checked |
| S14 | Loader work out of T20BS01 | In T20BS04, with §8.3 and its own record line |

### Cost

| Finding | Applied |
| --- | --- |
| `suites.json` in T20BS09 | Yes, with the check `suites`: only `portal:matrix` new, no limit up, two named ones down, each at least 1.5 times a time measured in the check |
| Likely failures first in T20BS10 | Order: small checks, K1, K2, full verify, browser, short suites, K7, K5, K6, K3 |
| K1 out of the gates of T20BS03 and T20BS06 | Yes; it stays in T20BS03a, T20BS05c, T20BS09, T20BS10, and in T20BS09b when code changed |
| KP7 tool in T20BS08, measured once | Yes |
| Accessibility from the browser run | Yes: Playwright 1.65.2 adds the reporter named in `PW_TEST_REPORTER` to the configured one; tried with `--list` on `e2e/a11y`: 29 cases in 9 files, the floor of the suite. No result of `e2e/a11y` in the report is red |
| Full verify after a review | The gate makes it (`verified`), with one repeat by the rule of S9; its own red runs go to FINDINGS through the check `docs` |
| Shorter reading | T20BS09 greps named lines; T20BS11 names the SPEC sections |

### Warnings of `ab.mjs validate`

- The last step is not kind `accept`: deliberate, as in T20A, T20E and T20C; the documents quote the readings of the acceptance gate.
- M1 and M2 have no `integrate` step: T20BS09, the Fable review and T20BS09b read the whole diff.
- 23 December 2026, chain session: K1 is over its 240 s on main itself (297 s here) and is the keeper's to repair. `within kpi:k1` therefore repeats a passing run that was too long once on a compacted database and records both readings as missed; a leak, a failed case and every K2 time-out stay red. This replaces decision D5 for K1 only.

## Changes of the plan during the build

The engine parks an edit of this file made together with a replan, so these notes were written at closing.

- T20BS04 became T20BS04a: the brief had frozen `tenant-busy.test.ts`, whose exact count of tenant transactions rises from 1 to 2 because the step requires a second read. The assertion stays exact.
- T20BS06 gained item 6 (finding of the T20BS02 review): for a portal role, `covers` treats every rule with a variable as strict. It became T20BS06a because the item was not taken out of the step's `protect` list and the matrix's own model of permissions.md §2.14 was named nowhere. No check was loosened.
- The merge of main b97228fce was made between the build and the review of T20BS07 (chain session, 23 December).
- T20BS09 became T20BS09a: after that merge the acceptance had no room in the two suites the brief named. It was corrected once more, because `kpi:k1:selftest` takes 909 s here and not the 54 s of its old record; the room comes from `findings:schema` (60 to 30 s, under a second measured) and the S098 print suite (60 to 45 s). The caps stay.
- T20BS09b had to repair T20B-F4 and T20B-F5 in any case: a known leak between customers is not left as a residual risk.
- T20BS10 became T20BS10a: K3, K5 and K6 are compared with the merged main and not with the start before the merge (shell: main 321.25 kB, track 321.33 kB). Corrected once: the K3 comparison takes 21 rounds, not 3, whose spread was over 25 %; the 5 % limit stays.
- `pnpm kpi:k1 --gate` failed once in the review gate of T20BS05c (23 December, before the merge) and passed right after. Its output was not kept; four more runs of the suite passed. The cause is unknown. Since then the check keeps the whole output of a failed run.
