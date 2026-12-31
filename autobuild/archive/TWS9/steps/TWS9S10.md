# TWS9S10 · Acceptance: the full runs and the readings

## Outcome

Every command that decides whether the track is finished has run once on the final code, and its result is recorded, good or bad. No code changes in this step.

## Read

- autobuild/CHAIN.md "A track is finished when"; autobuild/SPEC.md "KPIs of this track"
- tools/accept/run.mjs lines 1 to 20 (options, what is recorded)

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/**; your report; lines in docs/DECISIONS.md. Code, tests and the other documents are protected: an edit there is undone and the attempt fails

## Rules of this track

- No call to a real provider, no real key; no key, token or customer's address in a document or a report.
- Other tracks are built at the same time on other branches: add own lines and sections, change only what "Owns" names.
- Decisions: lines `- TWS9S10: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md.


## What to do

Each suite runs **once**, recorded by `accept:run`. The gate does not run them again: it reads docs/acceptance/suites.json and wants `pass`, later than the newest code commit. Run in this order, one at a time (they start and stop their own servers), in the background when over ten minutes, with nothing else beside them:

```sh
git fetch origin main:refs/remotes/origin/main; pg_ctlcluster 16 main start; pnpm db:setup && node autobuild/steps/tws9-db.mjs
pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed
pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments
K4_STEP=TWS9S10 pnpm accept:run --only kpi:k4     # the track adds migrations
K3_STEP=TWS9S10 K5_STEP=TWS9S10 K6_STEP=TWS9S10 pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7
pnpm accept:run --only test:e2e                   # about 36 minutes
```

- **`pnpm verify` is not yours to run**: the gate runs all its parts, each once: typecheck, lint and check, then the tests in the three parts GitHub uses. This sentence replaces rule 7 of the builders for this step.
- **K1 and K2 (order 327 of the board):** K1 often misses its 240 s in these containers, on `main` alone too, with no failed case; K2 stayed inside its 100 s in this track (64.3 to 95.4 s) and missed it in others. The time is the keeper's repair and no limit is raised. Where `accept:run` stops one of them on time alone (`timedOut`), run it once directly to its end with nothing beside it (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`). Its report line then has both readings (seconds of the limit, cases, leaks) and the words "missed on time, complete run passed", never "passed". A failed case or a leak is a failure as before.
- A suite that fails: read its `tail`. A fault of the machine (PostgreSQL stopped, a port in use) → repair that and run the suite again. A failure the track caused → `STATUS: BLOCKED` with the output; it is repaired by a step of its own.
- A K3 reading without a ready record index (`node tools/kpi/k3-ready.mjs`) is written down as "not measured", never as a reading. K3, K5, K6 and K7 are compared with `git show origin/main:autobuild/kpi.json`; this track touches none of their paths. A reading that is worse is taken once more alone; both numbers go into the report.

The report has one line per KPI (`K1:` to `K7:`, `KWS20:`) with reading, target and, for K3 and K5 to K7, the reading of `main`; `Browser:` (passed tests); `Not verified:` (everything of item 12.TWS9-1, and the seam `isActiveSiteAddress` of `seams.ts` while TWS1's lookup is not in: until then no payment can start on a hosted deployment); `Deploy:` with the variables `STRIPE_CONNECT_SECRET_KEY` (client and worker) and `STRIPE_CONNECT_WEBHOOK_SECRET` (client), `SITES_SIGNING_KEY` (the project `site` alone, when TWS1 makes it), none needed to start, no start-up check, and the migrations 4530 to 4533 and, through the merged part of track TWS18, 4578; `Deleted files:` with the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must be empty.

## Done when

- docs/acceptance/suites.json holds a `pass` of this step for `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:payments`, `kpi:k4` and `test:e2e`, and for `kpi:k1` and `kpi:k2` a `pass` or a stop on time alone with a complete direct run that passed; K3 and K5 to K7 are recorded
- no server is left running; the track itself changed nothing in `e2e/` (it equals the `main` that is merged in)
- the report has every line named above

## Out of scope

- Repairs; documents, the result rows of docs/BUILD_REPORT.md included (TWS9S10b, whose reviewer also compares this report with the recorded readings).
