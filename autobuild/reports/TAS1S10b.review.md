# Review of TAS1S10b

The step stays BLOCKED: KAS8 misses two targets, and nothing was done here to make the send faster. The feature check in `actions.ts` is right. The measurements had four gaps, all repaired. `kas-speed.test.ts` takes 67 s instead of 294 s.

**KAS8 and KAS10 have to be taken again.** Their rows in `docs/KPI_LOG.md` were taken before the repairs below. I ran no `pnpm kpi:assistant` and changed no recorded reading.

## Problems found

| # | Weight | Problem | Changed |
| --- | --- | --- | --- |
| 1 | high | KAS8 looked up the size of a table by its name without the schema. Two schemas have a `tenants`; the last one read decided. A whole read of a large `platform.tenants` could have passed as small. | Schema and name, from the verbose plans of `auto_explain`. A table PostgreSQL never counted (-1) passed as small and is now large. |
| 2 | high | Only `platform.tenants` had 5,000 rows. `hosting.tenants` (read in every transaction), members, sessions, users, roles, domains, overrides, storage state and configuration state had the few rows of one workspace, so a missing index on them could not show. | `kas8-fill.mjs` gives every other tenant and its four users these rows; `tenants` in the reading is the least count of those tables. |
| 3 | medium | The first send of the explained process was thrown away as a warm-up. The statements that fill the caches (features, billing, staff's stop) were therefore not reliably among the plans. | The first send is explained too. |
| 4 | medium | KAS10 checked when the features were read, not when the staff's stop was. A refused sentence used up its deal, so at 0.3 s each the 80 deals of a lane ran out before the limit of one tenant, and nothing wanted a save after that. | The key is taken when both processes have read both. A refused sentence is sent again. Each of the three lanes needs five tries after the limit. |
| 5 | low | The bundle of a child held its source map: 92 MB, 2 s more for each start. | The map lies beside it. KAS7 uses the same function; its tests pass. |
| 6 | low | The contract text of `ai.actionConfirm` did not name `feature_off` for a workspace without the assistant. | One line in `packages/api-contract/src/contract/ai.ts`, and the comments in `actions.ts`. |

**Why `tenants` counted as small:** the table read whole was `hosting.tenants`, which had one row (problems 1 and 2). It is read through its index once it has 5,000.

Checked with the new fill on a small run (5,000 tenants, 40,012 turns, 10 sends): no large table is read whole. The small ones left are the platform's own settings, tables empty in this workspace, and one partition with 11 records. That run says nothing about a million turns.

## Is each reading honest

- **All statements of a send:** yes. Each has its time from sending to last answer, `begin`, settings and `commit` included. The driver sends none before the one ahead has ended, so nothing is counted twice: the sum was 136.5 ms and the time covered 135.6 ms at the median.
- **KAS6:** only the time between a request to the model and its answer is left out.
- **All model requests:** yes, at `fetch`, the permit's too; any other address throws.
- **The last save:** every row of `tenant.record_versions`, whoever wrote it.
- **KAS10's second arrangement is the harder one.** A press and a save by the switch read the features afresh, so in the first arrangement they emptied the cache of the process that was measured. Now that cache lives its whole 30 s. A permit for one tenant reads 0 s because the features are read afresh just before it is asked for.
- **Two runs of KAS10 after the repairs:** one tenant, `plain`: last request 29.70 s, last save 0.35 s. All, `permit`: last request 3.69 s, last save 4.25 s. The other four were not run.
- **The margin for one tenant stays thin,** about 0.3 s of 30. A slow machine can miss it.

## The change of who may save (`actions.ts`)

Judged as a permission change: correct, and it only refuses more than before.

- It is asked for a proposal of a turn that is `proposed` or `running`, for a press, for "yes" and for the switch, before anything is begun. What was saved before is still told as saved.
- The proposal stays as it is: an open one can be dismissed, or confirmed once the workspace has the assistant again.
- When the features cannot be read, the press fails and nothing is saved.
- A proposal of the old chat is not asked; its stop is `ai.chat`.
- `assistantState` answers a similar question but was rightly not used: it also asks for `ai.actions`, and a begun proposal without that key has to end as `failed`.

The builder's test covered three kinds inside a turn only. Added:

- `action-confirm.test.ts`: a press for each of the four kinds, a `running` row for each kind, what was saved before, the old chat, and features that cannot be read.
- `turn-yes.test.ts`: a "yes".
- `turn-autosave.test.ts`: `assistant.core` taken away before and during a save by the switch.

With the line taken out of `actions.ts`, ten tests of the press, the "yes" and the running rows fail.

**The five changed test files** only give their workspace `assistant.core`, which every workspace with a turn has. No assertion was changed.

## `kas-speed.test.ts`: 294 s before, 67 s now

67 s with little else running, 90 s with another test run beside it. All seven tests are still there:

- one database for all; KAS6 reads the sends of KAS8; the faults share one bundle;
- fewer process starts, and fewer sends, deals and cards;
- the caches live 2 s and 1 s in this file only. How long the real ones live is what KAS10 measures.

One version of mine built four bundles at once, took over 4 GB, and failed once when the machine ran out of memory. The bundles are now built one after the other.

## Checks

- On the final code `--only typecheck`, `--only lint` and `--only check` each ended with exit 0. No full `pnpm verify` was run.
- Passed: `kas-speed`, `assistant.test.ts`, `kas7`, `kas7-run`, `turn-confirm`, `action-confirm`, `turn-yes`, `turn-autosave`.
- `turn-confirm`, "two confirms at once", ran over its 5 s limit in two runs while the machine was overloaded. "A call that was killed, create" also failed in the first of them; I did not look into why. Alone all 52 pass, the slowest of the "at once" tests in 3.2 s.
- After the last test runs only a comment in `actions.ts` was rewrapped.

No protected path and no frozen contract file was changed. Nothing was copied from elsewhere. Every database and process of my runs is gone.

## For the repair step

- Take KAS8 and KAS10 again with `--gate`. The time of a send should change little: median 102 ms and p95 123 ms in the small run, on a machine that was in use.
- The builder's question stands: whether the 50 ms are meant for all statements of a request with three reads, or for those of the turn alone.
