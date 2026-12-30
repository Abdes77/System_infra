STATUS: DONE

# TSI1S12: Measurements

KSI11 and KSI3-units hold with room. **KSI5-pick stands on its limit**: it passed in the three gate calls below and in one more call, but
9 of the 13 readings I took with this measurement were over 10 ms (10.05 to 12.34). The gate can end with 1 on the next run without any change of code. The
cause is in the product and can be repaired; see `Plan changes needed`.

## Done when

1. **`node tools/kpi/automations-server.mjs --gate` exits 0**, three calls in a row, on this machine (4 processors, PostgreSQL on it):

   | Call | KSI5-pick p50 / p95 / p99 (ms) | cold p95 | putTotals p95 | KSI11 differ | KSI3-units right | Set-up (s) | Measuring (s): KSI5, KSI11, KSI3 | In all (s) | Exit |
   | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
   | 1 | 4.91 / 9.06 / 11.40 | 9.92 | 19.39 | 0 of 1,007 | 500 of 500 | 5.7 | 7.4, 14.7, 64.5 | 77.8 | 0 |
   | 2 | 4.48 / 8.28 / 10.08 | 7.78 | 17.07 | 0 of 1,007 | 500 of 500 | 5.2 | 6.6, 13.8, 60.6 | 72.5 | 0 |
   | 3 | 4.36 / 8.07 / 9.52 | 7.62 | 15.50 | 0 of 1,007 | 500 of 500 | 5.6 | 6.4, 12.8, 58.7 | 70.9 | 0 |

   Every call: 5,000 picks (130 to 146 of them on tenants with the switch `base`), 1,000 cold, 500 `putTotals`; 63 processes killed with 500 runs, 125 at each point, 0 kills not counted;
   927 acts, 52 units of old days, 72 totals, 9 or 10 of them wrong before `automations.results` ran and none after.

   **All readings of KSI5-pick with the final workload**, in order, p95 in ms: 10.52, 10.27, 11.32, 12.34, 10.90, 10.46, 10.13, 10.80, 10.05 (missed), then 9.06, 8.28, 8.07, 9.92 (met).
   Nothing in the measurement or the product was changed between the ninth and the tenth that touches a pick; the machine was faster. Before the
   set-up ended with `vacuum analyze` and `checkpoint` there were three more: 9.39, 8.66, 10.41.
2. **Each command of the spec with `--only`** (with `--gate`): `--only KSI5 --part pick` exit 0 (p95 9.92 ms; set-up 5.7 s, measuring 7.6 s); `--only KSI11` exit 0 (0 of 1,007; 4.8 s, 10.4 s);
   `--only KSI3 --part units` exit 0 (500 of 500; 4.9 s, 61.2 s).
3. **Planted faults**, each tried in the working tree and undone (`git diff --stat -- packages apps docs` is empty):

   | Fault | Where | Gate |
   | --- | --- | --- |
   | A state kept for a second between runs | `memory.ts`, `readState` answers its memory when it is under 1,000 ms old | exit 1: KSI11 1,007 of 1,007 differ, every kind of change |
   | Totals added instead of set | `automation_totals_put` of the measurement's database: `units` and `runs` added on conflict | exit 1: KSI3-units 0 of 500, 72 of 72 totals wrong ("units 2, not 1; runs 4, not 2") |
   | A content fetched in every run, function slowed by 10 ms | `memory.ts` fills no content from its memory; `pg_sleep(0.01)` in `automation_content` | exit 1: KSI5-pick p95 52.63 ms |

   Because KSI5 can miss by itself, its fault was planted on top of the repair described below, which alone gave 4.97 ms and exit 0. A first form of this plant also made
   2,956 picks run the wrong version; the gate refused that as well.
4. **`node autobuild/steps/tsi1-checks.mjs tests tools/kpi/test/automations-server.test.ts`**: `19 tests passed in 1 files`, `tsi1 tests ok`; vitest's duration 6.6 s, without the big database.
5. **Nothing left behind**: after the calls no database `erp_automations_kpi`, no child process; `git status` shows my files and `autobuild/state.json`, which was changed before I began. SIGINT in the middle
   of KSI3: exit 1, database and children gone. SIGTERM uses the same handler and was not tried.
6. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. After them and after the three calls only a comment in `ksi3.mjs` was wrapped anew; lint and the test file were run again. `pnpm typecheck` does not cover `tools/`,
   so I checked the new TypeScript files once with `tsc` and a configuration outside the repository: no error in them.

## What the numbers mean

- **KSI5.** One process of the client role, `platformApi()` with its own pool of four connections over TCP to `localhost`, so of eight runs at once four wait. A hosted database adds its distance: one round trip per pick, two with cold contents.
  Each pick is checked for the right version. **The brief does not say how large a content is; I chose 1.5 to 8 KB**, between `knowledge.extract` (1.3 KB) and the core of the inbox replies (a file of 10 KB, of which a part stays fixed).
  The size decides the verdict: with 1.3 KB everywhere p95 was 6.2 to 7.3 ms. I did not make it smaller after I saw the misses.
- **KSI11 cannot pass by luck.** The process that runs has run for the same automation and tenant at most 70 ms before the change and must have got the old version; every change alters what the run gets; the run begins after the commit by the
  database's clock (median 0.4 ms). Rounds without all this are not counted (there were none). `freeze` changes no version without an open trial, so there the state the process then remembers is compared.
- **KSI3.** A kill counts when the process died of SIGKILL, the run had said it is at its point and had not gone on, and its act is stored exactly when the point lies behind the commit. At `totals` the platform has answered and the
  product has not heard it. In half of the units the killed run is the second one, so only the job can repair them. The comparison counts the acts in JavaScript, with none of the product's statements.
- KSI11 has `base` for all switched on for moments beside KSI3. A run of KSI3 that gets the text of the code does nothing and begins again (0 to 12 per call, printed).

## Deviations

- KSI11 makes 1,007 rounds, not 1,000: it ends after a whole turn of all nine kinds of change, so that no switch stays on.
- 52 old units instead of 50, so that every tenant has some and the job has to work for each.
- KSI3 takes 59 to 75 s: 63 processes load the server's code first (said in the head of `ksi3.mjs`).
- A part that measured less than it says, or broke, ends with 1 also without `--gate`, and is not recorded. A missed target is recorded as missed.
- `--record` needs `--step`, and with `--only` it records that part alone. It was not run against the real files; the test runs it in a temporary folder.
- `--gate` with planted faults has no switch of its own, as the brief names none.
- The children print one line `<claude-code-hint ...>` from the package `stripe`, which the server's code loads. It is no output of ours; each is shown once.
- Rule 14: nothing generic was written; the parts reuse `psql`, `logRow`, `record`, `percentile` and `localUrlsProblem` of `tools/`.

## Skipped

None.

## Plan changes needed:

**KSI5-pick is not safe in TSI1S13**, which records it. Evidence, three calls each, p95 in ms, variants tried and undone:

| Variant | p95 |
| --- | --- |
| as built, in the same series | 10.13, 10.80, 10.05 |
| the check of a content remembered per content (`choose`) | 5.22, 5.12, 4.79 |
| `automation_state` as `plpgsql` instead of `sql` | 8.81, 9.01, 8.92 |
| both | 3.64, 3.99, 3.91 |

- **The larger fault, picking (S06, by way of TSI0's `choose`)**: `read` in `packages/automations/src/choose.ts` runs `checkContent` over the whole content in every pick, about 0.05 ms of the process per KB, although a content never changes.
  With eight runs in one process each waits for the others' checks. Repair: check a content once per definition and object, there or in `memory.ts` of S06, which already keeps contents by hash. `packages/automations` is not to be changed in this track, so the
  orchestrator has to decide where.
- **The smaller one, S03**: `platform_api.automation_state` is a function in language `sql`; it took 0.7 ms on the server (`pgbench`), and the picks were quicker with `plpgsql`. I take the reason to be that its plan is not kept between calls; I did not prove that. It would need a new migration or the way of `remake-dbs`.

The first repair alone is enough for the target.

## For the documents:

- `tools/kpi/automations-server.mjs` measures KSI3, KSI5 and KSI11; TSI2 and TSI3 add a file `ksi<n>.mjs` with a verdict in `verdicts.mjs` and children beside `child.ts`.
- The contents of KSI5 have 1.5 to 8 KB; the size is a choice of this step.
