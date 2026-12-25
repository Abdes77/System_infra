# TADIS04a · Platform side: a route that was lost, all leads off

- Mark: after TADS. Requirements: Q41.1604, Q41.1602, Q41.1643. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1604 Q41.1602 Q41.1643`

## Outcome

A tenant that lost a Page and gets it back begins a new hold and never sees what came in between; the server can ask since when
it holds a route; and leads can be switched off for a platform in one row.

## Read

- autobuild/SPEC.md: Q41.1604, Q41.1622, Q41.1641, Q41.1643
- the migrations of TADS for routes, due, alarms and platforms (`packages/db/migrations/platform/411*.sql`) and their methods in
  `packages/db/src/platform-api.ts`; `packages/db/src/ads-lists.ts`
- docs/HOWTO.md: "How to add a definer function"; `packages/db/migrations/platform/0913_email_tenant_info_resumed.sql` (a
  function replaced with a changed signature)
- `packages/server/test/advertising/leads/attacks/moves.json`

## Owns

- `packages/db/migrations/platform/4153_ads_leads.sql`
- `packages/db/migrations/tenant/4152_ads_settings_writer.sql`
- `packages/db/test/ads-*.test.ts`
- `packages/server/test/advertising/leads/routes-lost.test.ts`
- `tools/contract-frozen.json`
- `packages/db/src/contract.ts`
- `packages/db/src/platform-api.ts`
- `packages/db/src/ads-lists.ts`
- `packages/db/src/schema/platform.ts`
- `packages/db/test/client-role.extras.json`
- `packages/server/test/isolation-inputs/platform-api.ts`
- `packages/server/test/isolation/platform-api.test.ts`
- `packages/server/test/isolation/client-functions.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- **Only what is missing is added.** TADS plans `held_since`, `released_at`, the kinds `hook` and `leads` and `ads_routes_of`
  itself (TADIS01 says what is there). What this step surely adds: column `lost boolean`; `ads_route_remove` gets a last
  argument `p_lost` (default false); `ads_route_put` begins a **new hold** (`held_since` = the time given) after `lost`, **also
  for the same tenant**, and keeps `held_since` when the same tenant gave the route back itself and nobody else took it since;
  `ads_route_since(platform, kind, external_id, tenant_id)` → `held_since` only when **this** tenant holds the route now, else
  null; `ads_platforms.leads_off_at` and `ads_leads_off(platform)`, the row `all` counted in.
- `lost` also sets `released_at`: another tenant can take the route 2 minutes later, never before.
- `ads_due_tenants` accepts a limit up to 1,000 (TADIS04b asks for 600; TADS allows 200). The alarm code `scope_lost`. **Every
  closed list this file rewrites is taken from the newest migration in `main` and extended**, and a test names every value of
  every track: TADM's `4122`, TADP's `4132` and TADA's `4142` rewrite some of them too, and on a fresh database this file runs
  after them.
- tenant `4152` adds `updated_by uuid` to the settings table when TADS did not make it (`bindByKeys` writes it); if it is there, no
  file and a DECISIONS line.
- Time is an argument, from the clock of TADS; no decision uses the database's clock. No new table names a tenant.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- `pg_ctlcluster 16 main start`; `pnpm db:migrate` and `pnpm db:migrate --target test`. An applied migration refuses a changed
  file: until this track is merged a mistake in one of **our own** files (4150 to 4153) is corrected in the file, then the local
  databases are made anew (drop those of `tools/db/lib.mjs`, `pnpm db:setup`, both migrate commands). **No other agent works
  beside this step.**
- A choice of yours: one line `- TADIS04a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `ads-lead-platform.test.ts`: 50 real connections at once on one route: one gets it; each rule of Q41.1604 for the same and for
  another tenant, both sides of the 2 minutes and of the release; old calls without the new argument still work
- the attack cases of this step
- a value of a closed list that another track added is still accepted
- these pass: `pnpm test packages/db/test/ads-lead-platform.test.ts packages/server/test/advertising/leads/routes-lost.test.ts
  packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts`, `pnpm
  db:migrate`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS04a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS04a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS04a.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS04a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS04a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Who calls `p_lost` (TADIS09a), the tool and the key (TADIS04b).

## Review

Find an order of put, remove, lost and put by two tenants after which `ads_route_since` answers an instant at which somebody
else held the Page. The Fable review of TADIS10c reads platform `4153` again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.

## What TADS answered (chain session, 22 December 2026, 23:16 UTC)

TADS builds these itself; check each in the merged code and build only what is missing: `ads_due_tenants` up to 1,000
(its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
`4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
`tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
