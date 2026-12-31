# Spec of track TWS12: the staff side of sites

Part 45 (`docs/design/part-45.md`, sections 11, 13). The owner's staff see all sites, stop one or all at once, and get reports about bad ones. Watching itself needs no person.

Step ids are `TWS12S01` and so on; requirement ids `Q45.<n>`. Migrations 4565 to 4569. Feature key `sites.core`. Branch `claude/final-build-tws12`.
Needs: TWS18 in `main`; TWS1 as far as its reviewed commit 213ab6694f, on which the branch stands (its measuring, hardening and documents follow on its own branch). This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named
sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Corrected while planning (31 December 2026)

The text below is changed accordingly; what was wrong, and why:

1. **Screens are built** (docs/REQUIREMENTS.md section 23, rules 16 and 17 of `autobuild/RULES.md`; section 16 of the design is overruled): steps S09 and S10, coded pages of the shared staff parts. `docs/design/part-60.md` section 11 has no row for TWS12; its rule R-B is followed, because the blocks over staff views (TBLK2 to TBLK6, TBLK11) are not in `main`. No row in `autobuild/UI_DEFERRED.md`.
2. **A website is named by tenant and site**: the key of `site_states` is `(tenant_id, site_id)`, and every staff procedure takes both ids. Two tenants may have a site of the same id (4500 says so); a key of the site alone would let one stand in the way of the other.
3. **The look and its limit** (board orders 1281 and 1287) are settled in Q45.1204, and built (S05) before the check is set (S06a). The limit counts in the door's shared table: `takeHourlySlot` counts in one process only.
4. **Ending a stop and seeing a flagged version** were missing: `staff.sites.endStop` and `staff.sites.look`. TWS1 has no function that ends a stop or clears a flag.
5. **Frozen clauses do change**: each new function of `platform_api` needs its line in `docs/contracts/tenancy.md` section 3, and 1.7 names the one that `erp_admin` alone may call.
6. **Paths**: the staff contract is `packages/api-contract-admin/src/contract.ts` with one file a subject beside it; there is no folder `contract/` in that package. New routes of the site app are lines in `apps/site/server/routes/index.ts`.
7. **Small seams in TWS1's files**: `store.ts` (a `ValidationError` of the check goes through `look`; `stopSite` gets the member `events`, because `site.state.changed` does not say that a site was stopped), `pages.ts` and `preview-pages.ts` (the link in the footer, one line each: language and version are known only there), `register.ts` (the check is set), `apps/site/server/index.ts` (the wrapper that counts); in lists that are shared: `sites/index.ts`, `door/rules.ts`, `routes/index.ts`; and of TWS7 the export of `siteText`.
8. **More steps than the outline**, by `autobuild/PLANNING.md` section 5: overview, stopping, main domain, look, night, clearing, the public report and its staff side are apart, because each has another risk; the merge of `main` has a step of its own (S14b). Steps across packages or on the database are on Opus (COORDINATION section 13). The one review on Fable is S14's, the required independent review, over all code of permission, isolation and guards.
9. **Gates** follow board orders 1031, 1214 and 1263, not "each builder report carries `Verify: exit 0`": one run for each step, on the reviewed code, tied to a hash of it (`autobuild/handoff/TWS12/gate.mjs`).
10. The test about cookies on the main domain belongs to the step of the main domain (S04).
11. **What can come online later was not looked at**: the spec's nightly look took live versions and tests only. `back`, `resume` and the end of a stop bring back a version that no list of today has seen; so the version before the live one and the sites that are paused or stopped are looked at too, and the end of a stop looks first (Q45.1204).
12. **Private links can be reported**, and an open report is deleted after 24 months like one that is done; the spec named neither (Q45.1205).

## Where the track starts

