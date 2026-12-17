# Plan review of track TINT

The plan (`autobuild/plan.json`, `autobuild/steps/TINTS*.md`) was written by the planning agent
(opus, high) on 17 December 2026 and reviewed in two rounds by three read-only critics:
completeness and architecture, step design, and model, effort and cost. All three ran on Opus at
high: the completeness critic would have run on Fable, which waits for the owner
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner"), so a Fable second look of the plan
review is owed (one line for `autobuild/FABLE_OWED.md` at closing: `| TINT | plan review |
completeness and architecture critic of the plan (run on Opus) | autobuild/archive/TINT/PLAN_REVIEW.md |`).

Every MUST was applied. Every SHOULD was applied; none was rejected. Where a finding offered a
choice, the choice taken is named. `node autobuild/ab.mjs validate`: 0 errors, 0 warnings.

Decisions taken at planning, before review (from the owner's rules of 15–17 December 2026):
records are read as the rule's role (`principalOf`) instead of a new `systemPolicy()` store, so no
frozen contract changes; the call source is widened by migration 3752 because TINB2 has not
merged; no new UI and no browser test; no agent on Fable.

## Round 1 (9 MUST, 24 SHOULD)

| Id | Kind | Finding | Outcome |
| --- | --- | --- | --- |
| M1 | MUST | Drop `fable` from `plan.models`, so escalations never land on Fable | applied |
| M2 | MUST | The whole-track independent review step had no review of its own repairs | applied: TINTS13 reviewed on opus high, scope its repair commits only; in TINTS14's loop |
| M3 | MUST | `readForRule` used a filtered `list`, which the large-list guard can refuse | applied: `store.get` on the role store, then `evaluate` in memory; a `setGuardLimits` test |
| M4 | MUST | Rows could stay `pending` for ever (no sweeper, run limit, 24 h from a null time, retry only of `failed`) | applied: `integrations.sweep` schedule, 24 h from `created_at`, `internal` on the last attempt, blocked rows wait for the blocker and end `blocked`, KINT1 cases |
| M5 | MUST | Vendor ids could be reused across a changed connection or object | applied, option "refuse the change": `rules.update` cannot change connection, object or type; a known id answered 404 falls back to search and create |
| M6 | MUST | `commitChange` refuses a change without an event | applied: every commit names an event (ids only), `integrations.plan.done` always |
| M7 | MUST | The save check must use both halves (`coverIssues` and publish-check's `conditionIssues`) | applied in TINTS10, attack 8 covers both |
| M8 | MUST | A condition checker of our own duplicated existing code and checked names only | applied: dropped from TINTS03; TINTS10 uses `evaluate` (its `checkExpr`) over `visibleSchema` |
| M9 | MUST | `@erp/money` is not a dependency of the server | applied: `currencyDigits` of `@erp/records/formula`, `fromMinor` of `@erp/formula/eval` |
| S1 | SHOULD | Mapping on sonnet high with an opus high review | applied |
| S2 | SHOULD | Hardening without its own review; TINTS13 spot-checks every attack | applied |
| S3 | SHOULD | Acceptance on sonnet high, no review, `verify` out of the suite list | applied |
| S4 | SHOULD | Acceptance may add missing FABLE_OWED rows, accepts `state.json` review states, reports BLOCKED for protected causes; every reviewer always writes its report | applied |
| S5 | SHOULD | Delivery review independent with a FABLE_OWED row | applied (TINTS09) |
| S6 | SHOULD | Decide compound pushes once (`AdapterObject.parent`, `splitPrefixed`) | applied in TINTS02/03, used in TINTS06/07 |
| S7 | SHOULD | Protect the core and earlier vendor files in the later vendor steps | applied |
| S8 | SHOULD | The `no-crm-code` exception as its own step with an independent review | applied: TINTS04 |
| S9 | SHOULD | Bound the small KINT1 run; quote `pnpm verify` wall time | applied |
| S10 | SHOULD | Real `rules.test` through a journal row and `deliverOnce`; reuse `takeTestSlot`; dry answer without the caller's hidden fields | applied (TINTS11) |
| S11 | SHOULD | Chain-session note for TINB2's 3612; a db test of all four call sources | applied (TINTS01, TINTS15) |
| S12 | SHOULD | KI1/KI2 already taken in `kpi.json`: rename | applied: KINT1, KINT2 |
| S13 | SHOULD | e2e check against the merge base | applied: `origin/main...HEAD` |
| S14 | SHOULD | DECISIONS lines for every dropped port; check per step | applied (per-step count loop in TINTS15) |
| S15 | SHOULD | Refuse a role that reads nothing; document `role_gone` | applied |
| S16 | SHOULD | Move the normalizers out of the inbox; export `payloadOf` instead of copying | applied (`address-keys.ts`, TINTS02; TINTS08) |
| S17 | SHOULD | Vendor feature off: refuse on save, skip in planning | applied, attack 11 |
| S18 | SHOULD | Split the procedures step | applied: TINTS10 (rules, save check), TINTS11 (test, events) |
| S19 | SHOULD | Count distinct attack numbers; per-vendor case counts; source-case mapping in the vendor steps | applied |
| S20 | SHOULD | Fake vendors filter `TestServer.requests`; adapters reached through `adapters/index.ts` | applied |
| S21 | SHOULD | HOWTO section written once; documents step edits only inside it | applied |
| S22 | SHOULD | Bring `autobuild/SPEC.md` in line with the plan | applied |
| S23 | SHOULD | TINTS01 owns the Drizzle source check | applied |
| S24 | SHOULD | Decide metering of pushes | applied: reuse the workflow call quota (`workflows.callsPerMonth`), `limit_calls`, attack 12 |

## Round 2, the last (3 MUST, 5 SHOULD)

| Id | Kind | Finding | Outcome |
| --- | --- | --- | --- |
| M1 | MUST | `deliverOnce` could not record call source `test` | applied: the source follows the row's event; a KINT1 case; TINTS11 just calls `deliverOnce` |
| M2 | MUST | Quota counted at claim, before the skip checks | applied: its own commit (`integrations.event.metered`) right before the push; every attempt that calls out counts, a skipped one nothing; KINT1 case and attack 12 |
| M3 | MUST | A row always cut off stayed pending; "4 calls × 4 s" wrong | applied: claim ends rows older than 24 h `expired`; `AdapterObject.maxCalls` and `maxCalls × timeout ≤ 15 s` set and tested in TINTS05–07 |
| S4 | SHOULD | Evaluate conditions over the role's visible type | applied (TINTS08) |
| S5 | SHOULD | Anchor the attack-count check on test titles | applied (also counts distinct numbers across quote styles) |
| S6 | SHOULD | `payloadHash` duplicates `definitionHash` | applied: reuse `definitionHash`; the DECISIONS line changed, the count stays 4 |
| S7 | SHOULD | Recovery search could adopt another record's object on a first push | applied: `push(..., { recovering })`, adoption only when recovering, a case per vendor |
| S8 | SHOULD | The deliver handler must not `ctx.commit` before `again` | applied: stated in TINTS09, a KINT1 case through `runJobsUntilIdle` |
