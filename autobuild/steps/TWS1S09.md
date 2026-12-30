# TWS1S09 · Procedures: what a tenant may do with its site, and who

## Outcome

A tenant's admin can make, look at, approve, pause and take back a website through the API, and only a signed-in person of the tenant with the grant `customize` can say yes. A tenant that is not paying can still do what only ends something.

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** Every procedure needs its row in packages/server/src/assistant/rules/<group>.ts with its texts: `sites.previewLink` (a link that works by itself) and `sites.approve` (a person says yes) are `never`, everything else that changes something at least `always`; those files and their tests are owned here. Without `FILES_SCAN` no upload is ever `clean`: tests of `siteImages.add` use the stand-in `eicar`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007). From S08c's review: nothing limits how often a version is agreed to or withdrawn, and each writes a row that stays; give `sites.approve` and `sites.withdraw` a limit (a repeated yes to the version and content that already has a valid one for the same purpose writes nothing; a count for each site and hour with the existing counter), with a test.

## Needs from TWS7 and TWS18

All in the branch: `checkSite`'s problems as they come, `safePicture` and `PictureError`, `SITE_IMAGE_WIDTHS`. Pass on whatever code `safePicture` gives, `picture_busy` (worth another try) and `picture_unavailable` (the server lacks a file) among them.

## Read

- autobuild/SPEC.md, Q45.111, Q45.115, and in Q45.103 the sentence on who may say yes
- packages/api-contract/src/contract/portal-domains.ts and packages/server/src/procedures/portal-domains.ts (the pattern for `siteDomains`), contract/index.ts, procedures/index.ts, meta.ts, procedures/domains.ts (`domainRequestError`), packages/server/src/procedures/signin-network.ts near line 85 (support staff refused)
- packages/server/src/sites/ store.ts, preview.ts, images.ts, domains.ts
- packages/server/test/isolation-inputs/portal-domains.ts and types.ts, packages/server/test/billing-stage/matrix.test.ts, the places with `lockExempt` in packages/api-contract/test; docs/HOWTO.md "Set `effect` on a new procedure"

## Owns

