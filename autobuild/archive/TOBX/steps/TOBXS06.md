# TOBXS06 · Documents of track TOBX

## Outcome

The runbook says what each readiness code means and why an open route answered `429`; the HOWTO
says how to limit a new open route; the architecture and build report describe the track; every
ported file has its `THIRD_PARTY.md` row.

Shared documents (`autobuild/CHAIN.md`, rule 4): add sections or lines only; write from the code.
1. **`docs/RUNBOOK.md`**, two sections added after `## Where the error reports are`:
   - **`## Readiness: GET /api/health/ready (track TOBX)`**:
     - the answer: 200 or 503, `no-store`, one evaluation per process every 15 s; anyone gets
       `{status}`, and `{status, codes}` needs `Authorization: Bearer <CRON_SECRET>`;
     - a table `| Code | Meaning | What to do |`, one row per code of `READINESS_CODES`, in its
       order: `database-unavailable`, `database-role-unsafe`, `migrations-pending`, `queue-lag`,
       `jobs-dead`, `configuration-missing`;
     - the limits: queue lag above 600 s (the client work queues and due pointers, not `staff`);
       more than 50 open job failures of the last hour, not `staff`;
     - for `configuration-missing`: the names are in the logs (`health: configuration_missing`),
       never in the answer;
     - that the client API leaves the migrations fact out (and why), so `migrations-pending`
       appears only where a process can read it;
     - how it differs from `/api/health` (liveness and the safe role, which the uptime monitors
       call); that unfit settings answer `503 {ok:false, reason}` first; that T11D may read it.
   - **`## Open routes answer 429 (route limiter, track TOBX)`**:
     - the rows of `OPEN_ROUTE_LIMITS` and their limits: 600 a minute on the webhook prefixes;
       20 on `/api/inbox/widget/session`; 60 on `/api/inbox/widget/config`; message polling not
       limited here;
     - per process; per address and route, plus the hostname on `/api/hooks/*`;
     - the address is the `x-forwarded-for` entry `TRUSTED_PROXY_HOPS` from the right, or
       `CLIENT_IP_HEADER`;
     - the provider prefixes share one count per address across tenants (accepted, DECISIONS);
     - `retry-after`; requests without any address header are not counted;
     - the database counters stay the deployment-wide limits; a limit changes in
       `middleware/route-limiter.ts` and a release.
2. **`docs/ARCHITECTURE.md`**: one section at the end, `## Route limiter and readiness (track TOBX)`,
   without a number, like the TINB and TPERF sections before it. It names:
   - `packages/server/src/middleware/route-limiter.ts` (`routeLimiter`, `OPEN_ROUTE_LIMITS`,
     mounted in `createApp` after the build check and before the open routes) and
     `middleware/client-ip.ts` (`clientIp`);
   - `tooManyRequests` in `middleware/errors.ts`;
   - `scrubSecrets`' added patterns;
   - `packages/server/src/health/readiness.ts` (`readinessVerdict`, the codes, the cache);
   - `packages/server/src/health/facts.ts` (the facts and where each comes from: `pingDb`,
     `assertSafeDbRole`, `queue.stats()`, `failures.list`, the production predicate, the 5 s
     deadlines; the codes for the `CRON_SECRET` holder);
   - `GET /api/health/ready`.
3. **`docs/HOWTO.md`**: a section `## Put the route limiter in front of a new open route`. A route
   without a session that takes traffic from outside gets:
   - a row in `OPEN_ROUTE_LIMITS` in `packages/server/src/middleware/route-limiter.ts`: 600 for a
     provider posting for every tenant; a low limit only on browser calls made once per visit
     (never on polling); `keyByHost` when the route names its tenant by hostname;
   - a case in `packages/server/test/request-path/route-limiter.test.ts`;
   - the address always from `clientIp` (`middleware/client-ip.ts`), never a parser of its own.

   Routes under the listed rows are already covered. Add the section after
   `## Add an inbox channel`.
