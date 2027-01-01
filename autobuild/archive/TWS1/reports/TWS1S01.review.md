No changes needed.

Independent review of TWS1S01, 23 December 2026. The reviewer did not see the work being made. Reviewed: `git diff 5ea34bf39 b5b3ece3b`, the conflict resolutions of `419a5858e`, and the code as it stands at `cd3c79945`. Nothing was changed outside this report, so no full `pnpm verify` was run here (the brief's rule); the builder's report carries the green one.

## Changed frozen files

- `docs/contracts/tenancy.md` (section 3): this step's. Eight new lines; the lines of `provision_tenant` and `portal_domain_request` and the paragraph after the table (which also covers `domain_request`) say that websites count. The text agrees with migrations 4500 and 4501. The merge with main (clause 1.4, `tenant.country_pack_entities`) keeps both sides; its record line is in docs/DECISIONS.md and the hash in `tools/contract-frozen.json` is that of the file.
- `packages/db/test/contract/sql-isolation.test.ts`: in the range of the prompt, but not this step's. It came with the merge `edd62490e` and has its own review, `autobuild/reports/sqlisolationslices.review.md`. Its diff was read here: every seeded table is still run in all four contexts as both roles, and a case proves it.

## What was checked

- **The three re-created functions.** The bodies were compared by `diff` with their newest predecessors (`domain_request` and `portal_domain_request` of 2002, `provision_tenant` of 2004; no later migration re-creates them). The only differences: the check on `platform.site_domains`, one comment, `create or replace`. Grants are the same.
- **One name at the same time.** Read: all four functions that make a name take the same lock before they read a domain table, and the order of locks (hostname, then tenant row) has no circle. Tried with a throwaway test, since removed: 60 rounds of eight calls at once for one name (`provision_tenant`, a request on each surface, a free address, an activation, a check and a deactivation of the website's name; half the rounds began with the name held). At most one row was left each time; the only refusals were `HOSTNAME_TAKEN`, `SUBDOMAIN_TAKEN` and `DOMAIN_NOT_FOUND`, with no deadlock and no raw key error.
- **A name let go and taken by another tenant in between.** Every change is keyed by tenant and hostname; the first tenant's late activation answers `DOMAIN_NOT_FOUND`. The step's own test covers it.
- **The new functions** against the brief: results, errors and their order, limits, `site_host` for a pending, unknown and closed case, `site_switch()` without a row, rights, `search_path`, qualified types. A tenant's id with another tenant's name or site id changes nothing.
- **TypeScript side, feature keys** (off, in no plan, left out of both test plans), **export, deletion, restore list, isolation inputs, world and fingerprint.** Test-tenant pruning reads its tables from the catalog, so it needs no line.
- **The step's tests**: they assert results and stored rows, and nothing is mocked.

## Commands run

- The first and the fourth "Done when" command together: 26 files, 412 tests passed.
- The second and the third together: 19 files, 2325 tests passed.
- `node tools/verify.mjs --only check`: ok. `pnpm db:migrate` twice: 0 files applied both times.
- Not run here: typecheck, lint and the full verify.

## For later steps (no fault of this one)

- The builder's four deviations on `site_domain_request` and `noteHostChange` are sound and recorded in docs/DECISIONS.md or the step report.
- SQL trusts the caller with the hostname of a `subdomain`, which is active at once, and does not know `SITES_DOMAIN`. TWS1S04 must build that name itself, never take it whole from a request, and refuse names at or under `SITES_DOMAIN` on all three surfaces; its brief says the latter (point 4).
- `docs/THREAT_MODEL.md` and `docs/ARCHITECTURE.md` do not name the new functions yet; TWS1S13b owns both.
- `tools/domains/backfill.ts` still writes workspace names without the lock, as before this step.
