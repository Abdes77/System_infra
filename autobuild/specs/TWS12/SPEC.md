# Spec of track TWS12: the staff side of sites

Part 45 (`docs/design/part-45.md`, sections 11, 13). The owner's staff see all sites, stop one or all at once, and get reports about bad ones. Watching itself needs no person.

Step ids are `TWS12S01` and so on; requirement ids `Q45.<n>`. Migrations 4565 to 4569. Feature key `sites.core`. Branch `claude/final-build-tws12`.
Needs: TWS1 and TWS18 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- Staff code only in `packages/server-admin`, `packages/api-contract-admin`, `packages/blocks-staff`, `apps/admin`. Staff permissions by role as the fleet pages do (`packages/server-admin/src/fleet/`).
- `stopSite` (TWS1), `platform.site_switch`, `platform_api.site_switch()`. Staff access to a tenant's data is recorded and the tenant's admins are told.
- No SQL joins platform and tenant schemas: the list comes from platform tables (`site_domains`, `site_states` of Q45.1208); details are read per tenant.

The door of every public endpoint (`packages/server/src/sites/door/`, TWS18):

```ts
export interface DoorRule { name: string; perAddress: WindowRule; perSite: WindowRule; proofAfter: number; usedBy: 'door' | 'caller' }
export interface Ticket { id: string; command: string; door: string; versionId: string; pageKey: string; sectionId: string }   // id: new for every ticket; command: the command id of what is sent, the ticket's own id, or that of the used ticket it replaces; door: the one DoorRule.name it opens
export function openDoor(request: Request, site: SiteRef, rule: DoorRule): Promise<
  | { ok: true; body: FormValues; ticket: Ticket; suspect: boolean }
  | { ok: false; status: 400 | 403 | 413 | 429; code: string; challenge?: ProofChallenge }
  | { ok: false; status: 200; code: 'confirm'; ticket: string }>;       // no script: show what was typed with a fresh ticket
```

Pages are kept and shared, so a ticket is **never** in a page: the script fetches one from `GET /_s/ticket?for=<rule name>` (`no-store`) when a field is first touched.
Every ticket works once. `usedBy: 'door'` (the default for every endpoint): the door notes its id last of all and answers a second sending with `confirm` and a fresh ticket. `usedBy: 'caller'` only where the
caller writes a row whose command id is `ticket.command` in its own change (form, booking, order): the second sending then gets the first answer.
Counting strangers: `countDoor(key, rule)` of the same folder, never `countRequest`, whose rows lie in the table of the sign-in.

## Rules that hold for every step

