# TOBXS06 · Documents of track TOBX

## Outcome

The operator can tell from the runbook what each readiness code means and what to do about it,
and why an open route answered `429`. A later track can tell from the HOWTO how to put the
limiter in front of a new open route. The architecture and the build report describe what this
track added. Every ported file has its `THIRD_PARTY.md` row.

These are shared documents (`autobuild/CHAIN.md`, rule 4): add sections or lines only, at the
places named; never rewrite what other tracks wrote. Write from the code as it is now.

1. **`docs/RUNBOOK.md`**, two sections added after `## Where the error reports are`:
   - **`## Readiness: GET /api/health/ready (track TOBX)`**:
     - the answer: 200 or 503, body `{status, codes}`, `no-store`, one evaluation per process
       every 15 s;
     - a table `| Code | Meaning | What to do |`, one row per code of `READINESS_CODES`, in its
       order: `database-unavailable`, `database-role-unsafe`, `migrations-pending`, `queue-lag`,
       `jobs-dead`, `configuration-missing`;
     - the limits: queue lag above 600 s, more than 100 open job failures;
     - for `configuration-missing`: the names are in the logs (`health: configuration_missing`),
       never in the answer;
     - that the client API leaves the migrations fact out (and why), so `migrations-pending`
       appears only where a process can read it;
     - how it differs from `/api/health`: liveness and the safe database role, which the uptime
       monitors call;
     - that unfit settings answer `503 {ok:false, reason}` on every route first;
     - that T11D may read the route.
   - **`## Open routes answer 429 (route limiter, track TOBX)`**:
     - the four prefixes of `OPEN_ROUTE_LIMITS` and their limits (600 and 120 a minute);
     - per address (the first `x-forwarded-for` entry) and prefix, per process;
     - `retry-after`; requests without `x-forwarded-for` are not counted;
     - the database counters stay the deployment-wide limits;
     - how to change a limit (the list in `middleware/route-limiter.ts`, a release).
2. **`docs/ARCHITECTURE.md`**: one section at the end, `## Route limiter and readiness (track TOBX)`,
   without a number, like the TINB and TPERF sections before it. It names:
   - `packages/server/src/middleware/route-limiter.ts` (`routeLimiter`, `OPEN_ROUTE_LIMITS`,
     mounted in `createApp` after the build check and before the open routes);
   - `tooManyRequests` in `middleware/errors.ts`;
   - `scrubSecrets`' added patterns;
   - `packages/server/src/health/readiness.ts` (`readinessVerdict`, the codes, the cache);
   - `packages/server/src/health/facts.ts` (the facts and where each comes from: `pingDb`,
     `assertSafeDbRole`, `queue.stats()`, the production predicate);
   - `GET /api/health/ready`.
3. **`docs/HOWTO.md`**: a section `## Put the route limiter in front of a new open route`. A route
   without a session that takes traffic from outside gets:
   - its prefix added to `OPEN_ROUTE_LIMITS` in `packages/server/src/middleware/route-limiter.ts`
     (`max` 120 for browsers, 600 for a provider posting for every tenant);
   - a case in `packages/server/test/request-path/route-limiter.test.ts` with `x-forwarded-for`.

   Routes under the four listed prefixes are already covered. Add the section after
   `## Add an inbox channel`.