- packages/api-contract/src/contract/sites.ts, site-domains.ts (new), contract/index.ts and the generated contract files
- packages/server/src/procedures/sites.ts, site-domains.ts (new), procedures/index.ts
- packages/server/test/procedures/sites.test.ts, site-domains.test.ts, packages/server/test/isolation-inputs/sites.ts (new); the pinned lists in packages/api-contract/test and packages/server/test/billing-stage
- docs/contracts and packages/*/test/contract only if a check says so, then with its record line; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Meta: `{ feature: 'sites.core', scope: 'tenant', grant: 'customize', effect }`; `siteDomains.*` with `sites.domains`, `sites.saveVersion` and `siteImages.add` with `sites.edit`. None is `publicApi`, so no API key reaches them.

| Procedure | Input → output | `effect` |
| --- | --- | --- |
| `sites.list` | → id, name, status, free address, main address, `rev` | read |
| `sites.get` **lockExempt** | `{ siteId }` → the same, live and previous version, whether it waits for staff, `stoppedCode` | read |
| `sites.versions` | `{ siteId, cursor? }` → 20 at a time: id, number, origin, sha256, date, approvals, flagged; never the document | read |
| `sites.create` `{ name, address? }`, `sites.rename` | → as get | change |
| `sites.previewLink` | `{ siteId, versionId }` → `{ url, expiresAt }` | change |
| `sites.approve` | `{ siteId, versionId, sha256, purpose, expectedRev }` → as get | change |
| `sites.feedback` `{ siteId, versionId, text }`, `sites.back` `{ siteId, expectedRev }`, `sites.resume` | → as get | change |
| `sites.pause`, `sites.withdraw` **lockExempt** | → as get | change |
| `sites.saveVersion` | `{ siteId, doc, basedOn }` → `{ versionId, number, sha256, notes }` or `VALIDATION` with the problems, their paths under `doc` | change |
| `siteImages.add` | `{ siteId, fileId }` → `{ imageId, width, height }` | change |
| `siteDomains.list`, `request`, `verify`, `remove` | `{ siteId }`, `{ siteId, hostname }` → as `portalDomains` | as there |

1. **Who says yes.** `approveVersion` itself refuses an actor that is staff or no person (S07); here comes the rest. `sites.approve` is given only by the member's own session: support staff (`session.supportStaffId`) get `FORBIDDEN`; an API key, a job and a person without `customize` cannot reach it, each proven. No new way to make or use a session is added, so packages/server/test/network/harden.test.ts needs no line; the ordinary path with its network check applies.
2. **lockExempt** is on `sites.get`, `sites.pause`, `sites.withdraw` and on nothing else of this track: each only shows or ends something. `approve`, `resume` and everything else stay refused in `restricted` and `shut`; stage.ts is not changed. The mark also keeps `sites.core` in a read-only policy: `LOCK_EXEMPT_FEATURES` is derived from the contract, nothing is written for it.
3. **Codes.** `SiteStoreError` becomes `CONFLICT` with the reason for `site_changed`, `site_other_content`, `site_stopped`, `site_waits_for_staff`, `site_check_missing`, `site_version_live`, `site_no_previous`, `site_no_version`, `FORBIDDEN` for `site_not_a_person`, and `VALIDATION` for `site_limit`. `SiteDomainMissingError` is a fault of our settings, not of the person: never `VALIDATION` or `CONFLICT`; it is logged as an error of ours and answered as one, with no name of a variable in the answer. A site, version or file of another tenant, or of another site: `NOT_FOUND`, the same as one that does not exist.
4. **`siteImages.add`** takes a file the caller uploaded through the existing upload (`files.uploadStart`), never bytes: an attachment of this person (`uploaded_by`), `clean` and on no record; else `NOT_FOUND`. Then `safePicture` with `SITE_IMAGE_WIDTHS` (outside any transaction), `putSitePicture`, `addSiteImage`. Its error codes are given on as `VALIDATION` at `fileId`.
5. `list` and `remove` of domains answer while the hosting project is missing, `request` and `verify` say `NOT_FOUND`, as the portal's. Every procedure gets its isolation input with B's ids swapped in.

## Done when

- `pnpm test packages/server/test/procedures/sites.test.ts packages/server/test/procedures/site-domains.test.ts` passes: each procedure, each code, each feature key off; `sites.create` without `SITES_DOMAIN`; the yes by an admin, refused to support staff, a viewer, an API key and in a job; the whole way create, save, preview, approve, pause, resume, back, withdraw with its audit rows, which hold ids only. A test that makes a staff member ends with `afterAll(removeSupportStaff)`.
- `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts packages/api-contract/test` passes: the matrix has the new lines, and only the three marks were added to the pinned lists.
- `pnpm contract:export` and `pnpm api:openapi` run; what they write is in the working tree and `pnpm check` accepts it.
- `pnpm kpi:k2 --gate` exits 0 (it takes close to its 100 s).
- The report says for the `Deploy:` line and docs/HUMAN_TODO.md (S13b writes both): `siteImages.add` decodes pictures in the **client app**, whose function then needs 1 GB of memory, as TWS18 measured; it is not set by this step.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0` and one line for each screen this track owes (the proposal with yes and feedback, the address, pause) with the procedures it calls. No row goes into autobuild/UI_DEFERRED.md (RULES.md, rule 16).

## Lines for docs/DECISIONS.md

- a picture comes in as an uploaded file's id, not as bytes: the upload already checks size, kind and viruses.
- `site_check_missing` is told to the tenant as a conflict: nobody can go online before TWS12.

## For the reviewer

You did not see the work and try to break it. Say yes as somebody who may not. Read or change a site by an id of another tenant, of another site, of a file of a colleague. Then as a tenant that is `shut`: what do the three marks open besides themselves? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S09.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S09.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S09.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, billing/ended-debt.test.ts "goes the whole way", request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S09: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Screens, staff procedures (TWS12), `sites.entries`, orders, bookings.
