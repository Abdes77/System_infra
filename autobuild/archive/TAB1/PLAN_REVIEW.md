# Plan review of track TAB1, round 1 (23 December 2026)

Three critics read the first plan: architecture (A, 14 findings), step design (S, 15), model, cost and time (C, 13). Each finding was checked against the code. The plan now has 16 steps instead of 14.

## Architecture

| # | Finding | Result |
| --- | --- | --- |
| A1 MUST | `resend-index` never ends for a tenant with more than 500 rows | Applied (S08): all pages inside one run, at most 8 seconds, never `again`; test with 1,100 rows. The queue data holds no cursor, as the finding says |
| A2 MUST | A tenant that lost the feature keeps old units and stale index rows | Applied (S08): daily pass `upkeep` over tenants without the feature. `wouldRun` in packages/jobs/src/schedules.ts confirms the gap |
| A3 MUST | The guarantee of `experiment_index_put` was stated too strongly | Applied (S04, S11 attack 1): the real guarantee is written down; mismatched pairs are refused; closing and staff read the tenant's own test. **Not applied:** a limit on a `rev` jump. It is an invented rule, and a row that is far behind would then never be repaired |
| A4 MUST | Races in `experiment_unit_note` lose the stored row | Applied (S04): read again after the lock, insert `on conflict do nothing`, mark the visitor only after the insert; every pair of calls is a test |
| A5 MUST | `noteTenantUnits` does not say what is stored | Applied (S07, S10): `{ added, stored }`; the harness acknowledges `stored` |
| A6 MUST | Closing can starve the last tenants | Applied (S08): the position stays in the cursor through `updateCursor`; test over two ticks |
| A7 SHOULD | Closing misses index rows that are behind | Applied (S08): every row that is not `ended`, drafts too, and a resend at the end of every closing |
| A8 SHOULD | `before` without `userId` draws anew unnoticed | Applied (S04 `USER_REQUIRED`, S07 `TypeError`) |
| A9 SHOULD | A start without the `rev` is accepted | Applied (S05, S06): refused in both homes, whoever starts |
| A10 SHOULD | Nothing proves that the switch switches | Applied (S09) |
| A11 SHOULD | `experiments.list` without `scope` is undefined | Applied (S09): it means `platform`; two row shapes |
| A12 SHOULD | S03 contradicts itself on deleting events | Applied (S03, S02): the expected result per role |
| A13 SHOULD | A tenant's unit may be an e-mail address | Applied (S07): one `checkUnit` for both homes |
| A14 SHOULD | How the measurement passes the gates | Applied (S10, S12): `NODE_ENV=test` and `useStandInKinds()` |

## Step design

| # | Finding | Result |
| --- | --- | --- |
| S1 MUST | The gate of S13 fails on time | Applied: `skip_verify`, the three phases and `verified TAB1S13` |
| S2 MUST | An honest miss cannot pass | Applied (S12, S13): the command `reading` asks for a complete, fresh record equal to the report. The commands still run with `--gate`, as the spec writes them, and their exit codes stand in the report |
| S3 MUST | The verify check passes by typing one line | Applied: `verified <step>` in every step with that line |
| S4 MUST | All of `packages/db` protected in S05 to S08 | Applied: only the applied migrations and the contract tests; corrections are migrations 4304 to 4309, and the gates run the table and function tests again |
| S5 MUST | Repairs of the last review are not fully tested | Applied (S11): a full verify `TAB1S11.review` when the review changed code, checked by the gate |
| S6 SHOULD | Nobody checks the harness of S12 | Applied: opus high review, and `reading` checks sizes, calls and statement counts |
| S7 SHOULD | The time budget of S10 contradicts itself | Applied in another way: kills in 300 of 1,000 histories, four at a time, and KTB 1 and KTB 2 stay out of the acceptance list |
| S8 SHOULD | Drop the edit of the frozen test | **Not applied.** The finding is right that the test does not need it, but spec and design section 9 ask for it (decision of the track session). S11 checks that the review names the file, while it can still be repaired |
| S9 SHOULD | How S06 reaches inside `commitChange` | Applied (S06): `vi.mock('@erp/db')`, after computed-kpi.test.ts |
| S10 SHOULD | Tests that notice a forgotten list are not in the gates | Applied (S03: tables and client-role; S09: staff-catalog) |
| S11 SHOULD | S08 and S09 are several steps | Applied: S08b (import check, sonnet medium), S09a (`noteStaffRead`, opus high) |
| S12 SHOULD | The gate of S11 does not prove the ten attacks | Applied: `attacks 1 10` over both files, and `review-f` |
| S13 SHOULD | Wrong dependency of S11 | Applied: S11 on S09; S12 on S10 and S11 |
| S14 SHOULD | The split check loads every verify | Applied: full size in `split.slow.test.ts`, run by the gate of S01. "Under 20 s in node" was not taken over: 40 million hashes take longer (5 million took 5.7 s here) |
| S15 SHOULD | A database check that passes when PostgreSQL is down; two verifies at once | Applied: both |

## Model, cost and time

| # | Finding | Result |
| --- | --- | --- |
| C1 MUST | The gate of S13 cannot pass | Applied, see S1; "up to 30 minutes" in TAB1-common.md |
| C2 MUST | The retry ladder reaches Fable | Applied: `plan.models` has no `fable`; it is switched on for the review of S11 alone and off again; a sonnet step that failed once goes to opus. The steps are in plan.json, `notes.models`. **Not applied:** `max_attempts: 2`. Without Fable in the list it is not needed, and opus steps keep their four attempts |
| C3 MUST | The time budget of S10 | See S7: no acceptance entry, so no 280 s limit; the harness has its own deadline of 1,000 s |
| C4 MUST | The named candidates do not free enough room | Falls away with the entry; `kpi:k1:selftest` and `kpi:rollout` are used for C10; `S097:kpi:k1` and `S099:kpi:k1` are left alone |
| C5 MUST | Isolation code of S07 is outside Review F | Applied: tenant-units.ts and open.ts |
| C6 MUST | S12 has no review | Applied, see S6 |
| C7 SHOULD | A missed target blocks the track | Applied, see S2 |
| C8 SHOULD | S13 measures KTB 3 and KTB 4 again for nothing | Applied: only when code changed since S12 |
| C9 SHOULD | S08 and S09 are too big | Applied, see S11 of the step design |
| C10 SHOULD | `check:selftest` and `kpi:k1` are at their limits | Applied (S10): measured again and given 1.5 times their time inside the caps |
| C11 SHOULD | A gate timeout leaves the database behind | Applied: deadlines inside the harness (1,000 s, 1,500 s, 5,000 s), and a left database is dropped at the next start |
| C12 SHOULD | The gate trusts a typed line | Applied, see S3 |
| C13 SHOULD | Context of the Fable reviewer | Applied (S11): product code first, tests only for a question, generated files left out |

## Tried out

In a throw-away repository with this plan and `ab.mjs`: a sonnet step that fails once runs on opus at high; the review of S11 runs on Fable at high after the switch and TAB1S12 on opus after it is off; an opus step that fails three times stays on opus. `verified`, `reading` and `review-f` were tried with a good case and with changed code, wrong seconds, a wrong verdict, a missing reason and a missing line; each wrong case was refused. The commands that need the track's own code (`told`, `attacks`, the KPI commands) run for the first time in their steps.
