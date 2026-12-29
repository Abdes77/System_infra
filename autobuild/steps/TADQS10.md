# TADQS10 · Size, kills, switches

> TADQS07 corrects this brief when names of TADS changed what it reads.

- Requirements: Q41.2308, Q41.2309; KPI KAD47. Needs TADQS08 and TADQS09.

## Outcome

One command measures KAD47 against a fake of Google's hosts and says so honestly; a small sample of it runs in every `pnpm test`.

## Read

- `autobuild/steps/TADQ-common.md`; `autobuild/SPEC.md`, "KPIs", Q41.2308, Q41.2309
- `tools/kpi/finder-catalogue.mjs` and `finder-catalogue-child.ts` (a measurement that kills child processes), `tools/kpi/lib.mjs`, `tools/kpi/test/finder-catalogue.test.ts`
- `fake-google.ts` in `T`; the files in `P`; `packages/jobs/src/schedules.ts` (`runSchedules`, `ScheduleOptions`)

## Owns

- `tools/kpi/ads-business-profile.mjs`, `tools/kpi/ads-business-profile-child.ts`, `tools/kpi/test/ads-business-profile.test.ts`
- `packages/server/test/advertising/business-profile/size.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Interfaces and what is settled

- One simulated day for 5,000 tenants with a profile, their last reads spread over the last 7.5 days, in a database of its own that is gone at the end, also after an error. Time is injected, never waited for.
- Counted apart: reads at Google (at most 1,000), token renewals (at most as many), runs started by the two schedules (at most 15,000: the reading job once a day, the clean job every 12 hours), and runs that go on with `again` or were queued by a request or a retry: at most
  two per read (the day has no listing), listed beside the 15,000 and never hidden in it. Also the most reads in one minute, against Google's 300 (recorded; a target of at most 300).
- 100 runs killed with `SIGKILL` at moments spread over the run (after the request, before the write, in the write) and 100 pairs at once: 0 rows wrong, judged against the answer the fake gave.
- 0 facts, candidates or `gbp:` values older than 28 days after the clean job of day 29, over every entry of `PROFILE_COPIES` and `PLANNER_TABLES`; closed tenants included. A planner table that does not exist is said to be missing.
- Switches: 0 requests from 60 seconds after `overrides.setFeature` turned the key off (the planner's source null as well), 0 before the first sign-in; without the two variables no renewal, and no read once the token has ended;
  `advertising.google` off changes nothing here.
- `--gate` exits 1 on a miss, on a broken measurement and on a part that did not run. The reading goes to `autobuild/kpi.json` and `docs/KPI_LOG.md` with its seed. A fault can be planted (`--plant <name>`: a job that reads
  every day, a write without `version`, a clean job that does nothing): each is found, or the measurement proves nothing.
- `--plant <name>` measures a small set (`--tenants 50`), so that three planted faults cost minutes; `--gate` without a plant always measures 5,000 and refuses `--tenants`.
- No new suite in `tools/accept/suites.json`: its time is full, and no limit is raised. Say it in `docs/DECISIONS.md`.

## Done when

- `size.test.ts`: the 50 tenants are made once in `beforeAll`; the simulated day, the pairs and the kills are cases of their own. The children of the two kills start in `beforeAll` and are killed on a signal of the child, never after a time (`packages/jobs/test/worker.test.ts` has one to
  copy). No case comes near 5 seconds, also beside the whole suite
- `node autobuild/steps/tadq-checks.mjs tests - packages/server/test/advertising/business-profile tools/kpi/test/ads-business-profile.test.ts` exits 0
- **gate and builder:** `node tools/kpi/ads-business-profile.mjs --gate` exits 0, and each planted fault makes a small run exit 1; **gate:** `pnpm kpi:k6 --gate`
- `node autobuild/steps/tadq-checks.mjs scope TADQS10` exits 0; the report has `Rule 14:`, `Reading:`, `Planted:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Making the product faster by changing what it does. A missed target is reported with its cause; a fault is mended in `P` and named under `Also changed:`.
