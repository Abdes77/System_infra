# TWS1S08b · The app apps/site: entry, build, health, local stack

## Outcome

The website server runs as a hosted app of its own, `apps/site`, built and checked like the portal's: it starts whatever is missing, says in `/api/health` what is wrong, and holds no key that does not belong there.

## Needs from TWS7 and TWS18

In the branch since S06: `doorState` (TWS18S01, done), `pnpm build:site-script` (TWS7S09, done). `FUNCTION_FILES` in tools/build/functions.mjs, the list of files a function gets beside its bundle, is **planned (TWS18S12), not built** when this was written: if the merge brought it, the script and fonts are one entry there; if not, add them beside `writePictureThread` in the same way and say in the report what TWS18S12 will find. Take nothing of the pictures away.

## Read

- autobuild/SPEC.md, Q45.106, Q45.112, "Decisions taken by default"; docs/HUMAN_TODO.md items 12.TWS1-1 and 12.TWS1-2
- apps/portal/** (whole: package.json, server/hosted.ts, server/index.ts, tsconfig.json, vercel.json); packages/server/src/sites/app.ts, routes.ts, assets.ts, register.ts; `setDbLimits` in packages/db/src/db-limits.ts (S03b)
- tools/build/functions.mjs, tools/build/test/functions.test.ts; tools/checks/deploy-build.mjs, deploy-config.mjs, layout.mjs and their fixtures; .dependency-cruiser.cjs (`folders`, `allowed['apps/portal']`, `portal-reaches-staff`); tools/dev/stack.mjs, tools/dev/lib.mjs (`PORTS`)
- the portal's health route in packages/server/src/portal/routes/index.ts; .env.example

## Owns

- apps/site/** (new), pnpm-lock.yaml; .dependency-cruiser.cjs; tools/build/functions.mjs and its test
- tools/checks/deploy-build.mjs, deploy-config.mjs, layout.mjs with their fixtures (the deployment check is named by the spec; layout.mjs fails for a folder it does not know)
- tools/dev/stack.mjs, tools/dev/lib.mjs, .env.example, .env.e2e; packages/server/src/sites/health.ts (new), index.ts
- packages/server/test/sites/health.test.ts (new), packages/server/test/sites/register.test.ts (the line `apps/site`); docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

1. **`apps/site/server/routes/index.ts`**: `export const routes: readonly SiteRoute[] = [...BASE_SITE_ROUTES];` with a comment: a track adds its routes here, one line for each, in the order of the path. **`server/index.ts`**: `setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2_000 })` before anything connects, `registerSites()`, `createSiteApp({ routes })`, `start(port)` as the portal's with `assertSafeDbRole('client')`; port 3103. **`server/hosted.ts`** as the portal's.
2. **It starts whatever is missing.** The portal's entry ends the process when its domain is wrong; this one does not: without `SITES_DOMAIN`, or with an unfit one, every address answers 503 and health says why. An unsafe database role is the one reason to refuse (docs/contracts/tenancy.md 4.3).
3. **`GET /api/health`** is answered on every host before the order (a page of a site at exactly that address cannot be shown; said in the report). 200 `{ ok: true }` or 503 with `problems`: `sites_domain_missing|invalid`, `foreign_key:<NAME>` for a variable that has no business here, `database`. `door` (`doorState()`) and `assets` are told and do not make it 503. No value is ever shown.
4. **Foreign keys.** The app needs the database addresses, the object store, `SITES_SIGNING_KEY`, later `VISITOR_TOKEN_KEY`. A list in health.ts names every secret variable of .env.example as allowed or refused: refused are those of payments, models, connectors, the sign-in, staff, mail, hosting and `WITHDRAW_LINK_KEY`. A test reads .env.example and fails for a variable with `KEY`, `SECRET`, `TOKEN` or `PASSWORD` in its name that the list does not hold. Local stacks and tests set such variables for other processes, so stack.mjs starts this app without them.
5. **vercel.json**: as the portal's (region `fra1`, `git.deploymentEnabled.main` false, the exact buildCommand), but **every** path goes to `/api/index`, there is no `index.html` and no header rule: the server sets each header itself, and two sets would contradict each other. No cron. deploy-config.mjs gets a branch for `site` that asks for exactly this, with a fixture for each refusal; the rules of the other three apps stay as they are.
6. **functions.mjs** puts `site/site.js` and `site/fonts/*` beside the bundle of an app whose bundle holds packages/server/src/sites/assets.ts, building the script first. **deploy-build.mjs**: the app starts from a bare folder without node_modules, health is 200 with `SITES_DOMAIN` and 503 with a foreign key, an unknown host is 404 on a page and on the cron address, style and script of a seeded site are there; its bundle holds nothing of `packages/server/src/(auth|billing|procedures)/` nor the sign-in library.
7. **.dependency-cruiser.cjs**: `apps/site` may import `@erp/db`, `@erp/server`, `@erp/site`; a rule `site-reaches-staff` as the portal's; `apps/client` still reaches nothing of `@erp/site` (0 bytes more at first load, KWS7).
8. **Local stack**: `PORTS.siteApp = 3103`, `SITES_DOMAIN=sites.localhost:3103`, `SITES_RISK_CHECK=stand-in` and a local `SITES_SIGNING_KEY`, waited for like the portal's API. .env.example explains `SITES_DOMAIN` and says that this project holds no other key.

## Done when

- `pnpm test packages/server/test/sites/health.test.ts packages/server/test/sites/register.test.ts tools/build/test/functions.test.ts tools/build/test/picture-worker.test.ts` passes; the register test starts `apps/site` as its third process and all three print the same keys.
- `node tools/verify.mjs --only check` passes (`deploy-build`, `deploy-config`, `layout`, `imports` among it), and `pnpm check:selftest` with the new fixtures.
- `pnpm dev:stack` started once: a site made by the store functions answers at `http://<name>.sites.localhost:3103/`; everything stopped again; the report shows the request and its headers.
- `node tools/verify.mjs --only typecheck`, `--only lint` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the health answer turns 503 for a foreign key, the process starts all the same: nothing a track adds may stop a hosted app.
- `tools/checks/layout.mjs` gets the folder `apps/site`: the check fails for an app it does not know.
- health answers on every host, before the order.

## For the reviewer

You did not see the work and try to break it. Start the built function in an empty folder with nothing set, with a wrong role, with a payment key. Does anything of the member API or the sign-in end up in the bundle? Did a rule of the three other apps get weaker in one of the checks? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts 12 to 30 minutes, so in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08b.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08b.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08b.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08b: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

A deployment, DNS, the hosting project itself (docs/HUMAN_TODO.md), the browser test (S10).