4. **`docs/BUILD_REPORT.md`**: the section `## Final build, track TOBX` at the end, in the shape of
   `## Final build, track TINB`:
   - one paragraph: what was added, and that nothing visible in the app changed;
   - the step table `| Step | Title | Status |` with `| TOBXS01 |` to `| TOBXS06 |` and titles from
     `autobuild/plan.json` (TOBXS06 `done`);
   - `| Command | Result |`: the readings of `docs/acceptance/suites.json` for the four suites of
     `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`, and the
     commands of `autobuild/reports/TOBXS05.md`;
   - the line `Isolation (K1 reading, pnpm kpi:k1): <n> leaks over <n> cases` from
     `autobuild/kpi.json`;
   - the line `Readiness (KX1): <n> tests passed` from TOBXS05's report;
   - the line `Browser suite: git diff --stat origin/main...HEAD -- e2e is empty`.

   - a paragraph starting `Not verified`: a real queue lag or dead jobs on a hosted database, the
     limiter behind the host's proxy, GitHub's checks;
   - a paragraph starting `Left to the chain session`: TOBXS05's list "For the chain session",
     and any `FABLE_OWED` line the track session wrote.

   **When TOBXS05 is blocked or did not run** (its status in `autobuild/state.json`, or no
   report): write `not measured (TOBXS05 blocked)` in place of each reading and say why. Never
   copy a stale entry. An entry of `docs/acceptance/suites.json` counts only if its `at` is later
   than the TOBXS05 commit (`git log -1 --format=%cI --grep='^TOBXS05: '`); the same goes for the
   K1 reading's time in `autobuild/kpi.json`. The step table then gives TOBXS05 as `blocked`.

   Never start a row's first cell with a bare suite, KPI or requirement id: write it in full.
5. **`THIRD_PARTY.md`**: one row per ported file (add any that is missing), each with the source
   path, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, `owner's own code` and the changes:
   `packages/server/src/adapters/scrub.ts`, `src/middleware/route-limiter.ts`,
   `src/middleware/client-ip.ts`, `src/health/readiness.ts`, and their tests
   `test/adapters/scrub.test.ts`, `test/request-path/route-limiter.test.ts`,
   `test/request-path/client-ip.test.ts`, `test/health/readiness.test.ts` (all under
   `packages/server/`).
6. **`docs/DECISIONS.md`**: keep the section `## Final build, track TOBX` as it is, its ten
   `TOBX plan:` lines among them these reuse lines (shortened here; the full text is in the file):
   - "reuse existing `scrubSecrets` …" and "reuse existing `stripQueries` … instead of port";
   - "reuse existing 429 answer `tooMany` … instead of port of a second one";
   - "reuse existing `pingDb` and `assertSafeDbRole` …, `queue.stats()` and `queue.failures.list()`
     …, `secretMatches`/`givenSecret` …, and `settingsRefusal` … instead of port of the source's
     fact gathering";
   - "reuse existing `queue.stats()` instead of `addOverviews` … (a staff-only package)".

   Add a line only for a decision of this step. `autobuild/UI_DEFERRED.md` and
   `docs/HUMAN_TODO.md` get nothing (no screen, no owner work).

## Read

- `autobuild/plan.json` (titles), `autobuild/state.json`; `autobuild/reports/TOBXS01.md` to
  `TOBXS05.md` and the review reports; `docs/acceptance/suites.json` (four entries), `autobuild/kpi.json` (K1)
- `packages/server/src/middleware/route-limiter.ts`, `client-ip.ts`, `packages/server/src/health/readiness.ts`,
  `facts.ts`, `packages/server/src/routes/health.ts`
- `docs/RUNBOOK.md` headings (`grep -n '^## '`) and its section `## Where the error reports are`;
  `docs/BUILD_REPORT.md` section `## Final build, track TINB`; `docs/ARCHITECTURE.md` last 40
  lines; `docs/HOWTO.md` section `## Add an inbox channel`; `THIRD_PARTY.md` lines 1 to 12 and 45
  to 47; `docs/DECISIONS.md` from `## Final build, track TOBX`

## Owns

- `docs/RUNBOOK.md`, `ARCHITECTURE.md`, `HOWTO.md`, `BUILD_REPORT.md`, `DECISIONS.md`,
  `THIRD_PARTY.md`: added lines and sections only.

## Do not change

- `packages`, `apps`, `tools`, `templates`, `e2e`, `docs/acceptance`, `docs/security`, env files.

## Interfaces

- Documents TOBXS01 to TOBXS04 by their code names; runs even when TOBXS05 is blocked.

## Done when

- `pnpm verify` exits 0.
- Checks 1 to 5 of this step in `autobuild/plan.json` (each section exists under its exact heading
  and names the words listed there) exit 0.
- Check 6: the eight THIRD_PARTY rows carry the commit. Check 7: the DECISIONS section keeps its
  `TOBX plan:` and "reuse existing" lines.
- `node tools/checks/owner-docs.mjs && pnpm check:licences` exits 0.
- No line of another track was removed since the commit before this step (check 9), and no code
  changed (check 10).

## Out of scope

- Any code change (a mismatch between code and documents goes into the report).
