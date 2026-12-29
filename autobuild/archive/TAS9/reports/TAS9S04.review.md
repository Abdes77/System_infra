No changes needed.

No code, test, limit or configuration was changed by this review. The failed gate (`pnpm kpi:k1 --gate` over 240 s) was **not repaired**: nothing in this step causes it, and it can happen again. The last run of this step took 207 s, two before it were over the limit.

## The failed gate

The gate ran on the committed code of the step: the working tree held no change to code or tests, only `autobuild/state.json` and three briefs, which the orchestrator writes. No earlier `TAS9S04.review.md` was in the tree, so there was no fix to keep and no report to update; this one is new.

K1 in this review, in the order run, each on a fresh `erp_test`. "Base" is a copy of commit 8391a0efe, without this step (`packages`, `tools`, `templates`, `package.json` and `vitest.config.ts` compared with the commit: no difference).

| Run | Code | Time | Exit | Result |
|---|---|---|---|---|
| 1 | this step | 256 s | 0 | 0 leaks, 2527 cases; **over 240 s** |
| 2 | this step | 251 s | 0 | 0 leaks, 2527 cases; **over 240 s** |
| 3 | base | 232 s | **1** | 2514 cases, 0 failed, but 1 test file failed to run (see below) |
| 4 | this step | 207 s | 0 | 0 leaks, 2527 cases |
| 5 | base | 186 s | 0 | 0 leaks, 2514 cases |

- During run 1 I also read files and logs, which is light work but not "nothing beside it". Runs 2 to 5 had nothing beside them.
- Every run of this step covered 97 of 97 tables, 228 of 228 procedures and 50 of 50 jobs.
- The same code moved by 49 s and the base by 46 s within half an hour. The builder's series shows the same drift (step 188 to 263 s, base 185 to 257 s). In runs 1 and 2 the processor was the main load (about 1 % steal, under 1 % waiting for the disk). Why the speed drifts was not found.
- This step's share: its 17 titled K1 cases (13 of them new) add up to about 2 s of test time in the 09:04 run's report, spread over parallel workers. The builder measured 1.2 to 1.7 ms per seeded tenant. Making the seeding cheaper, the one remedy the brief allows, cannot win back 11 to 16 s.
- The run-to-run drift is too large for five runs to show the step's own cost: 207 against 186 s is not a measurement of it.

## Open: a red run on the base

Run 3 is on code without this step. It reported `1 leaks` because one test file failed to run; no case failed. Which file and why is not known: my script overwrote its log, and the database log shows no deadlock, timeout or lost connection at that time. It did not return in run 5 and was in none of this step's recorded runs. It looks like an occasional failure that was there before this step, but that is not proven.

## For the track session

- The gate's K1 can pass or fail with no change of code. That needs a decision outside this step: run it on a machine of steady speed, or make the shared suite faster.
- A candidate, not tried: `createWorld` in `packages/server/test/isolation/world.ts` builds tenants A and B one after the other, in each of about 30 isolation test files. Building them at once may save time. I left it: it changes the shared set-up of the tenant isolation proof, the brief allows only added lines there, and it needs its own review (both builds create the same user and seed the same template).
- TAS9S07 and TAS9S08 have the same limit.

## What was checked in the code

- **Whose file.** `find`, `give`, `keep` and `removeFile` each hold tenant, uploader, kind, `record_id`, `attached_at`, age, status and `deleted_at` in the statement itself; `get` and `remove` also need the unexpired row. A file claimed between two statements is not reached.
- **"Not yours" and "does not exist"** take the same single query and give the same answer; no byte is read before it. The support session, preview and feature checks come first, in `mayUseFiles`.
- **Reading** happens outside transactions, once, and is stored only while the row is `waiting` and the scan status is the one read. A store that fails leaves the row `waiting`. Text and CSV ask only for the first `TEXT_READ_BYTES`; the hash is the original's.
- **The limit of 20** is counted under the per-user lock; the same file added twice at once gives one row and one event.
- **Audit and events** hold file id, state and code, for the sweep the rule and file ids; no name, line or notice. No log line is written.
- **The sweep** checks each row again as it writes, works in pages, ends with `again`, and changes nothing on a second run.
- **Contract, architecture and scope:** the three procedures, their meta and the row in `docs/ARCHITECTURE.md` match the brief. The three points in `docs/DECISIONS.md` are reasonable.
- **Tests** assert each rule with a control and real races (both reads held until both arrived); nothing was weakened, no stub found.
- **Reuse:** no second implementation of something that exists. No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands run in this review

- `pnpm test packages/server/test/assistant-files packages/server/test/billing-stage/matrix.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract/test/contract.test.ts`: `Test Files 10 passed (10)`, `Tests 1018 passed (1018)`.
- `pnpm check:contract`: `contract ok: 10 exports in range`, 660 procedures compared. `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief tells the reviewer; no code file changed since the builder's.