4. **`docs/BUILD_REPORT.md`**: the section `## Final build, track TOBX` at the end, in the shape of
   `## Final build, track TINB`:
   - one paragraph: what was added, and that nothing visible in the app changed;
   - the step table `| Step | Title | Status |` with `| TOBXS01 |` to `| TOBXS06 |` and titles from
     `autobuild/plan.json` (TOBXS06 `done`);
   - `| Command | Result |`: the readings of `docs/acceptance/suites.json` for the four suites of
     `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`, and the
     commands of `autobuild/reports/TOBXS05.md`;
   - the line `Isolation (K1 reading, pnpm kpi:k1 --gate): <n> leaks over <n> cases` from
     `autobuild/kpi.json`;
   - the line `Readiness (KX1): <n> tests passed` from TOBXS05's report;
   - the line `Browser suite: git diff --stat origin/main -- e2e is empty`;
   - a paragraph starting `Not verified`: a real queue lag or dead jobs on a hosted database, the
     limiter behind the host's proxy, GitHub's checks;
   - a paragraph starting `Left to the chain session`: TOBXS05's list "For the chain session",
     and any `FABLE_OWED` line the track session wrote.

   Do not start the first cell of a row with a bare suite, KPI or requirement id (`verify`, `K1`,
   `Q37.140`): write the command or the words in full.
5. **`THIRD_PARTY.md`**: confirm one row per ported file and add any that is missing:
   - `packages/server/src/adapters/scrub.ts`, `packages/server/test/adapters/scrub.test.ts`;
   - `packages/server/src/middleware/route-limiter.ts`,
     `packages/server/test/request-path/route-limiter.test.ts`;
   - `packages/server/src/health/readiness.ts`, `packages/server/test/health/readiness.test.ts`.

   Each row has the source path, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`,
   `owner's own code` and the changes.
6. **`docs/DECISIONS.md`**: keep the section `## Final build, track TOBX` as it is, at least its six
   `TOBX plan:` lines, among them these reuse lines (shortened here; the full text is in the file):
   - "reuse existing `scrubSecrets` … instead of port of the source's `scrub.ts`", and "reuse
     existing `stripQueries` … instead of port" of `URL_QUERY`;
   - "reuse existing 429 answer `tooMany` … instead of port of a second one";
   - "reuse existing `pingDb` and `assertSafeDbRole` …, `queue.stats()` …, and `settingsRefusal`
     … instead of port of the source's fact gathering".

   Add a line only for a decision of this step.

`autobuild/UI_DEFERRED.md` gets nothing: the track has no screen. `docs/HUMAN_TODO.md` gets
nothing.

## Read

- `autobuild/plan.json` (titles); `autobuild/reports/TOBXS01.md` to `TOBXS05.md` and the review
  reports
- `packages/server/src/middleware/route-limiter.ts`, `packages/server/src/health/readiness.ts`,
  `packages/server/src/health/facts.ts`, `packages/server/src/routes/health.ts`
- `docs/acceptance/suites.json` (the four entries), `autobuild/kpi.json` (K1)
- `docs/RUNBOOK.md` headings (`grep -n '^## '`) and its section `## Where the error reports are`;
  `docs/BUILD_REPORT.md` section `## Final build, track TINB`; `docs/ARCHITECTURE.md` last 40
  lines; `docs/HOWTO.md` section `## Add an inbox channel`; `THIRD_PARTY.md` lines 1 to 12 and 45
  to 47; `docs/DECISIONS.md` from `## Final build, track TOBX`

## Owns

- `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`,
  `THIRD_PARTY.md`, `docs/DECISIONS.md`: added lines and sections only.

## Do not change

- `packages`, `apps`, `tools`, `templates`, `e2e`, `docs/acceptance`, `docs/security`, the env
  files: the code is done and reviewed.

## Interfaces

- Documents the interfaces of TOBXS01 to TOBXS04 by their names in the code.

## Done when

- `pnpm verify` exits 0.
- Checks 1 to 5 of this step in `autobuild/plan.json` (each section exists under its exact heading
  and names the words listed there) exit 0.
- Check 6: the six THIRD_PARTY rows carry the commit. Check 7: the DECISIONS section keeps its
  `TOBX plan:` and "reuse existing" lines.
- `node tools/checks/owner-docs.mjs && pnpm check:licences` exits 0.
- No line of another track was removed (check 9), and no code changed (check 10).

## Out of scope

- Any code change: a mismatch between code and documents goes into the report, not into the
  code.
