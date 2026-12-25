# Checks, suites, gates: facts for a track that adds ~10 screens (apps/admin, apps/client)
Repo: /home/user/System_infra. Read only; nothing was run. Paths are relative to the repo.

## 1. What the commands run
- `pnpm verify` = `tools/verify.mjs`: ensure (tools/db/ensure.mjs), then typecheck, `lint` (biome check .), `check`, `test` (vitest run). >=3 CPUs: tests beside a lane typecheck→lint→check (verify.mjs:47-50, verify-run.mjs:25-33). No browser.
- `pnpm check` = tools/checks/run.mjs over tools/checks/index.json (38 entries). `markers` builds apps/client (markers.mjs:~45); `deploy-build` builds both apps' functions and uses a scratch DB `erp_deploy_build_*` (deploy-build.mjs header).
- `pnpm test:e2e` = `playwright test --trace off` (all of e2e/ except pwa, perf; includes a11y, admin, extras). `pnpm test:a11y` = only e2e/a11y. (package.json)
- `pnpm accept:run [--extras] [--only ids] [--strict]` = tools/accept/run.mjs over tools/accept/suites.json.

### Checks a new screen/block/key/text/route/e2e can trip (tools/checks/*.mjs) — rule, list file
| check | rule | where an entry goes |
|---|---|---|
| literal-text | no JSX text / title, placeholder, aria-label, alt, label string literals in apps/*/src, packages/{ui,blocks,runtime,builder}/src; email keys used = defined (literal-text.mjs:1-28) | packages/i18n/locales/en.json (+ar-XB); emails: packages/server/src/emails/locales/en.json. No allow list |
| design-colors | no hex, colour functions, Tailwind palette classes, arbitrary colours in apps/*/src, packages/{ui,blocks,blocks-staff,runtime,builder}/src | tools/checks/design-colors-allow.json `{file,match,reason}`; unused entry fails |
| logical-css | no ml-/mr-/pl-/pr-/left-/right-/text-left/rounded-l…, marginLeft etc. in apps/**, packages/** | none |
| feature-keys | every tenant, staff, portal procedure and every block/print definition has `feature:` literal present in FEATURES | packages/config/src/features.ts |
| no-crm-code | words deal, contact, company, companies not in identifiers/strings of apps/**/src, packages/**/src | none (templates/crm only) |
| imports | dependency-cruiser; folder list `.dependency-cruiser.cjs`; apps/client may not import apps/worker, egress, einvoice, script-sandbox, ai-evals, regions, nor staff packages (blocks-staff, api-contract-admin, server-admin, apps/admin); apps/admin may import all but the server-only ones (.dependency-cruiser.cjs ~200-250); runtime/blocks/builder have explicit allow lists | .dependency-cruiser.cjs |
| layout | apps and packages exactly the listed ones (layout.mjs:6-60) | layout.mjs `expected` |
| markers | STAFF_ONLY:: marker never in apps/client/dist; staff packages export src/marker.ts | — |
| env-example | each process.env.X / import.meta.env.X in apps, packages is set in .env.example | .env.example |
| ai-catalogue | packages/server/src/ai/block-catalogue.json fresh after block type/settings schema/version/feature/slot/`builder.pages.block.<type>` label change | run `pnpm ai:catalogue` |
| settings-docs | docs/SETTINGS.md equals generated | `pnpm settings:docs` |
| quota-sites | procedures listed in QUOTA_SITES carry meta.quota | packages/api-contract/src/quota.ts |
| contract | no removed/narrowed input/output vs exports in contracts/ (30 days tenant/admin/portal; 365 public) | — |
| public-api | publicApi only scope tenant, no grant/lockExempt; packages/api-contract/openapi/v1.json = `pnpm api:openapi` | — |
| frozen | packages/*/test/contract/** and docs/contracts/*.md hash-locked | `pnpm contract:record` → record lines at end of docs/DECISIONS.md, with independent review |
| e2e-gate | under e2e/: no skip/fixme/fail/only/`retries`, no axe .exclude/.include/.disableRules/.withRules/.withTags/.options; configs retries 0, no grep; testIgnore exactly ['pwa/**','perf/**'] | tools/e2e-gate-allow.json `{file,test,form,reason,review}` (form skip/fixme/fail/axe) |
| record-tables / notify-only / egress-only / staff-jobs / no-eval / db-access / auth-imports / migrations / log-tables | record tables named only via tableOf; notifications only via notify(); no fetch outside egress in server code; staff.* jobs only in server-admin; no eval; DB access rules | egress-allow.json etc. |
| claude-md, pending --none, findings --report, selftest | CLAUDE.md shape; tools/contract-pending.json empty; findings; each check fails on its fixtures (tools/checks/fixtures) | — |
- Bundle size is NOT a `pnpm check` entry; it is K6 (`bundle:report` also fails if the formula parser is in the shell).

### Tests in `pnpm test` that walk new things
- packages/i18n/test/i18n.test.ts:19-57: namespace list fixed (:21-41); ar-XB.json must equal `pnpm i18n:test-language` output; placeholders kept.
- New tenant procedure: `meta.effect` (HOWTO 212-223; missing = `change`; packages/server/test/billing-stage/matrix.test.ts fails) and a valid call in packages/server/test/isolation-inputs/*.ts. K1 passes only with every tenant table, tenant+portal procedure and job covered (tools/kpi/k1.mjs header).
- New staff procedure: packages/server-admin/test/coverage.test.ts:1-5 (handler for every procedure, `admin.core` + a staff permission, support refused), staff-roles/matrix.test.ts walks the contract itself. Staff permission: HOWTO 760-765.

## 2. docs/HOWTO.md steps
- Add a block (5-9): "a folder under packages/blocks/src/blocks/<type>/, one line in packages/blocks/src/standard.ts, a feature key written as a string literal. Staff-only blocks go in packages/blocks-staff. Blocks get data only through the hooks of @erp/blocks." Details docs/BLOCKS.md.
- After adding/changing a block (11-16): `pnpm ai:catalogue`, commit block-catalogue.json.
- Add a feature key (76-80): "{ key, description } to FEATURES in packages/config/src/features.ts, then name the key from a block or procedure. A new key starts off."
- Add a page: no HOWTO section for an app screen/route (headings list: 41 report page, 54 CRM record type only). Client route list is documented at apps/client/src/router.tsx header.
- Catalog text: no own section; rules inside 82-89 (label in en.json, `pnpm i18n:test-language`), 760-765 step 3 (`admin` namespace, every locale), 1278-1286 step 4 (en.json and ar-XB.json).
- Set effect on a procedure: 212-223. Add a check: 283-291. Change frozen contract: 374-397.
- Skip/exclude a browser test (399-422): default repair; exception = entry in tools/e2e-gate-allow.json with independent review.
- Commands table 493-545; 547: "Browser suites share ports, the erp_e2e database and apps/client/dist: run them one at a time, never while pnpm dev:stack --target e2e runs."
- New e2e spec or a11y spec or new suite: no HOWTO section. Rules for specs: e2e/README.md (unique() names, no reliance on earlier rows, any test runs alone, sales2 only for role changes, 35 s waits for others' changes). accept:run --floor --raise: "A track that adds browser tests raises minPassed this way; no number is ever lowered" (HOWTO commands table).
- Test beside whole suite: 924-931. Keep verify under limit: 1056-1065 ("Never raise it").

## 3. Browser suites
- playwright.config.ts: testDir e2e, testIgnore pwa/** perf/**, one project `chromium`, workers 1, fullyParallel false, retries 0, list reporter, default per-test timeout 30 s (none set), baseURL http://acme.ws.localhost:3000; webServer `node tools/dev/stack.mjs --target e2e --no-seed`, url :3000/api/health, start timeout 120 s, no reuse. Some specs set test.setTimeout 120-240 s (e.g. e2e/members.spec.ts:65, e2e/admin/overrides.spec.ts:72).
- playwright.pwa.config.ts (e2e/pwa) and playwright.perf.config.ts (e2e/perf, 180 s): production preview build, start timeout 240 s.
- Split is by folder only, no shards: e2e/*.spec.ts, e2e/admin/, e2e/extras/, e2e/a11y/ (admin, client, calendar, connections, email-settings, org-units, role-apps, search, scan). a11y helper e2e/a11y/scan.ts (`scan(page, label)`, full AxeBuilder).
- tools/accept/suites.json: `test:e2e` timeout 2400 s, minPassed 190; `test:a11y` 600 s, minPassed 29; `test:pwa` 60; `kpi:k6` 220; `verify` 1000.
- Caps (tools/accept/run.mjs:22-23; tools/accept/test/accept.test.ts:174,187): core (non-extras) <= 12,600 s, with extras <= 16,200 s. Sum of current timeouts: core 12,585 s (15 s free), all 16,195 s (5 s free); 97 entries. A new suite entry or longer limit needs another limit lowered.
- Last readings (docs/acceptance/suites.json): test:e2e pass 2103.1 s, 190 passed (2026-12-22T23:32Z) = 297 s under its 2400 s; test:a11y pass 371.5 s, 29 passed. The verify entry there: fail, 1001.1 s (stopped at limit, 12-21).
- GitHub job `e2e` timeout-minutes 45 (.github/workflows/ci.yml:65-67), runs `pnpm test:e2e` with E2E_BROWSER=bundled.
- Adding tests to an existing folder: no new suite entry needed; test:e2e/test:a11y pick them up. minPassed is a floor (more tests pass it); it is raised with `node tools/accept/run.mjs --floor --raise` (run.mjs raiseFloor). The added run time counts against the same 2400 s / 600 s limit (and 45 min on GitHub). a11y tests count in both suites. A browser suite passes only with 0 failed/skipped/flaky/not run (run.mjs floorProblems).

## 4. Running one spec; concurrency
- One e2e spec: `pnpm test:e2e e2e/<file>.spec.ts` (or `node tools/e2e/run-existing.mjs <files>`, skips missing files). One a11y spec: `pnpm test:e2e e2e/a11y/<file>.spec.ts` (`pnpm test:a11y <file>` also passes the path as a filter).
- Every run: tools/e2e/reset.mjs frees ports (kills whatever listens), drops+creates erp_e2e, migrates, seeds, empties .tmp/inbox-e2e; then starts the stack. Start time: not recorded anywhere I looked; upper bound 120 s for the server (reset runs before that).
- Ports (tools/dev/lib.mjs PORTS): 3000 client, 3001 admin, 3100, 3101, 3102, 12111, 3120, 12112. Database erp_e2e. Two e2e/pwa/perf runs CANNOT run at once (the second kills the first's servers and drops its DB). Not from a second worktree either (same ports, same DB name).
- Vitest (vitest.config.ts:686-738): projects `node` (isolate false), `node-isolated`, `node-alone` (maxWorkers 1), `browser` (happy-dom; all non-node packages and apps/**). maxWorkers = CPUs-1 (:676-678; this box 4 CPUs → 3). Node side = db, jobs, records, permissions, config, api-contract*, server*, egress, knowledge, script-*, tools.
- One project: `pnpm test --project browser <path>`; one file: `pnpm test <path>`.
- Databases: .env.test → erp_test, erp_test_platform (+ multi/moved targets erp_multi_*); split → erp_test_platform/_tenant/_tenant_b; all shared, same names for every run and worktree. tools/db/global-setup.mjs migrates them, sets records layout and `logs` flag per run, prunes inbox/jobs.due/scratch queues older than 5-15 min; advisory locks cover only delete/prune/template (tools/db/lib.mjs:98). Two runs with different modes (test:legacy, test:logs-v2, split) change each other's flags. I found no statement that two vitest runs at once are supported.
- e2e beside vitest: different DB (erp_e2e vs erp_test) and ports; `pnpm check`/`kpi:k6`/`test:pwa` share apps/client/dist with each other.

## 5. KPIs (autobuild/kpi.json)
- K6 `pnpm kpi:k6` (tools/kpi/k6.mjs): `pnpm test:perf` (e2e/perf/navigation.spec.ts) then `pnpm bundle:report`. Targets: nav p95 <= 150 ms, shell <= 350 kB gzip. Last: nav 76.7 ms, shell 319.73 kB (30.3 kB free). Suite run 146.6 s.
- Shell = entry plus all static imports, JS+CSS (tools/bundle/report.mjs buildReport); dynamic imports are listed as lazy, not counted. Client only; admin is not measured.
- Client chunking: `pageChunk(() => import('./views/…'), m => m.X)` (apps/client/src/page-chunk.tsx; used in router.tsx for members, domain, groups, connections…) with the data loader in the same chunk and a `chunkPending(namespace,key)` pending view; other pages are static imports. builder is its own chunk via views/builder.tsx (vite.config.ts BUILDER_ENTRY). Some code is duplicated to keep the shell small (HOWTO 85-87).
- apps/admin/src/router.tsx: no dynamic import found (single bundle).
- Catalogs are fetched at run time (/locales/<lang>.json), not bundled.
- K1 `pnpm kpi:k1` (packages/server/test/isolation via test:contract): 0 leaks over >=40 cases; last 0, 2532 cases, tables 97/97, procedures 229/229, jobs 49/49; 235.4 s (limit 240).
- K2 `pnpm kpi:k2` (permission matrices): 100% of >=500; last 100%, 13015/13015; 88.6 s (limit 100).

## 6. Cheap step gates
- `node tools/verify.mjs --only <ensure|typecheck|lint|check|test>` (verify-run.mjs:14,28-42): runs ensure + that one phase; one --only per call. Every run empties .tmp/verify/.
- Recorded times on 4-CPU containers (docs/DECISIONS.md, reports): typecheck ~30-70 s (0.5 s with warm turbo cache, :3880), lint 3-8 s, check ~40-105 s; test/full verify 1,160-1,800 s recently (:5738, :7047, :7306), over the 1,000 s limit by time only.
- Rule in force (autobuild/COORDINATION.md:241-245): a build step's gate = its own checks + `--only typecheck`, `--only lint`, `--only check`, plus the builder's line `Verify: exit 0` from one full run; full verify stays in acceptance, closing and GitHub. GitHub `verify` and `e2e` green is the gate into main (:311).
- Narrow tests: `pnpm test <paths>`, `pnpm test:contract <paths>`, `node tools/test/count.mjs --slowest 20 .tmp/verify`.