- Staff code only in `packages/server-admin`, `packages/api-contract-admin`, `packages/blocks-staff`, `apps/admin`. Staff permissions by role as the fleet pages do (`packages/server-admin/src/fleet/`).
- `stopSite`, `flagVersion`, `setRiskCheck` (TWS1), `platform.site_switch`, `platform_api.site_switch()`. Staff access to a tenant's data is recorded and the tenant's admins are told.
- The staff console has shared parts for its pages (`apps/admin/src/views/page-parts.tsx`, `views/care/`), no blocks over staff views.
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
- The gate of a build step: its own checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and the report's first line `STATUS: DONE`. **After the review**, on exactly the reviewed code: `Package tests: exit 0` (all tests of the packages touched and of those that use them or read their files; the list is made by a script) or, at every third step, after the merge, at the acceptance and at the closing, `Verify: exit 0` (a whole `pnpm verify`) in its place. The run is kept with a hash of the code; `gate.mjs evidence` asks for it. GitHub's whole run counts as it only after `main` is merged: before that the branch conflicts with `main` and GitHub starts none.
- Closing: `pnpm verify`, the browser suites (GitHub's jobs), the KPIs below, K1 and K2, on the branch with the current `main` merged in.

## Requirements

- **Q45.1208 A platform row a site.** State and flag are the tenant's rows, the list is the platform's, and no SQL may join the two. So 4566 `platform.site_states`: primary key `(tenant_id, site_id)`, `status`, `stopped_code`, `flagged`, `live_at`, `changed_at`, `read_at` (of two readings the later one counts: `statement_timestamp()` before the rows are read, never the start of the transaction), written through `platform_api.site_state_put` by a job on `site.state.changed` and `site.version.saved` (TWS1), which reads the tenant's rows as they are then, so late and doubled events end right;
  a nightly job compares and repairs. It is a copy for the list only: whether a site is shown is never read from it. It also holds how far the nightly look of a site has come, and is not in the export a customer gets.
- **Q45.1201 Overview.** `staff.sites.list` (by tenant, state, flag, from `site_states` and `site_domains`; pages of 50) and `staff.sites.get({ tenantId, siteId })`: addresses, state, last yes, sums of the last 30 days (outcomes; visits once TWS3 is in `main`); never a visitor, an entry or an order.
- **Q45.1202 Stopping.** `staff.sites.stop({ tenantId, siteId, code, reason })`: with one of seven reasons, an audit row in the tenant and a notice to its admins; a stopped site cannot be put online by the tenant. `staff.sites.endStop` makes it `paused` (or `new`); it is the tenant that puts it online again, never staff. A stop and its end have events of their own (`site.stopped`, `site.stop_ended`), whose id is the key of the notice; it goes as service mail in every stage of the bill, also to a restricted or shut company.
- **Q45.1203 The switch for all.** `staff.sites.switch({ on, expected, reason })`, a permission of its own. One value for all companies: a row of the platform, not a setting of the registry, which holds values of a plan or a company.
- **Q45.1204 A look before going online.** `siteRisk(doc)`, in code: words and questions that ask for codes, sign-in or bank details, names of protected brands (banks, authorities, large services; a list as data), addresses that look like them, links to hosts on the list of bad ones. It runs when a version is saved (`setRiskCheck`, TWS1), so that the trigger, the go-live path, the private link and the picker of tests all respect it; without it no site can go live (Q45.104).
  **A nightly job** looks again at the live and the previous version of every site, paused and stopped ones too, and at every version in a test, with the lists of that day, and writes a new row of `site_flags` if something is found. A live site flagged that way stays online and staff are told at once: a changed list must not take an honest company off the web by itself; one press stops it. A challenger in a test is not shown any more. A look that throws is caught for that version, counted, told to staff and tried again the next night. The end of a stop looks at the live version first. A flagged version waits (`site_waits_for_staff`) until `staff.sites.clear` adds `staff_cleared` (as `erp_admin`, which the trigger of TWS1 asks for); everything else goes online at the
  tenant's yes without anybody. `staff.sites.look` shows staff what was found, as text and never as a page; `clear` names the newest flag that was seen, and writes `site.state.changed` too, so that the platform row is right at once. **A code names the finding** (its kind and a short hash of the entry or host that matched): what was cleared is not flagged again, a new bad host or look-alike in the same version is.
  **The look and its limit.** It is asked by `saveVersion` (every save), by `lookAgain` (every yes for `go_live`, before the 30 of an hour are counted, also for a yes that then writes nothing), by the end of a stop and by the nightly job. What is registered with `setRiskCheck` is `lookWithin` (`risk-look.ts`), which holds for every caller of the first two: a result kept in the process for each content, own names and version of the lists; at most 60 looks an hour for a site for documents that are not saved yet and 60 for saved ones, **counted before the look in the table every process shares** (`countDoor`); a counter that does not answer refuses. The look itself has no input or output, takes documents of at most 400,000 bytes and at most 100 ms. Staff and the nightly job take nobody's place.
- **Q45.1205 Reports.** "Report this site" in the footer of every site → `/_s/report` through the door → platform 4565 `platform.site_reports` (`id`, `command_id` unique, `tenant_id`, `site_id`, `version_id`, `private`, `page`, `reason`, `text`, `email`, `suspect`, `new_sender`, `state`; no address of the sender and no hash of one); three reports from different addresses in a day raise an alarm. The reporter's e-mail is optional and deleted after 90 days, every report after 24 months. A version behind a private link can be reported too, by its id and never by its token, also while the site is new or paused; a stopped site answers the plain 404. No report is in the export a customer gets.
- **Q45.1206 Watching.** The rate of errors, slow pages, robots refused and failed entries per site goes to the existing monitoring: counts by site and hour (4568 `platform.site_measures`, 72 hours) read by rules of the fleet's alerts: errors and slow pages, refused robots, failed entries (with stand-in rows until TWS8), each an alarm for all, not per tenant.
- **Q45.1209 The owner's own website on the main domain.** `docs/REQUIREMENTS.md` section 3 puts "the website" there, and every surface refuses a name at or under `appDomain()` (`custom-domains.ts`). `staff.sites.giveMainDomain({ tenantId, siteId, on, reason })` (a permission of its own, a fresh sign-in, an audit row) gives **exactly** `appDomain()` and `www.` before it, nothing else under it, to one site of the tenant with the entitlement
  `staff` (tenant one; refused while more than one active tenant has it, and a critical alert stands when the holder has lost it), through `platform_api.site_domain_give_main`, which `erp_admin` alone may call and which checks the tenant itself. `reserved()` of the three surfaces stays as it is, so no tenant can ask for these names. The site still needs its yes. The app (`app.`) and the staff console (`admin.`) share the registrable domain, so this is the one exception to D1: a test of S04 proves that neither sets a cookie for the whole domain and that nothing of this site reaches them.
- **Q45.1207 Making a site for a tenant** (tier 3): `staff.sites.build` starts the automation if it is in `main`; staff can propose, never say yes. TWS4 and TWS14 are not in `main`: until TWS4 sets the builder (`setSiteBuilder`) the answer is `automation_missing`.
- **Permissions**: `sites.read` (also `support`), `sites.manage`, `sites.switch`, `sites.mainDomain` (the owner's role; roles are data, so the owner can give them to others).

## Screens

| Screen | Made of |
| --- | --- |
| `/sites`: the list, the switch for all, and the part *Reports* | coded from `StaffPage`, `PageState`, `TableBox`, `ConfirmCare`; `NOT FROM BLOCKS`: no blocks over staff views in `main`. Later: `summary` with an operation, two `list`s |
| `/sites/$tenantId/$siteId`: state, what waits, stop, end the stop, clear, main domain | the same parts and reason. Later: `layout main_side`, `summary`, `list`, operations |

Both are converted by TBLK12 (rule R-B). The page `/_s/report` of a website is no screen of the app.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWS23 staff | from a stop to the last page at most 90 s, one site and all, behind the stand-in cache of KWS6; list of 10,000 sites p95 at most 300 ms | `node tools/kpi/sites.mjs --only KWS23 --gate` |
| K1, K2 | pass, with the cases this track adds | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Tenants: a stopped site shows its reason to the admins. Visitors: a link "Report this site".

## Independent review

**Fable, high**, once, before the merge (S14), over S01 to S08; code of that kind which changes after it gets a second short pass before S15; above 70 % of the week's usage on Opus, with a row in `autobuild/FABLE_OWED.md`: what staff see of tenants, who may use the switch, a report as a way to write into the platform, a stopped site coming back, the main domain given to another tenant or another name under it.

## Frozen clauses changed

`docs/contracts/tenancy.md` section 3 (a line for each new function of `platform_api`) and 1.7 (`site_domain_give_main`). Record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and
have it reviewed.

## Owns

`packages/server-admin/src/sites/**`, `packages/server-admin/src/procedures/sites.ts`, `packages/api-contract-admin/src/sites.ts`, in `packages/server/src/sites/` the new files `risk.ts`, `risk-lists.json`, `risk-look.ts`, `look-job.ts`, `state-job.ts`, `tell-job.ts`, `report.ts`, `report-page.tsx`, `measures.ts`, `builder.ts`, `apps/site/server/routes/report.ts`, `apps/admin/src/routes/sites/**`, migrations 4565 to 4569, `tools/kpi/sites/kws23.mjs` and `autobuild/handoff/TWS12/**`. The files of TWS1 are not changed beyond the lines of correction 7.

## Out of scope

Tests (part 43), the automation's versions (part 44).

## Decisions taken by default

- A flagged site waits for staff although "our staff nothing" holds for watching automations: a false bank page harms strangers at once. Only flagged ones wait.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work.

The plan is `autobuild/plan.json` with a brief for each step; this is its summary.

| Step | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TWS12S01 | The platform row of a site, and the four staff permissions | build | opus, high | opus, high | Q45.1208 |
| TWS12S02 | Overview: the list of websites and one website | build | opus, high | opus, high | Q45.1201 |
| TWS12S03 | Stopping a website, ending a stop, and the switch for all | build | opus, high | opus, high | Q45.1202, Q45.1203 |
| TWS12S04 | The owner's own website on the main domain | build | opus, high | opus, high | Q45.1209 |
| TWS12S05 | The look at suspicious websites, and how often it may run | build | opus, high | opus, high | Q45.1204 |
| TWS12S06a | The look switched on, and every night again | build | opus, high | opus, high | Q45.1204 |
| TWS12S06b | Looking at what was found, and clearing it | build | opus, high | opus, high | Q45.1204 |
| TWS12S07a | "Report this site": the public way in | build | opus, high | opus, high | Q45.1205 |
| TWS12S07b | Reports for staff: list, alarm and cleaning | build | opus, high | opus, high | Q45.1205 |
| TWS12S08 | Watching all websites, and the seam for making one | build | opus, high | opus, high | Q45.1206, Q45.1207 |
| TWS12S09 | The page "Websites": the list and the switch for all | build | sonnet, medium | opus, high | Q45.1201, Q45.1203 |
| TWS12S10 | The page of one website, and the reports | build | sonnet, medium | opus, high | Q45.1201, Q45.1202, Q45.1204, Q45.1205, Q45.1207, Q45.1209 |
| TWS12S11 | The whole way in a browser | integrate | opus, high | opus, high | Q45.1201, Q45.1202, Q45.1204, Q45.1205 |
| TWS12S12 | The seams put right | integrate | opus, high | opus, high | all |
| TWS12S13 | Measuring: from a stop to the last page, and the list of 10,000 | test | opus, high | opus, high | Q45.1201, Q45.1202, Q45.1203 |
| TWS12S14 | Independent review as an attacker, and repair | harden | opus, high | fable, high | all |
| TWS12S14b | After the merge of main | integrate | opus, high | opus, high | all |
| TWS12S15 | Acceptance: the suites, once | test | sonnet, medium | none (commands prove it) | KPIs |
| TWS12S16 | The documents | accept | sonnet, medium | opus, high | all |
