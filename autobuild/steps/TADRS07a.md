# TADRS07a · [free] The measuring tool: its frame

## Outcome

`tools/kpi/ads-bindings.mjs` exists with its arguments, its way to register a KPI by one file, seeds, parallel children with databases of their own, shrinking and keeping a failing history, planted faults, and the names under which readings are written. TADB2 and TADT2 can add a KPI without editing a file of somebody else. The KPIs themselves come later.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.2205`; the table of A3 (`grep -n "^### A3" autobuild/SPEC.md`)
- `tools/kpi/lib.mjs`, `tools/kpi/limits.mjs` with `limits-child.ts` (one scratch database, children, tidying up on a signal), `tools/kpi/test/limits.test.ts`; `createFromScratchTemplate` in `packages/db/src/testing.ts`; `docs/HOWTO.md` "Write a test that runs beside the whole suite"
- `PS/kit.ts` (`PlantedFault`)

## Owns

- `tools/kpi/ads-bindings.mjs`, `tools/kpi/ads-bindings-lib/*`
- `KB/selftest.mjs`, `tools/kpi/test/ads-bindings.test.ts`

## Interfaces

```js
// node tools/kpi/ads-bindings.mjs [--platform <platform>|sample|all] --only <KPI> [--histories <n>] [--seed <n>] [--plant <name>|all] [--gate] [--children <n>]
// tools/kpi/ads-bindings/<name>.mjs, one file for each KPI, found by reading the folder; default export:
/**
 * id:        'KAD26'; the only one with that id
 * target:    the text of its target
 * platforms: 'each' (needs --platform), 'none' (KAD48), or a list (KAD22: ['tiktok'])
 * faults:    names of its own planted faults, beside those of the platform's kit whose `kpis` name it
 * histories: how many without --histories; 0 when it has none
 * alone:     true when it reads time or memory: then one child and no other work
 * keeps:     folder of failing histories, where `platforms` is 'none'
 * child:     path of the TypeScript file each child runs (through tsx); it gets { platform, seed, histories: [from, to], plant, database } and answers one JSON line for each history
 * reading(results): { value, pass, detail }
 */
```

**Settled**

- **Readings.** A platform's reading is written to `autobuild/kpi.json` and `docs/KPI_LOG.md` as `<KPI>:<platform>` (`KAD26:meta`, `KAD22:tiktok`), a KPI without a platform as `<KPI>` (`KAD48`). `--platform sample`, a run with `--plant` and a run with fewer histories than the default write **nothing**. The step's id comes from `KAD_STEP` (the other tools have `K4_STEP`, `K6_STEP` and so on).
- `--platform all` takes `listedPlatforms()`, one function that answers `[]` until TADRS05b makes it read `P/index.ts`. An empty list with `--gate` fails: "no binding". `--platform` missing where the KPI needs one, an unknown KPI, platform, fault or argument: exit 2 with the names there are.
- **`--plant all`**: each fault of the KPI and of the kit in a run of its own; the gate passes only when **every** one is found; a fault nobody finds is named. A plant that does not take effect (the kit is as before) is an error, not a miss. **A planted run ends at the first history that finds the fault**; a fault nobody finds still plays them all, so the verdict is the same. The histories of a planted run are spread over the children too.
- **Children** run side by side, one for each CPU, at most as many as there are histories, each with a scratch database made by `createFromScratchTemplate` (named `erp_adsb_<pid>_<n>`), dropped at the end, after an error and on `SIGINT` and `SIGTERM`; only databases this run made are dropped, by their names. The result does not depend on the number of children: history `n` has the seed `seed + n`.
- **A failing history** is printed, made smaller by leaving out its events one after another as long as it still fails with the same finding (at most 60 s), and kept: a **real** failure in `packages/server/test/advertising/platforms/<platform>/histories/<kpi>-<seed>.json` (`sample`: `PS/sample/histories/`; a KPI without a platform names its folder in `keeps`), one found by a **plant** only in `.tmp/ads-bindings/<kpi>-<fault>-<seed>.json`, so that no planted run leaves a file in the source tree. A child that dies counts as a failure, never as a pass; a run in which fewer histories answered than were asked for fails.
- `selftest.mjs` is a small KPI without a platform that proves the frame: its histories are sums, with two planted faults, one history that fails on demand and a child that dies on demand. It is not listed in the usage.
- **Shared fault names** of A3, which TADRS07b, 07c, 08a and 09 plant: `raise_not_last`, `raise_in_create`, `unknown_budget_as_zero`, `answer_of_another`, `marker_not_compared`, `facts_ignored`, `facts_hold_pause`, `answer_not_stored`, `pause_waits_for_read`, `cap_from_live_counter` (the limit follows the counter of the moment and lets out more), `group_abroad_ignored` (a raise looks at the plan alone). They stand in one list with one sentence each; the KPI that must find them comes with it.

## Done when

- `tools/kpi/test/ads-bindings.test.ts`: every argument and refusal; registration by a file in a temporary folder; the same readings with 1 and with 4 children; the shrunk history; every plant found at its first history, one that nobody finds plays all and makes the gate fail; a planted run leaves `git status` as it was; nothing written for `sample`, `--plant` and fewer histories; the two names of readings; after a kill no database `erp_adsb_*` of this run is left, and one with that
  prefix that it did not make is still there
- `node tools/kpi/ads-bindings.mjs --only selftest --gate` and `--plant all --gate` end with exit 0 in under a minute; `--platform all --only selftest --gate` ends with 1
- `C quick tools/kpi/test/ads-bindings.test.ts`, `C free`, `C scope TADRS07a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Add a KPI:` (what a binding writes, as five lines TADRS13 can put into `docs/HOWTO.md`)

## Out of scope

- Any KPI of the bindings (TADRS07b to 08b, 12b). A line in `package.json`: the tool is run by its path.
