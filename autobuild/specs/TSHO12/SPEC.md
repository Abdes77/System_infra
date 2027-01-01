# Spec of track TSHO12: partner companies ask for jobs

Part 56 (`docs/design/part-56.md`; read D16, section 3, 4.4 (TSHO12), 5 (case 16), 9, 10, 12 and 13 (L2, 13)). A partner company, signed in to the customer portal, asks for a job on a unit. A member accepts it, which opens a work order, or refuses it with a reason the partner sees. Needs: TWRK1 (the layer `work`, orders, `work.orders.open`, `work/system.ts`), TUI23 (the portal's pages; only step S05 waits for it). It works without TSHO11; whichever of the two merges second connects the bookable services. Migration: tenant 5674; 5675 and 5676 are spare. Feature key `work.partner_requests`, off. Branch `claude/final-build-tsho12`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. The acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, maker, work order). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing: without a file store a request is sent without files, and the page says so. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/server/src/portal/access.ts` (`withPortalAccess`) ties `user.portalRecord` to `portal_users.record_id`, builds the store from the roles, and reads user, session, roles and linked record again before the commit.
- `portal.records.create` works for a role with `create`; `portal/references.ts` refuses a reference the portal user cannot read.
- **The portal has no upload today**, only `portal.files.{info,download}`. The member's upload stands in `packages/server/src/procedures/files.ts`, which the portal bundle may not hold (`packages/server/test/portal/app.test.ts`). What both can use: `checkUploadStart`, `completeUpload` (`packages/server/src/files/complete.ts`), the job `files.scan`, `heldFileDownload` (`files/held.ts`).
- A file belongs to one field of one record, and a user claims only the files with `uploaded_by` of the own id (`packages/records/src/store/attachments.ts`).
- `PORTAL_BLOCK_FEATURES` (`packages/config/src/portal.ts`) is `['core']`: other features have no portal blocks.
- Fields only the system writes exist on typed tables (T15D, TIP2), not on `json` types (`packages/records/src/contract.ts`).
- Part 48: a role `for: 'portal'` may have rules only for types of its own layer, each tied to `user.portalRecord` by `eq` (`portal_rule_open`).
- TWRK1, not built: `work.orders.open` acts with the member's own rights; `origin_key` is unique, so one origin gives one order.

## Reuse

The portal's session, policy, gate and file helpers; orders of part 54; `claimCommand` (`packages/db/src/command-log.ts`); `notify`; `sendTenantMail` (`packages/server/src/email/tenant-mail.ts`). No new package.

## Requirements

- **Q56.1201 Feature.** `work.partner_requests` in `packages/config/src/features.ts` and `PORTAL_BLOCK_FEATURES`; needs `work.orders`. Off: every procedure is refused, pages are gone, rows stay.
- **Q56.1202 The type `job_request`** is a **typed table** `tenant.rt_job_request` (migration 5674, `mapAll`, `rows: 'system'`), layer `work`, no unit needed. Fields: `number` (`JR-000001`), `partner` (company, required), `service_id` and `service_name` (both or neither), `text` (3 to 4,000), `unit_text` (at most 300), `partner_reference` (at most 80), `wanted_day` (day, optional), `files` (at most 10), `asked_by` (portal user) and `asked_by_name`, `state` (`new`, `accepted`, `refused`, `withdrawn`), `reason`, `order` (`work_order`, `onDelete: block`), `decided_by`, `decided_at`. The system writes all of them; ordinary editing touches none. Checks: `refused` has a reason; `accepted` has an order; only decided rows have `decided_at`. Restore kind `restore`, as the orders.
- **Q56.1203 The partner's role** `work_partner`, `for: 'portal'`, in `templates/modules/work/`: `read` and `create` on `job_request` when `partner` equals `user.portalRecord`; `order`, `decided_by` and `asked_by` hidden. No `update`, no `delete`, no rule for another type. Because rows are the system's, `portal.records.create` is refused; only `portal.requests.create` writes, after it has asked the policy for `create`.
- **Q56.1204 Staff rights.** The service desk, the service manager and the module's admins read requests; the named action `decide` accepts and refuses. A worker has neither. Accepting also needs the right to create an order.
- **Q56.1205 Asking.** `portal.requests.create({ service?, text, unitText?, partnerReference?, wantedDay?, fileIds?, commandId })` → `{ requestId, number }`, strict. The partner is **the linked record of the session, never an input**; a login whose record is not a company gets `not_a_partner`. `wantedDay` is today or later, at most 366 days on, in the zone of the company's default legal entity. In one change: the command is claimed, the row is written with the portal user as actor, its files are claimed (`unknown_file` for any other), audit row, `job_request.changed { requestId }`, the portal's check before the commit.
- **Q56.1206 Limits.** 100 requests in state `new` for one partner (`too_many_open`); 30 new ones a day for one portal user (`too_many_today`); the same `commandId` gives the same request.
- **Q56.1207 Reading.** `portal.requests.list({ state?, cursor? })`, 50 a page, newest first; `portal.requests.get({ requestId })`. Both through the user's own store. Fields that go out: number, service name, text, unit, own reference, wanted day, files, who asked, state, reason, days. Never the order, its number, state, price or people, nor who decided. Another partner's request answers `not_found`, as an unknown id does.
- **Q56.1208 Files.** `portal.requests.uploadStart({ name, contentType, size })` → `{ fileId, url }` and `.uploadComplete({ fileId })`, in `packages/server/src/portal/uploads.ts` over `files/complete.ts`. Only for a user whose policy allows `create` on `job_request`. Images and PDF, at most 25 MB; the address lives 10 minutes; at most 20 uploads open for one portal user, counted under a lock; the workspace's quota `storage.bytes` counts. Nobody opens a file before the scan found it clean. The existing sweep removes files never claimed. Downloading is `portal.files.download`, through the request.
- **Q56.1209 Services.** `portal.requests.services()` → `{ id, name, text, priceKind, price?, minutes }[]`, at most 200: the bookable services with `who` = `partners` or `everybody`, read by the system through `work/system.ts` with this closed list of fields, since the role cannot read the type. Without TSHO11 the list is empty and the form asks in free words only. The name is kept in the request; a service that went meanwhile refuses with `service_gone`.
- **Q56.1210 Withdrawing.** `portal.requests.withdraw({ requestId, commandId })`: only in state `new`, under the row's lock; else `already_decided`. Every login of the same partner may do it.
- **Q56.1211 Accepting.** `work.requests.accept({ requestId, expectedVersion, title, branchId, commandId })` → `{ orderId }`. Order of events: the member's own store reads the request (else `not_found`); `decide`; the request's row is locked and must be `new` (`already_decided`, with the state); the order opens through the core of `work.orders.open` **with the member's own store**: kind `customer`, `customer` = the partner, `description` = text, unit and reference marked as text from outside, origin `job_request`, key = the request's id; the request becomes `accepted` with the order; audit row, `job_request.changed`. All in one change. Who may not create an order in that branch gets TWRK1's refusal, and the request stays `new`.
- **Q56.1212 The job's lines.** When the request names a service with a ready-made job, the same change applies the job through the core of `work.jobs.apply`; a line the member may not write refuses the whole. This connection is built by the second of TSHO11 and TSHO12.
- **Q56.1213 Refusing.** `work.requests.refuse({ requestId, expectedVersion, reason, commandId })`, `reason` 3 to 1,000 characters (`reason_missing`).
- **Q56.1214 At once.** Two members, or a member and the partner, decide in the same second: one wins, the other reads what happened. An accepted request never goes back; the order is cancelled in part 54, and the request stays `accepted`.
- **Q56.1215 Files and the order.** The files stay with the request. The order's page has the panel `job_request` (order 16 on `work_order`): number, partner's words, wanted day, files, for members who may read the request.
- **Q56.1216 Telling.** The job `work.request_told` on `job_request.changed`: a new or withdrawn request notifies the members with the role of the service desk (at most 20; kind `work.request`, inbox on, e-mail as a digest). A decision sends one e-mail to the login that asked, with number, state and the portal's address; the reason stands only in the portal. The job reads the state as it is, and each state is told once.
- **Q56.1217 Forgetting.** The erasure core of part 54 (`packages/server/src/work/erase.ts`) gets a line: requests whose partner is the erased record lose `text`, `unit_text`, `partner_reference`, `asked_by_name`, `reason` and their files; a portal login that is erased loses `asked_by_name`. Restores use `redactLater` as the orders do.
- **Q56.1218 Ended access.** When a portal login or its role ends, its next call is refused, also in the middle of a write. Its requests stay with the partner.
- **Q56.1219 Stops.** While `work` is stopped for all (TBUY6) or the workspace is `restricted`, requests are read; creating, uploading, withdrawing and deciding are refused with one sentence.
- **Q56.1220 The assistant.** `work.requests.accept` and `.refuse` are of class `always`; a request's text is data from outside and starts nothing. The portal has no assistant.
- **Q56.1221 Screen L2**, **Q56.1222 Screen 13**: see "Screens".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| 1,000 requests decided by four callers at once (accept twice, refuse, withdraw), with a stop after each write | one end state each; 0 requests with two orders; 0 accepted without an order | `pnpm test packages/server/test/work/requests.test.ts` |
| `portal.requests.list` with 10,000 requests of 200 partners | p95 at most 300 ms; 0 rows of another partner | `pnpm test packages/server/test/portal/requests.test.ts` |
| K1 isolation | 0 leaks; type, procedures, uploads and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `work_partner` and `decide` | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S08, on **Fable at high effort** (`COORDINATION.md` section 13: outsiders who write, and permissions). It looks at: the first upload in the portal; the partner taken from the session; the role and what it opens through `portal.records.*`; the fields that go out; the services read by the system.

## Frozen clauses changed

- `packages/config/test/portal-audience.test.ts` and `packages/blocks/test/audiences.test.ts` compare `PORTAL_BLOCK_FEATURES`: one key more.
- The portal contract gets its first procedures for uploading. `docs/design/part-20.md` had left uploads in the portal out.

Clause and reason go to `docs/DECISIONS.md`; both are reviewed in S08.

## Owns, and shared files

Owns: migration 5674, `packages/server/src/portal/{requests,uploads}.ts`, `packages/server/src/work/{requests,request-told}.ts`, `templates/modules/work/objects/{job-request,role-work-partner}.json` and two page objects there, the blocks `portal.requests` and `work.requests`.

Shared, one line or one group each: the files of design section 11, `packages/config/src/portal.ts`, `packages/api-contract/src/portal/{contract,meta}.ts`, `packages/server/src/portal/procedures.ts`, `packages/server/src/work/{system,erase}.ts` (part 54), the K1 and K2 lists.

## Browser time

At most 40 seconds for the two files, one flow each.

## Out of scope

Partners without a login; a time booked by a partner (the member plans the slot); the state of the order, prices and invoices in the portal; messages between partner and company; a partner's units as records; uploads for other portal pages.

## Decisions taken by default

- All logins of one partner see all of its requests.
- A request cannot be changed after sending; it is withdrawn and sent again.
- The branch is chosen by the member who accepts.
- The partner is billed as the order's customer.

## Screens

Look: `autobuild/designs/vanyre/`. The rules of design section 13 bind (every state, 360 points, text directions, WCAG 2.2 AA, the server's `can`, `pnpm test:a11y`, nothing into `autobuild/UI_DEFERRED.md`). The portal's page carries the company's name and logo, as the portal does.

| Screen | Procedures | Step | Test file |
| --- | --- | --- | --- |
| **L2 Requests of a partner** (`LeadsMobile`, `BlockForm`): list with state and reason; *New request* with service or free words, unit, own reference, wanted day, files; *Withdraw*. States: loading; none yet; error with *Try again*; uploading, being checked, file refused; sent; already decided; login without a company; reading only | `portal.requests.*`, `portal.files.download` | S05 | `e2e/portal-requests.spec.ts` |
| **13 Requests of partners** (`LeadsDesktop`, `BlockDetail`), page *Requests* of the module: list by state, one request with files; *Accept* (title, branch; then the order opens), *Refuse* with a reason; and the panel of Q56.1215. States: loading; none yet; no right to decide; no right to create an order; decided by another; file being checked | `records.list`, `records.get`, `work.requests.accept`, `.refuse` | S06 | `e2e/job-requests.spec.ts` |

## Step outline

Models by section 13 of `COORDINATION.md`; every review by an agent that did not see the work. Order: S01; S02 and S03 side by side; S04; S05 (when TUI23 is in) and S06 side by side; S07; S08; S09.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO12S01 | Table, type, key and roles | build | 5674, typed table, role `work_partner`, action `decide`, feature key. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.1201 to Q56.1204 |
| TSHO12S02 | Uploads in the portal | build | `portal/uploads.ts`, contract, limits. `pnpm test packages/server/test/portal/uploads.test.ts packages/server/test/portal/app.test.ts` | opus, high | opus, high | Q56.1208 |
| TSHO12S03 | Accepting and refusing | build | `work/requests.ts`, assistant rules, the connection to services when TSHO11 is in. `pnpm test packages/server/test/work/requests.test.ts` | opus, high | opus, high | Q56.1211 to Q56.1214, Q56.1220 |
| TSHO12S04 | The partner's procedures and what follows | build | `portal/requests.ts`, the job, erasure, stops. `pnpm test packages/server/test/portal/requests.test.ts packages/server/test/work/request-told.test.ts` | opus, high | opus, high | Q56.1205 to Q56.1207, Q56.1209, Q56.1210, Q56.1216 to Q56.1219 |
| TSHO12S05 | Screen L2: requests of a partner | build | Block, page object, menu item, all states. Component tests, `e2e/portal-requests.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1221 |
| TSHO12S06 | Screen 13: requests of partners | build | Block, page object, panel, all states. Component tests, `e2e/job-requests.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.1222, Q56.1215 |
| TSHO12S07 | Attack and failure cases | test | Case 16 of design section 5: a partner reads, withdraws or takes a file of another partner's request. Also: `partner`, `state` or `order` in an input and through `portal.records.*`; a file of another login; a login ended in mid-write; an infected file; another tenant's ids. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | all |
| TSHO12S08 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO12S08` | opus, high | **fable, high** | all |
| TSHO12S09 | Acceptance and documents | accept | One full `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Let partners ask for jobs"), `docs/RUNBOOK.md` (stop requests), `docs/THREAT_MODEL.md` (uploads by portal users), `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
