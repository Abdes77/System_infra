# Plan review of track T20E (portal on the tenant's own domain)

One round, 18 December 2026. Three read-only critics in parallel, each reading
`autobuild/PLANNING.md`, the spec, `docs/design/part-20.md`, the plan and the briefs:

- Completeness and architecture: `opus` at `high`, in place of Fable (owner, 9 December 2026: no
  agent on Fable; the line is owed in `autobuild/FABLE_OWED_T20E.md`).
- Step design: `opus` at `high`.
- Model, effort and cost: `opus` at `high`.

The coordinator merged their findings into A to R below; the planning agent checked each against
the code before writing it. The plan grew from 6 to 7 steps (T20ES03 split into T20ES03a and
T20ES03b).

## Applied

| Id | Finding | Applied where | Reason (checked in the code) |
| --- | --- | --- | --- |
| A | MUST: tenant deletion and export forget `platform.portal_domains` | T20ES01: `delete.ts` before the tenants delete, `export.ts` `PLATFORM_TABLES`, a case in `export-delete.test.ts`; Owns, Done when, a grep in the gate | `delete.ts` deletes `tenant_domains`, `inbox_routes`, `oauth_states` by hand before `platform.tenants`; the new table references tenants without cascade |
| B | MUST: session-removal tests must use the default host and count rows | T20ES03a items 5-6, T20ES03b item 5, T20ES04 | the old token is also tried on A's default host; zero rows of that host for A; B's row with the same host string untouched |
| C | SHOULD: a portal session is read only on its own host | T20ES02 (independent review): `readPortalSession(db, token, host?)`, callers pass `sessionHostOf`; tenancy §6.4 amended with its `- CONTRACT` line; T20ES04 case | the third argument is optional, so T20A's `session.test.ts` (two-argument calls, lines 304-363) stays unchanged and protected |
| D | MUST: unavailable rule | T20ES03a item 1 | `refusalApplies()` (`packages/server/src/domain.ts`) or a token, with `HOSTING_PORTAL_PROJECT_ID` unset: `NOT_FOUND`; no fallback to `HOSTING_PROJECT_ID`; portal-project calls throw, so the job records nothing |
| E | job seams; `custom-domains-safety.test.ts` frozen for the step | T20ES03b item 2, Do not change, Done when, protect of T20ES01 to T20ES04 | the file exists and drives `domainRecheckJob` through `DomainJobOptions` |
| F | job asks `portal_domain_due` only for tenants with `portal.domains` | T20ES03b item 1 and its test; DECISIONS line asked | Q20.54 as written; replaces the plan's earlier "every tenant" choice |
| G | email texts name no missing page; the handler accepts only absent scope or `portal` | T20ES03b item 3 and test | there is no portal-domain page until the owner's mockups |
| H | reserved parents of any tenant's subdomain row | T20ES01 (SQL and test), T20ES04 | `domain_request` (0126) only compares with the caller's own subdomain row |
| I | T20ES04 may amend §3 rows with its own record line; conditional migration and K4 check | T20ES04 item 2, protect lets `docs/contracts` and the manifest change, gate check runs migrate x2, `test`, `split`, `kpi:k4 --gate` only when a migration besides 2002 changed | commands checked in `package.json` and `packages/db/src/migrate.ts` |
| J | split T20ES03 | T20ES03a (adapter, surface, procedures, removal on remove and activate, procedure and isolation tests, matrix, `.env.example`) and T20ES03b (job, expiry, 48 h, scope, emails, isolation-jobs, portal-rules test); checks moved; T20ES04/T20ES05 lists and `depends_on` updated | |
| K | the resolve-cache drop is per process | T20ES02, T20ES03a, T20ES06 (ARCHITECTURE word check `per process`, RUNBOOK, THREAT_MODEL) | the cache is a module `ttlCache` per process |
| L | client-functions chain and pg_temp probe take the six functions | T20ES01 (lines 338-446 and 493-990 named; CF-2 resolves a fixture portal name, CF-8 reads B's portal names) | |
| M | time budgets; deterministic concurrency test; verify-report check | every new test file ≤ 10 s; concurrency: uncommitted holder, blocked second, commit, `HOSTNAME_TAKEN`, 2 pairings × 3 rounds; gate checks read `.tmp/verify/vitest.json` | `tools/verify.mjs` writes that file with per-file `status`, `startTime`, `endTime` (as `tools/test/count.mjs` reads them); the check fails when a named file did not pass there or the five new files sum above 60 s; it replaces the gate's reruns of those files |
| N | builders do not run full verify | every build brief: narrow tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (phases exist in `tools/verify.mjs`); first Done-when item is "the gate's pnpm verify exits 0" | a verify timeout at the gate is rerun once by the orchestrator (owner rule, 18 December 2026); `verify_timeout_s` stays 1000 |
| O | cheapest gate checks first; no `kpi:k1:selftest` in T20ES04 | all steps: DECISIONS and report greps, then file greps, then the verify-report check, then KPIs | `check:selftest` stays in T20ES05 (the spec's acceptance list) |
| P | acceptance one suite per check, deploy-build, K3 worktree reused for K6, budget room named | T20ES05: `accept:run --only <id> --strict` per suite, cheap first, `test:e2e` last; `deploy-build.mjs --kpi`; `k3-compare.mjs --keep` then `tools/bundle/report.mjs` in its worktree (`$TMPDIR/k3-base-<8 chars>`, `baseDir` of k3-compare), output `2>&1 \| tail -40`; BLOCKED on attempt 2 only for an acceptance command; suites to lower named with their readings (S094 audit-usage 2.8 s, S098 print 1.0 s, S096 chat 2.7 s, S097 client-role 1.4 s, each at 120 s); the new suite timed twice | extras budget is 16,140 of 16,200 s |
| Q | documents step without verify | T20ES06: `skip_verify`, checks `node tools/verify.mjs --only check` and the ten test files that read ARCHITECTURE, HUMAN_TODO or RUNBOOK (found by grep); `depends_on` T20ES05; the Suites-table row shape `report.mjs --extras` needs; BLOCKED when another track's row would have to change | no test reads `docs/THREAT_MODEL.md` |
| R | rule numbers | "reuse before port" cited as rule 15 of `autobuild/RULES.md`; each build step's report has `Rule 14: no search (platform code); reused <...>`, grepped by the gate | |

## Rejected

| Finding | Reason |
| --- | --- |
| xhigh review on T20ES01 | owner rule: work meant for Fable runs on opus at high |
| T20ES02 on sonnet | resolution is tenant-isolation code (host parsing, cache, a frozen sign-in clause); stays opus |
| `max_attempts` 3 | the chain's default is 4 |
| raising `verify_timeout_s` | owner rule: never raise a limit; a timeout is rerun once at the gate |

## Validator warnings and the missing integrate step

`node autobuild/ab.mjs validate`: valid, 7 steps, no errors. Its warnings:

- **T20ES01, T20ES02 and T20ES03a briefs are over 140 lines.** They are long because each carries
  the code facts the critics asked to have written down: exact line numbers, the code's error codes
  instead of the design's, and test budgets. That saves the builder exploring turns. The work of each is one
  invariant set that should not be split: T20ES01 is one migration and its frozen clauses;
  T20ES02 is resolution plus the session read it makes necessary; T20ES03a is the surface and its
  procedures. T20ES03 was split where the seam was (finding J).
- **The last step is not kind `accept`.** Deliberate, as in T20A and TRST1: the documents step
  (T20ES06) writes the readings of the acceptance gate (T20ES05), so it comes after it.
- **No `integrate` step in a milestone of seven steps.** T20ES04 (harden) does the integrate work:
  it reads the whole track diff and every step review, runs K1 over everything, repairs the seams
  between T20ES01 to T20ES03b, and lists what is broken outside the track for the chain session.
  T20ES06 then brings `docs/ARCHITECTURE.md` in line with the code. A separate integrate step
  would read the same diff a third time.

## Owed

- Fable second looks of the independent reviews of T20ES01, T20ES02, T20ES03a, T20ES03b and
  T20ES04 (one line each in `autobuild/FABLE_OWED_T20E.md` after each review), and of this plan review
  (completeness and architecture critic, run on opus).
