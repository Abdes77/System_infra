STATUS: DONE

# TAS1S10a: killed and repeated (KAS7)

Verify: exit 0 in 4,086 s on GitHub, not on this machine: job `verify` of run 52726698918 on head c758a900f (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S08, TAS1S09b and TAS1S10a together, one run for all. Job `tests (3)` was red in the first attempt and green when it ran once more on the same head: `packages/inbox-widget-client/test/attacks.test.ts`, "attack-storage", ended at its 5 s limit; not of this track, and green 3 of 3 alone.

`pnpm kpi:assistant --only KAS7 --gate` on the final code, nothing else of mine running: **0 lost, 0 double**, 200 turns, 60 of 60 saves (28 unasked), exit 0. The whole command took **349 s** (5 min 49 s) on this machine; the KPI's own time is 348 s. The target was at most 12 minutes, so the limit of the gate can go down.

No lost or double save was found, so nothing in `turns/**` was repaired. The changes there are the points only.

## Done when

**KAS7 meets its target with `--gate` and has a row.** Command above:

```
KAS7: 0 lost, 0 double; 200 turns, 60 of 60 saves (28 unasked), 182 times killed, 26 paused past the lease, 26 cancelled at 13 points in 348 s; target met
GATE-END 0
```

The row is the last one of `docs/KPI_LOG.md` (step TAS1S10a), the reading is `KAS7` in `autobuild/kpi.json`. A run with another plan (`--seed 8`, not recorded, 388 s) also gave 0 lost, 0 double; it exits 1 because a run for development is never a pass.

**How often each point was hit** (from the gate run, with the switch on / off):

| point | kill | pause | cancel |
|---|---|---|---|
| 1 inserted | 5 / 7 | 1 / 1 | 1 / 1 |
| 2 leased | 13 / 15 | 1 / 1 | 1 / 1 |
| 3 model | 10 / 15 | 1 / 1 | 1 / 1 |
| 4 read | 7 / 7 | 1 / 1 | 1 / 1 |
| 5 proposed | 17 / 14 | 1 / 1 | 1 / 1 |
| 6 running | 1 / 1 | 1 / 1 | 1 / 1 |
| 7 saved | 1 / 7 | 1 / 1 | 1 / 1 |
| 8 confirmed | 1 / 4 | 1 / 1 | 1 / 1 |
| 9 answered | 20 / 13 | 1 / 1 | 1 / 1 |
| 10 ended | 8 / 10 | 1 / 1 | 1 / 1 |
| 11 yes | 1 / 1 | 1 / 1 | 1 / 1 |
| 12 cleanup | 1 / 1 | 1 / 1 | 1 / 1 |
| 13 cancelled | 1 / 1 | 1 / 1 | 1 / 1 |

A cell with 0, a planned hit that does not come, or a user who gets no answer makes the run "no reading" and exit 1. The same seed gives the same plan: `kas7.test.ts`, "is the same for the same seed, and another for another".

**The script finds a fault.** `pnpm test tools/kpi/test/kas7-run.test.ts` (4 tests, about 52 s, real processes and databases):
- as it stands: 5 turns, 0 lost, 0 double;
- lease check of `store.ts` taken out: `double: ['turn 1: saved again']`;
- end of cancelled turns taken out of `end.ts`: `lost: ['turn 1: no conversation tells of its save']`;
- a fault whose line is not in the source is refused.

**Production cannot reach the hook.** `packages/server/test/assistant/kill-points.test.ts`: the setter throws with every `APP_ENV` but `test`, also with none; no file of packages, apps or templates names it but its own; each point is said in exactly one place.

**Commands** on the final code:
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `kas7`, `kas7-run`, `kill-points`: 57 of 57 passed.
- `packages/server/test/assistant`, `test/ai`, `test/isolation/assistant.test.ts`, `tools/kpi/test/assistant.test.ts`, `kas7.test.ts`: 98 files, 4293 of 4293 passed. After that run I changed one thing: a user without an answer now also makes "no reading" (`kas7.mjs`), with one test case; the step's own tests ran again after it.
- No test ended at its 5 s limit.

## How it counts

- The plan is made first. After the run every row of `tenant.record_versions` that was not there before must be a planned save, once by turn and value and once by command id.
- Lost is also: a planned save that is missing or has another value, a save no message tells of, a turn `working` or owing its end, a saved change whose card does not say `confirmed`.
- **I changed this count once during development, before the gate run.** My first version called a save lost when its row said `running`, and one full run showed one such turn (killed between the save and the mark, at a press). The brief names only `failed`. The product's card looks the save up and shows `confirmed`, so for a row that says `running` or `unknown` the card is now asked; if it says anything else, or there is none, the save is lost. The reviewer should look at this (`isUnmarked`, `cardsOf` in `kas7.mjs`).

Deviations:

- **Point 3** is said by the stand-in of the model while its step runs, through the same hook. A call in the server's code would stand before or after the request, not in it.
- **What the lease check protects.** With it taken out, the same change proposed twice still gives one save, and two different updates of one field end in a version conflict. Only two *creates* in different words become a double. So the plan has turns whose new record the model names itself (`note`), and a pause in which the first call wakes up while the second is at work. One closed sentence in three makes a project instead of changing a deal.
- **The children run a bundle** (esbuild) of the source: ready in about 1.5 s, not 11.
- **`pnpm kpi:assistant` without `--only` does not run KAS7**; it is asked for by name. The tests of TAS8's KPIs are unchanged.
- **The hook is also called outside `turns/`**: in `ai/actions.ts` (points 6, 7, 8) and in the clean-up job (point 12), because the save and the batch are there.
- **`docs/ARCHITECTURE.md`** has one paragraph more, `docs/DECISIONS.md` five lines.
- `kas7-run.test.ts` adds about a minute to the suite and leaves a small folder of its run in `.tmp/kpi-assistant` (ignored by git).

For TAS1S10b: `tools/kpi/assistant/database.mjs` has the database of its own, the copies, the bundle and the `Child` that can be killed or paused; `RUNS` in `tools/kpi/assistant.mjs` takes the next KPI.

Skipped: none.

Rule 14: no search; the step is special to the product (turns, leases, saves). The random numbers of a seed are mulberry32, a public-domain algorithm of a few lines, written here. `esbuild`, installed already, makes the bundle. Nothing was copied, so no row in `THIRD_PARTY.md`.

Reuse: the frame of `tools/kpi/jobs.mjs` and `limits.mjs` (own database, SIGKILL on the process itself), the recording of `tools/kpi/assistant.mjs`, `psql` of `tools/db/lib.mjs`, `createFromScratchTemplate`, `permitWorld`, `asOwner`, `grant`, `testApp`, the model's fixtures (`setMockFixtures`).

NOT FROM BLOCKS: no screen in this step.

## The gate of this step (written by the track's session)

Checked by hand beforehand: the build commit of this step touches none of its protected paths, nor the plan, the state, the briefs or the build tooling. The first gate, at 11:46 UTC, was red in `pnpm test tools/kpi/test ...`: one 5 s limit in each of two tries, in two files of other tracks (`experiment-rules.test.ts`, `industry-packs.test.ts`), while a reviewer worked on the same machine; none of this step's tests. It is run again on a quiet machine.
