# TS7BS09 · The region of a new tenant

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS08 done. First run
`ls packages/db/migrations/platform/3110_regions.sql packages/db/migrations/platform/3002_database_placement.sql packages/db/test/registry/placement.test.ts packages/db/test/registry/scratch.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

`provision_tenant` gives the tenant the region of the very signup it provisions, so TS6A's placement trigger puts a North American one into an accepting shared database of that region, or refuses with `NO_DATABASE` (Q31.41; design 2.16). A tenant made without a signup keeps its database's region.

**Not the trigger of the design.** A trigger on `platform.tenants` would have to guess the signup by its address, and two signups can wait for one address (`signup_create` refuses only for `paid` and `provisioned` ones). `provision_tenant` holds the row, locked, in `v_signup`. The design avoided re-creating it because tracks had replaced it from different bodies;
the newest body is in one file now (2004), no branch replaces it, TS6A leaves it alone and places tenants whatever it does, and a test below guards against a later replacement that loses the rule.

## Read

- packages/db/migrations/platform/2004_portal_domains_provision_merge.sql (whole; `git grep -l "function platform_api.provision_tenant" packages/db/migrations` must name no newer file: if it does, that body is the one to start from), 3002_database_placement.sql, 3110_regions.sql
- packages/db/test/registry/placement.test.ts lines 1 to 140, packages/db/test/registry/scratch.ts (`createScratch` answers a name and takes only prefixes `erp_ts6a_<word>_`), packages/db/test/regions/scratch.ts (`regionScratch()`, the helper to use here)
- docs/contracts/tenancy.md §3, row `provision_tenant`; docs/HOWTO.md "How to add a definer function" (rules 1, 2 and 5) and "How to change a frozen contract"

## Owns

- packages/db/migrations/platform/3111_provision_tenant_region.sql, packages/db/test/regions/placement.test.ts (new); docs/contracts/tenancy.md (that row), tools/contract-frozen.json, docs/DECISIONS.md
- packages/server/src/regions/offered.ts (TS7BS06; left out if that step was blocked)
- packages/server-admin/test/tenants/region.test.ts and packages/server/test/signup/region.test.ts, only where `na` is open: they register an accepting `na` database row in the scratch platform for the cases that expect `na` to be offered, and get one case each without it. The staff case that provisions into `na` moves to TS7BS12's provision.test.ts (there is a real second database); no other assertion changes

## Do not change

- `signup_insert` (last re-created on main in 0126), `domain_request` (2002), `tenants_place`, every existing migration, packages/*/test/contract/**

## Interfaces

`create or replace function platform_api.provision_tenant(…)`: the body of 2004 with one change: `v_region` is `v_signup.region` in place of the region of `main`. Everything else stays letter for letter, comments included: the lock on the signup, the lock on the hostname, the portal names, offers and trials, `security definer`, `set search_path = pg_catalog, platform, pg_temp`, the revoke and the grants by name.
So the rule of track T01A holds (numbered after 0126, in this part's block, F-02 closed, `pg_temp` last). `database_id` stays `main` as inserted; for `na` rule 1 of `tenants_place` does not match and rule 3 finds the database. A signup made before 3110 has `eu`, which is what `main` is.

- **A database's region is fixed.** The same file adds the trigger `databases_region_fixed before update of region on platform.databases`; its function (invoker, the same search path, `revoke all … from public`) raises `DATABASE_REGION_FIXED` when `new.region is distinct from old.region`. Nothing updates that column today, but only by habit, and TS7BS12 remembers it without expiry. A row registered in the wrong region is retired and registered under a new id.
- **Nobody pays for a region without a database.** `regionsOffered` also leaves out a region other than the control plane's when `databases_list()` names no `shared`, `active`, accepting database of it, or cannot be read, with one log line `regions.no_database` per process and region. `eu` never depends on it. So `signup.regions`, `signup.start` and `tenants.create` answer `region_closed` before a signup row exists; `NO_DATABASE` stays for the moment between the two, tested in SQL.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS09: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- The file you add may be edited only inside this step (by you and by its reviewer). After such an edit the local databases refuse
  (`MigrationChangedError`); rebuild them: `node -e "import('./tools/db/lib.mjs').then(({databases,psql})=>{for(const d of databases)psql('drop database if exists '+d+' with (force)')})"`,
  then `pnpm db:setup` and `pnpm db:migrate`. An already committed migration is never edited: a repair is a new file.
- The contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, then `pnpm contract:record`, then its
  line at the end of docs/DECISIONS.md, form `- CONTRACT <date> | file: … | sha256: … | clause: … | reason: … | review: autobuild/reports/TS7BS09.review.md`. Clause: §3, row `provision_tenant`: in the sentence on `database_id`, "and that database's region" becomes "and the signup's region (`platform.signups.region`), within which that trigger places the tenant; `NO_DATABASE` when no database there accepts it (S7)".

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test packages/db/test/regions/placement.test.ts`, on a scratch platform database: a `na` signup lands in an accepting shared `na` database with region `na`; two such databases: the emptier; none, a closed one (`accepts_new` false), a draining one: `NO_DATABASE`, the signup is unchanged and can be provisioned once a database was opened; `paid`, `trial` and staff signups; `eu` as before; no signup: the database's region;
  two waiting signups of one address and name in two regions: each call uses its own signup's region, and the second is `SUBDOMAIN_TAKEN`; `signup_set_region` beside a running `provision_tenant` waits and is refused; twice gives one tenant; and the body in the catalog reads `v_signup.region` (its message names 3111 and says that a newer `provision_tenant` must keep the line)
- the same file: an update of `platform.databases.region` is refused for the migrator and `erp_admin`, an update of other columns and one that sets the same region pass
- `signup.start` and `tenants.create` with `na` open and no accepting database (none, closed, draining): `region_closed`, no signup row, no user, one log line; with one: as before
- `pnpm test:contract packages/db/test/contract/platform-api.test.ts` passes unchanged; `pnpm test packages/db/test/security`, `pnpm test packages/server/test/security/F-02-branding-set.test.ts`, `pnpm test packages/db/test/registry/placement.test.ts`, `pnpm test packages/db/test/portal-domains.test.ts packages/db/test/platform` and `pnpm test packages/server-admin/test/tenants/region.test.ts packages/server/test/signup` pass
- `pnpm db:migrate` exits 0 twice in a row. (K4 is the gate's: do not run it. `pnpm kpi:k4` runs `pnpm rehearse:upgrade`, which holds back every migration `main` does not have, 3000 to 3112, and applies them under load. It is also the first run of that rehearsal since its proxy moved to tools/dev/forward.mjs in the review of TS7BS07: a failure of the proxy in the gate's log is repaired there, with a case in tools/rehearse/test/switch.test.ts)
- the §3 row with its record line; docs/DECISIONS.md: no trigger for the region, and why; the fixed region of a database

## Out of scope

What `provision` does after the insert (TS7BS12); opening a region (TS7BS11). Rule 14: nothing generic.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- `diff` the body with 2004's: only the region may differ. Try to make a tenant land in a region its signup did not choose: concurrent signups, a signup changed between payment and provisioning, a repeated run. List docs/contracts/tenancy.md by its full path.
