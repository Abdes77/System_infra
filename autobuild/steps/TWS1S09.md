# TWS1S09 · Procedures: what a tenant may do with its site, and who

## Outcome

A tenant's admin can make, look at, approve, pause and take back a website through the API, and only a signed-in person of the tenant with the grant `customize` can say yes. A tenant that is not paying can still do what only ends something. The assistant knows of each procedure what it may do with it, and can neither say yes nor hand out a private link.

## Needs from TWS7 and TWS18

All in the branch: `checkSite`'s problems as they come, `safePicture` and `PictureError`, `SITE_IMAGE_WIDTHS`. Pass on whatever code `safePicture` gives, `picture_busy` (worth another try) and `picture_unavailable` (the server lacks a file) among them.

## Read

- autobuild/SPEC.md, Q45.111, Q45.115, and in Q45.103 the sentence on who may say yes; autobuild/reports/TWS1S07.md and TWS1S07.review.md, "For the chain session"
- the pattern for `siteDomains`, file by file: packages/api-contract/src/contract/portal-domains.ts, packages/server/src/procedures/portal-domains.ts and domains.ts (`domainRequestError`), packages/server/src/assistant/rules/portalDomains.ts, packages/server/test/procedures/portal-domains.test.ts, packages/server/test/isolation-inputs/portal-domains.ts
- packages/api-contract/src/ meta.ts, errors.ts (`CONFLICT` with `reason`), quota.ts; packages/server/src/procedures/ base.ts, files.ts (`pending`: which uploads are the caller's), api-keys.ts near line 47 (support staff and a role preview refused), `mapped` in records.ts; packages/server/src/device/mode.ts (`previewAsked`); packages/server/src/limits/ hourly-slots.ts, quota.ts (`checkQuota`)
- packages/server/src/sites/ store.ts, preview.ts, images.ts, domains.ts, index.ts
- packages/server/test/billing-stage/ matrix.test.ts (the case on payments near line 126, the list `reads`) and state-rules.test.ts; packages/api-contract/test/contract.test.ts; packages/server/test/isolation/world.ts near line 1276
- docs/HOWTO.md: "Set `effect` on a new procedure", "Tell the assistant about a new procedure"; docs/ARCHITECTURE.md section 10, the rows of `portalDomains` and `payments`

## Owns

- packages/api-contract/src/contract/sites.ts, site-domains.ts (new), contract/index.ts, quota.ts (one entry), and the files `pnpm contract:export` and `pnpm api:openapi` write
- packages/server/src/procedures/sites.ts, site-domains.ts (new), procedures/index.ts
- packages/server/src/sites/store.ts (the reads of item 6 and the "writes nothing" of item 7) and preview.ts (item 5), with their cases in packages/server/test/sites
- packages/server/src/assistant/rules/sites.ts, siteDomains.ts, siteImages.ts (new), rules/index.ts, `IdKind` in rules/types.ts with assistant/names.ts or `IDS_SHOWN` in assistant/card.ts; packages/server/src/assistant/locales/en.json, packages/i18n/locales/en.json and what `pnpm i18n:test-language` writes
- packages/server/test/procedures/sites.test.ts, site-domains.test.ts (new), packages/server/test/isolation-inputs/sites.ts (new) and types.ts, packages/server/test/isolation/world.ts (only lines of the websites; the rest stays as main has it); the pinned lists in packages/api-contract/test and packages/server/test/billing-stage
- docs/ARCHITECTURE.md, section 10 only: the rows of item 8 (contract.test.ts compares the contract with that table)
- docs/contracts and packages/*/test/contract only if a check says so, then with its record line; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Meta: `{ feature: 'sites.core', scope: 'tenant', grant: 'customize', effect }`; `siteDomains.*` with `sites.domains`, `sites.saveVersion` and `siteImages.add` with `sites.edit`. The three keys are in packages/config already (features.ts, feature-keys.ts), all off: this step adds no key, no table and no column, so export-columns.ts and the restore's lists stay. None is `publicApi`, so no API key reaches them. Ids of the inputs are UUIDs in lower case; the contract refuses anything else.

| Procedure | Input → output | `effect` | assistant |
| --- | --- | --- | --- |
| `sites.list` | → id, name, status, free address, main address, `rev` | read | read |
| `sites.get` **lockExempt** | `{ siteId }` → the same, live and previous version, whether it waits for staff, `stoppedCode` | read | read |
| `sites.versions` | `{ siteId, cursor? }` → 20 at a time: id, number, origin, sha256, date, approvals, flagged; never the document | read | read |
| `sites.create` `{ name, address? }`, `sites.rename` | → as get | change | always |
| `sites.previewLink` | `{ siteId, versionId }` → `{ url, expiresAt }` | change | never |
| `sites.approve` | `{ siteId, versionId, sha256, purpose, expectedRev }` → as get | change | never |
| `sites.feedback` `{ siteId, versionId, text }`, `sites.back` `{ siteId, expectedRev }`, `sites.resume` | → as get | change | always |
| `sites.pause`, `sites.withdraw` **lockExempt** | → as get | change | always |
| `sites.saveVersion` | `{ siteId, doc, basedOn }` → `{ versionId, number, sha256, notes }` or `VALIDATION` with the problems, their paths under `doc` | change | always |
| `siteImages.add` | `{ siteId, fileId }` → `{ imageId, width, height }` | change | always |
| `siteDomains.list`, `request`, `verify`, `remove` | `{ siteId }`, `{ siteId, hostname }` → as `portalDomains` | as there | always |

1. **Who says yes.** `approveVersion` refuses an actor that is staff or no person (S07), but it sees only `staffId` and `userId`: an actor of a workflow or of the portal would pass. So the rest is proven here. `sites.approve` is given only by the member's own session: a support session (`session.supportStaffId`) and a role preview (`previewAsked`) get `FORBIDDEN`; an API key, a job, a workflow step, a portal procedure and a person without `customize` cannot reach it, each proven. `sites.back` and `sites.resume` put something online and the store asks nobody: they refuse the same two sessions. No new way to make or use a session is added, so packages/server/test/network/harden.test.ts needs no line; the ordinary path with its network check applies.
2. **lockExempt** is on `sites.get`, `sites.pause`, `sites.withdraw` and on nothing else of this track: each only shows or ends something. `approve`, `resume` and everything else stay refused in `restricted` and `shut`; stage.ts is not changed. The mark also keeps `sites.core` in a read-only policy: `LOCK_EXEMPT_FEATURES` is derived from the contract, nothing is written for it.
3. **Codes.** `SiteStoreError` becomes `CONFLICT` with the reason for `site_changed`, `site_other_content`, `site_stopped`, `site_waits_for_staff`, `site_check_missing`, `site_version_live`, `site_no_previous`, `site_no_version`, `FORBIDDEN` for `site_not_a_person`, and `VALIDATION` for `site_limit`. `SiteDomainMissingError` is a fault of our settings, not of the person: never `VALIDATION` or `CONFLICT`; it is logged as an error of ours and answered as one, with no name of a variable in the answer. A site, version or file of another tenant, or of another site: `NOT_FOUND`, the same as one that does not exist.
4. **`siteImages.add`** takes a file the caller uploaded through the existing upload (`files.uploadStart`), never bytes: a row of the kind `attachment`, `uploaded_by` this person, `clean`, on no record and not deleted (the conditions of `files.pending`); else `NOT_FOUND`. Then, with no transaction open: `safePicture` with `SITE_IMAGE_WIDTHS`; `checkQuota` for `storage.bytes` with the sum of the bytes it returned; `putSitePicture`. Then the change with `addSiteImage`. `dropStoredPicture` after a failed change and after `repeated`, with no transaction open; after a drop another try starts at `putSitePicture`. The error codes of the picture are given on as `VALIDATION` at `fileId`; a missing object store is answered as the uploads answer it. `siteImages.add` goes into `QUOTA_SITES['storage.bytes']` and gets `meta.quota` (check `quota-sites`).
5. **A private link** is made for a version of the site that is named: `makePreview` finds the site by the version alone, so it gets the site's id and answers `NOT_FOUND` for a version of another site. The address stands in the answer and nowhere else, never in a log, an audit row or an error.
6. **The reads.** The store has none for a list, one site or its versions: they are written there, with the tenant's own `getTenantDb`, and `flagged`, the approvals and "waits for staff" come from the same conditions the store uses (`WAITS_FOR_STAFF`), not from a second copy.
7. **A yes and a withdrawal have a limit**, because each writes a row that stays. (a) Nothing is written, no approval, audit row or event, when the state asked for is there already: `go_live` for the version that is live, on a site that is `live`, with a yes that still holds for the same hash; `test` when a valid yes for that purpose and hash stands; a withdrawal of a version for which no yes stands (none was given, or the last one is withdrawn already). The refusals of `judgeYes` and the look of the risk check come before that answer, so an old `expectedRev` is still `site_changed`. It is judged under the lock of the change; `commitChange` always writes its audit row, so the change is left by an error of its own that rolls back (the pattern `Replay` of docs/HOWTO.md, "Add a public endpoint to sites"). (b) At most 30 yeses and, counted apart, 30 withdrawals for each site and hour with `takeHourlySlot`, the recorded number read from `tenant.site_approvals`; beyond it `VALIDATION` with `rate_limited` at `siteId`, as `inbox.channels.test` says it. Yeses never use up the withdrawals. A call that writes nothing takes no place.
8. **docs/ARCHITECTURE.md section 10** gets one row for each group, feature and note, because the words of a note (`feature`, `grant`, `lock-exempt`) hold for every procedure of the row: `sites` with `sites.core`, `customize`, lock-exempt (`get`, `pause`, `withdraw`); `sites` with `sites.core`, `customize` (the nine others); `sites` with `sites.edit`, `customize` (`saveVersion`); `siteImages` (`add`); `siteDomains` (four).
9. `list` and `remove` of domains answer while the hosting project is missing, `request` and `verify` say `NOT_FOUND`, as the portal's. `siteDomainsOn(siteId)` does not ask whose site it is: every one of the four asks first whether the site is this tenant's.
10. **Isolation.** world.ts seeds a name of a website with a made-up site and no row in `tenant.sites`: give both tenants a site, a version, a yes and a clean upload, and their ids to `TenantIds`. Every procedure gets its input with B's ids swapped in, one id at a time.
11. **The assistant.** Each procedure has its row, title and card labels as docs/HOWTO.md says; the classes are those of the table (`siteDomains.list` is `always` as `portalDomains.list`: it has the hosting check the DNS again). `never` rows say why: a link that works by itself; a person says yes to what they saw. A row that shows an id of a site or version on its card names it, or stands in `IDS_SHOWN` with the reason.

## Done when

- `pnpm test packages/server/test/procedures/sites.test.ts packages/server/test/procedures/site-domains.test.ts packages/server/test/sites` passes: each procedure, each code, each feature key off; `sites.create` without `SITES_DOMAIN`; the yes by an admin, refused to support staff, a role preview, a viewer, an API key, in a job, by an actor of a workflow and of the portal; `back` and `resume` refused to support staff and a preview; a repeated yes and a repeated withdrawal that write nothing, two at once, and both limits; a full quota; a version of another site for a private link; the whole way create, save, preview, approve, pause, resume, back, withdraw with its audit rows, which hold ids only. Without `FILES_SCAN` no upload is ever `clean`: the tests of `siteImages.add` use the stand-in `eicar`.
- `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures packages/api-contract/test` passes (all three files `procedures*.test.ts`: every second procedure is in `procedures-2.test.ts`): the four new reads (`sites.list`, `sites.get`, `sites.versions`, `siteDomains.list`) are in the pinned list, a case of its own says for all procedures of the websites what `restricted` and `shut` answer, and only the three marks were added.
- `node tools/checks/assistant-actions.mjs` exits 0 and `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes.
- `pnpm contract:export` and `pnpm api:openapi` run; what they write is in the working tree and `pnpm check` accepts it.
- `pnpm kpi:k2 --gate` exits 0 (it takes close to its 100 s).
- The report says for the `Deploy:` line and docs/HUMAN_TODO.md (S13b writes both): `siteImages.add` decodes pictures in the **client app**, whose function then needs 1 GB of memory, as TWS18 measured; it is not set by this step.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0` and one line for each screen this track owes (the proposal with yes and feedback, the address, pause) with the procedures it calls and which existing block with which setting could draw it (RULES.md, rule 17). No screen is built here and no row goes into autobuild/UI_DEFERRED.md (order 79).

## Lines for docs/DECISIONS.md

- a picture comes in as an uploaded file's id, not as bytes: the upload already checks size, kind and viruses.
- `site_check_missing` is told to the tenant as a conflict: nobody can go online before TWS12.
- a support session and a role preview can neither say yes, nor go back, nor resume: each puts something online.
- a yes or a withdrawal that changes nothing writes nothing; 30 of each for a site and hour.

## For the reviewer

You did not see the work and try to break it. Say yes as somebody who may not. Read or change a site by an id of another tenant, of another site, of a file of a colleague. Send the same yes a thousand times, and two at once. Then as a tenant that is `shut`: what do the three marks open besides themselves? Can the assistant get a private link or a yes by any row? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You never run a full verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report: the orchestrator then has the whole verify made again and puts the new `Verify:` line into your report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run touched tests: `--project node` alone leaves out most isolation and permission files.
- **What may run side by side** (4 CPUs, at most two heavy ones at once). The tests of the procedures and of packages/server/test/sites beside those of the assistant; typecheck beside lint. The isolation files and `pnpm kpi:k2 --gate` run alone: both share one database with everything else, and K2 has a time limit.
- **The whole verify.** This step needs one that ended with exit 0 on its final code. Two ways count: a full `pnpm verify` here, or GitHub's run with every job green on the pushed head of the track's draft pull request (order 1031). Steps of this track that stand on each other may share one on the last commit that holds them, each with its own review and its own checks green (order 1214); each gate stays as it is and is passed after that run.
  - The builder makes everything else green first (typecheck, lint, check, the step's own tests), writes the report without the `Verify:` line, starts the run detached as the last thing, writes when it started and where its log is, and ends. Nobody asks for it every few minutes. Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red), then `vacuum analyze` on `erp_test`. Then: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S09.out 2>&1 &`. It lasts 65 to 75 minutes; nothing runs beside it (no test, build, server or browser), and it does not run across midnight UTC.
  - The orchestrator waits with one background command, or starts the run itself with `bash autobuild/handoff/TWS1/verify-run.sh TWS1S09`, which prepares the database too. After exit 0 it puts `Verify: exit 0 in <n> s` at the start of a line of the report (for GitHub's run: `Verify: exit 0, GitHub run <number>, every job green on <commit>`), only when it is true: the gate asks for it. Code changed afterwards: a new run.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it with both results in the report; the full run is made again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S09: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Screens, staff procedures (TWS12), `sites.entries`, orders, bookings.