- The tenant comes from the host, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`;
  ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a Drizzle definition, a row factory, its line in
  `client-role.extras.json`, and the restore kind of design section 4. The app's role gets every right on a new table by default: what it
  must not do is refused by a trigger (pattern: `tenant_fn.records_legacy_guard`, `0250`), because `docs/contracts/tenancy.md` 1.5 forbids the
  app's role any call into `tenant_fn` and any grant on single columns. `apps/site` runs with the role `client`, like `apps/portal`. Migrations are additive and use this track's numbers only.
- **What a stranger causes leaves only ids and codes in the audit row and in the event**: never an answer, a name, an e-mail address, a phone number, a landing or
  referring address, a visitor's id or a token. Audit rows cannot be deleted (`docs/contracts/tenancy.md` 5.3) and are kept seven years, so what stands there cannot be erased.
- Jobs: `defineJob`, `enqueueJob(tx, job, payload)` inside the change that causes them, `ctx.idempotencyKey`. A job may be
  killed at any point and may run twice.
- Built-in text comes from the catalog; a missing environment variable switches the feature off and says so, it never stops an app.
- A list several tracks add to (parts, routes, features, jobs, tables, AI tasks) gets one line, in the order of the key.
- `packages/config/src/features.ts`: new keys start off. An API procedure names its feature key.
- The gates are those of `autobuild/COORDINATION.md` section 7; each builder report carries `Verify: exit 0`.
- Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.1208 A platform row a site.** State and flag are the tenant's rows, the list is the platform's, and no SQL may join the two. So 4566 `platform.site_states`: `site_id` primary key, `tenant_id`, `status`, `flagged`, `live_at`, `changed_at`, written through `platform_api.site_state_put` by a job on `site.state.changed` (TWS1), which reads the tenant's rows as they are then, so late and doubled events end right;
  a nightly job compares and repairs. It is a copy for the list only: whether a site is shown is never read from it.
- **Q45.1201 Overview.** `staff.sites.list` (by tenant, state, flag, from `site_states` and `site_domains`; pages of 50) and `staff.sites.get`: addresses, state, last yes, sums of the last 30 days; never a visitor, an entry or an order.
- **Q45.1202 Stopping.** `staff.sites.stop({ siteId, code })`, `allow`: with a reason, an audit row in the tenant and a notice to its admins; a stopped site cannot be put online by the tenant.
- **Q45.1203 The switch for all.** `staff.sites.switch({ on, reason })`, a permission of its own.
- **Q45.1204 A look before going online.** `siteRisk(doc)`, in code: words and questions that ask for codes, sign-in or bank details, names of protected brands (banks, authorities, large services; a list as data), addresses that look like them, links to hosts on the list of bad ones. It runs when a version is saved (`setRiskCheck`, TWS1), so that the trigger, the go-live path, the private link and the picker of tests all respect it; without it no site can go live (Q45.104).
  **A nightly job** looks again at every live version and every version in a test, spread over the night, with the lists of that day, and writes a new row of `site_flags` if something is found. A live site flagged that way stays online and staff are told at once: a changed list must not take an honest company off the web by itself; one press stops it. A challenger in a test is not shown any more. A flagged version waits (`site_waits_for_staff`) until `staff.sites.clear` adds `staff_cleared` (as `erp_admin`, which the trigger of TWS1 asks for), and staff are told; everything else goes online at the
  tenant's yes without anybody.
- **Q45.1205 Reports.** "Report this site" in the footer of every site → `/_s/report` through the door → platform 4565 `platform.site_reports` (`id`, `command_id` unique, `tenant_id`, `site_id`, `page`, `reason`, `text`, `state`); three reports from different addresses in a day raise an alarm. The reporter's e-mail is optional and deleted after 90 days.
- **Q45.1206 Watching.** The rate of errors, slow pages, robots refused and failed entries per site goes to the existing monitoring; an alarm for all, not per tenant.
- **Q45.1209 The owner's own website on the main domain.** `docs/REQUIREMENTS.md` section 3 puts "the website" there, and every surface refuses a name at or under `appDomain()` (`custom-domains.ts`). `staff.sites.giveMainDomain({ siteId, on })` (a permission of its own, a fresh sign-in, an audit row) gives **exactly** `appDomain()` and `www.` before it, nothing else under it, to one site of the tenant with the entitlement
  `staff` (tenant one), through `platform_api.site_domain_give_main`, which `erp_admin` alone may call and which checks the tenant itself. `reserved()` of the three surfaces stays as it is, so no tenant can ask for these names. The site still needs its yes. The app (`app.`) and the staff console (`admin.`) share the registrable domain, so this is the one exception to D1: a test of S02 proves that neither sets a cookie for the whole domain and that nothing of this site reaches them.
- **Q45.1207 Making a site for a tenant** (tier 3): `staff.sites.build` starts the automation if it is in `main`; staff can propose, never say yes.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS23 staff | from a stop to the last page at most 90 s, one site and all, behind the stand-in cache of KWS6; list of 10,000 sites p95 at most 300 ms | `node tools/kpi/sites.mjs --only KWS23 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Tenants: a stopped site shows its reason to the admins. Visitors: a link "Report this site".

## Independent review

**Fable, high** (staff permissions): what staff see of tenants, who may use the switch, a report as a way to write into the platform, a stopped site coming back, the main domain given to another tenant or another name under it.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server-admin/src/sites/**`, `packages/api-contract-admin/src/contract/sites.ts`, `packages/server/src/sites/risk.ts` with its lists, `apps/site/server/routes/report.ts`, migrations 4565 to 4569, `tools/kpi/sites/kws23.mjs`. The files of TWS1 are not changed.

## Out of scope

Screens (mock-ups), tests (part 43), the automation's versions (part 44).

## Decisions taken by default

- A flagged site waits for staff although "our staff nothing" holds for watching automations: a false bank page harms strangers at once. Only flagged ones wait.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWS12S01 | Overview | build | 4566, its job, list, details | sonnet, medium | opus, high | Q45.1201, Q45.1208 |
| TWS12S02 | Stopping, the switch, the main domain | build | permissions, notices, `site_domain_give_main` | opus, high | opus, high | Q45.1202, Q45.1203, Q45.1209 |
| TWS12S03 | The look before going online | build | `siteRisk`, lists, 100 good and 50 bad sites | opus, high | opus, high | Q45.1204 |
| TWS12S04 | Reports | build | route, table, alarm | sonnet, medium | opus, high | Q45.1205 |
| TWS12S05 | Watching; sites for tenants | build | measures, `staff.sites.build` | sonnet, medium | opus, high | Q45.1206, Q45.1207 |
| TWS12S06 | Measuring and independent review | review | KWS23; findings repaired | opus, high | fable, high | all |
| TWS12S07 | Acceptance | accept | documents, runbook "a bad site", 12.TWS12-1 | sonnet, medium | opus, high | all |
