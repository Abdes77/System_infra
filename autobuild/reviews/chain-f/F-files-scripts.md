# Review F: files, imports, print, offline, outgoing calls and scripts

Independent review of the code on main (b069e2035; HEAD differs only in documents). The reviewer
did not see the work being made. Nothing in the product, the tests or git was changed. Written in
two parts: the first on 24 December 2026, the second (the gaps the first part named) on 24 and 25
December 2026. This file holds both.

How to read the verdicts:

- **stands (run)**: the code was read, no fault was found, and the existing test named in section 6
  was run and passed.
- **stands**: the code named was read and no fault was found; no test was run for it.
- **stands (part)**: only the files named were read; the rest of the line is not judged.
- **finding**: a proven finding below touches the line.
- **skipped**: a review of a plan. The coordinator took these out of this review: they are not of
  the kinds that need it (no change to tenant isolation, sign-in or permissions is in a plan).

Limits that hold for the whole report: `workerd` is not on this machine, so nothing ran on the real
Workers runtime; no spreadsheet program and no browser suite was run; no call went to an outside
service. Temporary tests were written in `packages/server/test/zz-review-f/`, run under the lock,
and deleted; copies are in the scratch folder named with each finding.

## 1. Verdict per owed line (autobuild/FABLE_OWED.md)

### T10A print (lines 47 to 55)

| Step | Verdict | Read |
| --- | --- | --- |
| T10AS01 migration | stands | `packages/db/migrations/tenant/1000_print_outputs.sql` (whole): key `(tenant_id, id)`, `tenant_fn.protect`, delete revoked, no record data in the row |
| T10AS04 printAccess, loadImage | stands (run) | `packages/server/src/print/access.ts`, `print/images.ts` (whole) |
| T10AS16 loadPrintCtx, buildPrint | stands (run) | `print/build.ts:236-330`, the reads of `print/load.ts` (every row, total, formula and image comes through the person's store; a hidden field prints blank or, with `strict`, refuses), `packages/print/src/html/{escape,css,build}.ts` |
| T10AS05 jobs print.render, print.outputs.cleanup | stands (run) | `print/outputs.ts`, `print/render.ts`, `adapters/pdf.ts`; the job files were not read line by line, their tests ran |
| T10AS06 six print procedures, outputForDownload | stands (run) | `procedures/print.ts:281-546`, `print/outputs.ts:395-470`: own rows only, refused under a preview, `permissionsVersion` and the record itself checked again at each download, link of 60 s |
| T10AS07 print.outputAttach | stands (run) | `procedures/print.ts:497-546` |
| T10AS08 renderEmailTemplate, print.emailPreview | stands (run) | `print/email.ts` (whole). It sends nothing: no code on main calls `renderEmailTemplate` to send, so no mail can go to a wrong address from here |
| T10AS11 matrix `part-10a.test.ts` | stands (run) | the test ran: 145 passed |
| T10AS12 hardening | stands (run) | the files above |

### TDEP deploy mode (lines 67 to 70)

| Step | Verdict | Read |
| --- | --- | --- |
| TDEPS03 review | stands (run) | `packages/server/src/domain.ts` (whole), `middleware/host.ts:37-111`, `apps/client/src/host.ts`; run 8 below. `auth/signin-hooks.ts` (1 102 lines) was not read; its tests in `tenant-domain/` ran |
| TDEPS04 | stands (run) | the same |
| TDEPS04 review | stands (run) | the same |
| plan critic | skipped | plan |

### T10B reports export (lines 71 to 76)

| Step | Verdict | Read |
| --- | --- | --- |
| T10BS01 `thenBy` of store.totals | stands (part) | only its use in `print/load.ts:497-540, 613-640` (a hidden or unknown `groupBy` or `thenBy` gives no block); the store's own code not read |
| T10BS13 loader report flag | stands (part) | the same lines |
| T10BS04 report root, exportReport, jobs | stands (run) | `reports/export.ts` (whole), `jobs/reports-export.ts:100-215`, `packages/print/src/xlsx.ts` |
| T10BS05 procedure reports.export, audit of records.exportCsv | **finding F2** on the CSV export; the procedure itself stands (run) | `procedures/reports.ts:150-236`, `procedures/csv.ts:110-115, 193-218, 271-282` |
| T10BS08 matrix `part-10b.test.ts` | stands (run) | the test ran |
| T10BS09 hardening | stands (run) | the files above |

### TPERF (lines 123 to 124)

| Step | Verdict | Read |
| --- | --- | --- |
| TPERFS03 scoped read through the record index | stands (run), by its tests only | the code was not read; `packages/records/test/scope-index-review/{implies,agreement}.test.ts` ran |
| TPERFS06a review of the CF-9 test change | stands (run), by its test only | `packages/server/test/isolation/client-functions.test.ts` ran: 22 passed |

### T21A and T21B offline (lines 146 to 151, 287)

| Step | Verdict | Read |
| --- | --- | --- |
| T21B plan review, T21A plan review | skipped | plans |
| T21BS01 to T21BS05, five lines | stands (run) | `packages/db/migrations/tenant/2100_offline.sql`, `offline/check.ts`, `offline/eligibility.ts`, `offline/devices.ts` (whole), `procedures/offline.ts:25-110`. `offline/settings.ts` was not read; its isolation test ran |

The client side of offline use (track T21C, no owed line of this review) is in section 3.

### T19W workspace host (lines 171 to 174)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | skipped | plan |
| T19WS01 host alias | stands (run) | `middleware/workspace.ts` (whole), `middleware/host.ts:58-111`, `domain.ts` |
| T19WS02 sessions on the workspace host | stands (run) | `middleware/session.ts:66-116` (a session is served on the workspace host only when it was issued there, and everywhere only for the tenant of the host), `routes/handoff.ts:286` (no hand-off is redeemed there) |
| T19WS03 whole track | stands (run) | the files above |

### TOBX (lines 177 to 180)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | skipped | plan |
| TOBXS01 scrub patterns | stands (run) | `adapters/scrub.ts` |
| TOBXS02 route limiter, clientIp | stands (run), with suspicion S2 | `middleware/route-limiter.ts:1-60, 196-246`, `middleware/client-ip.ts:60-122` |
| TOBXS04 `GET /api/health/ready` | stands (run) | `routes/health.ts:60-109`, `health/readiness.ts`, `health/facts.ts:40-60, 190-225`. Finding F5 is about what readiness does not check |

### T10D, TDSN (lines 208-209, 217-219)

| Step | Verdict | Read |
| --- | --- | --- |
| T10DS01 role rules on quote, quote_line, interaction | **finding F3** | `templates/crm/objects/roles.json` (the rules of all three roles on the four types, compared by a script), `templates/crm/objects/quote.json` |
| T10D plan review | skipped | plan |
| TDSNS10 | stands (run) | `packages/db/migrations/tenant/0060_design_settings.sql`, `3830_design_settings_mode.sql`, `procedures/design.ts` (whole), `packages/server/src/design.ts`. The platform migration with the definer function and the public pack routes were not read; `design/review.test.ts` and `isolation/theme-public.test.ts` ran |
| TDSNS10 review | stands (run) | the same |
| TDSN plan critic | skipped | plan |

### Intake tracks (lines 386, 420, 503, 504, 531 to 534, 538)

| Step | Verdict | Read |
| --- | --- | --- |
| TIMPFB, TIMPK, TIMPP, TIMPV1, TIMPA plan reviews (5 lines) | skipped | plans |
| TIMPFBS07 kept files | stands (run) | `kept-files/keep.ts:1-396`, `fetch-link.ts`, `storage.ts`, `attach.ts` |
| TIMPV1S04 review of `intake/sources/run.ts` | stands (run) | first 150 lines; its tests ran |
| TIMPV1S05a Pipedrive connector | stands (run) | `connectors/types/pipedrive.ts:1-200` |
| TIMPV1S08 hardening | stands (run) | the two files above |

**Count: 50 owed lines. 36 stand (33 with a passing run, 1 by reading alone, 2 only in part),
2 carry a finding (T10BS05: F2; T10DS01: F3), 12 are plan reviews and were skipped.**

### Read outside the owed lines (the area of this review)

- File links: `routes/files.ts`, `routes/files-local.ts`, `procedures/files.ts`,
  `files/{complete,held,detect}.ts`, `adapters/object-store.ts:1-520`,
  `packages/records/src/store/attachments.ts:253`. No fault found.
- Outgoing calls: `packages/egress/src/{ranges,check,hosts,socket,request}.ts`,
  `adapters/push.ts`. No fault found; run 3.
- Import: `jobs/records-import.ts`, `imports/start.ts`, `import-schedules/{fire,store}.ts`,
  `procedures/csv.ts:500-582`, `procedures/csv-import.ts:62-175`, `datasources/{cache,rows}.ts`.
  Finding F4.
- Notifications and push: `notifications/{notify,render,recipient}.ts`,
  `apps/client/src/pwa/{sw,sw-push,push}.ts`. No fault found.
- Script sandbox: `packages/script-sandbox/src/*`, `packages/script-sdk/runtime/*`,
  `tools/script-sandbox/cloudflare/{dispatch,outbound}.mjs`. Finding F1.
- Intake readers: `packages/intake-files/src/{index,read,result,limits}.ts` and run 7.

## 2. Proven findings

Five findings: two medium, three low. None lets one tenant reach another, and none is a way out of
the script sandbox.

### F3 (medium): a seller changes the total of a colleague's quote

**Where.** `templates/crm/objects/roles.json:427-432`: the role `sales` may `create` a
`quote_line` without a condition. Its `update` and `delete` of quotes and lines are tied to the
owner (`ownerId = user.id`). `templates/crm/objects/quote.json`: `quote.total` is the stored
formula `SUM(quote_line.amount)`.

**Scenario.** Seller A owns a quote of 1 000.00 EUR. Seller B may not change it. B creates a line
that names A's quote, with a negative price. The total of A's quote, which is what the printed
quote shows the customer, becomes whatever B wants. A cannot remove B's line, because B owns it.

**Proof.** A temporary test with the database, on a tenant of its own (copy:
`/tmp/claude-0/s/418002599696/scratchpad/review-f/quote-lines.test.ts.txt`, output
`quote-lines.out`):

```
A creates quote 200 line 200 total before {"amount":100000,"currency":"EUR"}
B updates A quote -> 403
B updates A line -> 403
B creates a line on A quote -> 200
total after {"amount":100,"currency":"EUR"}
A deletes B line -> 404
```

**Limits.** B is a signed-in seller of the same workspace. An admin sees and can remove the line;
the audit names B. The rules copy those on `deal` on purpose (THREAT_MODEL row "CRM quotes and
interactions"); a deal has no lines, so the copy is what opens this.

**Smallest repair.** In the template: let `sales` create a `quote_line` only on a quote it owns,
with a condition on the line's `quote` reference if the rule language reaches the referenced
record's owner; if it does not, a validation rule on `quote_line` that refuses a `quote` the
writer may not update. The same question holds for `interaction` if it rolls up into anything.

### F4 (medium): records an import writes after a support session started it carry no staff identity

**Where.** `packages/server/src/procedures/csv.ts:430` (`records.importStart` is open to a support
session); `packages/server/src/jobs/records-import.ts:364` (the job writes as `created_by`);
`packages/server/src/notifications/recipient.ts:46` (`staffId: null`).

**Scenario.** A staff member in a support session starts an import as a job. The start is audited
with both identities. Every record the job then writes is audited as the member alone. SPEC R22:
"every change is audited with both identities". The customer's audit shows their own user
creating the records.

**Proof.** A temporary test with the database (copy:
`/tmp/claude-0/s/418002599696/scratchpad/review-f/support-jobs.test.ts.txt`, output
`support-jobs.out`). One support session, the inline import and the import as a job:

```
audit import.start   user=member staff=staff rows=1
audit record.create  user=member staff=staff rows=1    (records.importCsv, inside the request)
audit record.create  user=member staff=NULL  rows=2    (records.importStart, written by the job)
```

**Limits.** The `import.start` row does name the staff member and the import id, so the rows can
be traced by someone who knows to look. Print and report jobs build with `staffId: null` too
(`print/render.ts:82`, `reports/export.ts:132`); they write a file, not records, and were not run.
Other jobs that act for a person (bulk changes, workflows) are outside this area and were not
checked.

**Smallest repair.** Either refuse `records.importStart` in a support session, as scheduled
imports already do (`import-schedules/store.ts:143-145`), or keep the starter's staff id on
`tenant.imports` (an additive column) and give it to the job's actor.

### F1 (low): a script writes its own run answer: status, call count and log limits

**Where.** `packages/script-sdk/runtime/node.mjs:17` and `runtime/worker.mjs:84` turn the answer
into text with `JSON.stringify` after the script ran, so a `toJSON` the script put on
`Object.prototype` replaces it. `packages/script-sandbox/src/local.ts:86-103` and
`cloudflare.ts:206-220` take `status`, `calls` and `logs` as given.

**Scenario.** A script that passes `compileScript` sets `Object.prototype.toJSON` and throws. The
platform records `status: ok`, an output the script never returned, `calls: 0` although calls were
made, and 450 log lines of 900 000 bytes against limits of 200 lines and 16 384 bytes.

**Proof.** `/tmp/claude-0/s/418002599696/scratchpad/review-f/sandbox1.mjs` (local sandbox) and
`sandbox2.mjs` (the Workers entry, under Node), no database:
`{"status":"ok","output":{"forged":true,"made":2},"calls":0,"logLines":450,"logBytes":900000,"serverHits":2}`.

**What held.** The real cap on calls (two of five reached the server) and the host rule.

**Limits.** Scripts are written by staff. The sandbox is not yet imported by the server. Not run
on `workerd`.

**Smallest repair.** Both: in `toRunResult` and `resultOf` cut `logs` to the fixed limits and do
not take `status` and `calls` from the answer for accounting; in `node.mjs` and `worker.mjs`
answer `script_error` when a built-in prototype carries `toJSON`.

### F2 (low): CSV export, a formula after a semicolon inside a cell

**Where.** `packages/server/src/procedures/csv-import.ts:63-70` (`neutralise` looks at the first
character only), `procedures/csv.ts:110-115` (`quoted` leaves `;` and a tab bare). Used by
`records.exportCsv` and `routes/audit-export.ts:127-137`.

**Scenario.** A text field holds `Acme;=cmd|'/C calc'!A0;`. In a spreadsheet whose list separator
is `;` (the default of Excel in most European settings) the middle part is a cell that starts
with `=`.

**Proof.** `/tmp/claude-0/s/418002599696/scratchpad/review-f/csv1.mjs`: the product's `csvLine`
and `neutralise` write `0190-id,Acme;=cmd|'/C calc'!A0;,next column`.

**Limits.** The split on `;` was done in the test, not in a spreadsheet. The audit export was
read, not run.

**Smallest repair.** In `neutralise`, also put the `'` before a formula character that follows a
`;` or a tab inside the cell, and undo it in `restore`. Quoting the cell does not repair it.

### F5 (low): the upload scan answers "clean" when `FILES_SCAN` is missing or misspelt, and nothing says so

**Where.** `packages/server/src/adapters/scan.ts:51-52` (anything but `guardduty` is the EICAR
stand-in) and `:82-84` (the stand-in answers `clean` for every file without the test string).
`packages/server/src/health/facts.ts:41` (`REQUIRED_SETTINGS`) and `:190-201` do not name it.

**Scenario.** Production runs with a bucket and `FILES_SCAN` unset, empty, or `guard-duty`. Every
upload is marked `clean` within seconds and can be downloaded by everyone who may read the record.
The health check says "ready".

**Proof.** `/tmp/claude-0/s/418002599696/scratchpad/review-f/scan1.mjs`, no database, with
`APP_ENV=production` and a bucket set: for unset, `""`, `guard-duty`, `on` and `true` the mode is
`eicar` and a file that starts like a Windows program is `clean`. The readiness codes are
`database-unavailable, database-role-unsafe, migrations-pending, queue-lag, jobs-dead,
configuration-missing`; none is about the scan.

**Limits.** `docs/HUMAN_TODO.md:231-232` tells the owner to set it, so the setting is known owner
work; what is new is that no code refuses or reports the missing setting. Files other than images
and PDF are always sent as a download, never shown inline.

**Smallest repair.** In production with an S3 bucket set, treat a `FILES_SCAN` that is not
`guardduty` as missing configuration (`health/facts.ts`), and let `scanFile` answer `pending`
instead of `clean` there.

## 3. Offline data on a device (second part, item 1)

Read: `packages/runtime/src/offline-app/wipe.ts`, `grant.ts:150-440`, `device/crypto.ts`,
`device/format.ts:60-185` (whole), `apps/client/src/api.ts:212-240, 335-385`,
`apps/client/src/offline.ts:150-345`, the callers of every wipe in `apps/client/src/device.ts` and
`packages/runtime/src/device/boot.ts`, and THREAT_MODEL rows 198 to 201 with their residuals.
Fourteen existing test files ran and passed (section 6). No new finding.

What the code does, by case:

- **Sign-out.** The user is asked about unsent changes, the enrolment is revoked on the server,
  and all six stores are emptied for every profile of the address, also when the server does not
  answer (`api.ts:352-369`, `wipe.ts:59-62`). A wipe that IndexedDB fails deletes the database.
- **A refused session.** Copies, working sets and every `wrap` go; the queue and the grant stay
  for the same user's next sign-in (`wipe.ts:68-74`).
- **Another person signs in.** The working sets and the `wrap` of every other profile go; their
  queue stays 14 days after its last re-check (`wipe.ts:131-158`, called from `boot.ts:389, 434`
  and `offline.ts:342`).
- **Removed from the workspace, or the workspace closed.** `device.open` and `me.get` are refused;
  the copy, the working sets and the `wrap` go (`wipeOnRefusal`).
- **A role or attribute change.** `me.get` and `offline.check` answer a new `permissionsVersion`
  (it includes the attributes hash, `procedures/me.ts:75`, `offline/check.ts:126-129`); the working
  sets go and are downloaded again under the new rights (`wipeOnPermissions`).
- **The key.** The device key lives in memory and, for offline use, sealed as `wrap` under the
  offline key, which is made on the device and cannot be read out. Every wipe above that ends
  access takes the `wrap`. What a late write of another tab leaves behind is sealed text without a
  key on the device.

**Overlap with the keeper's pull request 216** (`claude/keeper-repairs-4-c`, read as a diff):

- It changes `namesSomebodyElse` in `offline-app/binding.ts` to ask who owns the query client
  (`ownerOf`, new in `data/cache.ts`) before the stored `me`, adds `owner` to `OfflineRuntime`, and
  makes `RuntimeDataProvider` read and write through offline use only while its own `me` names
  that owner. That is the case of two users in one browser: a sign-in in another tab while this
  tab still shows, queues or sends for the first user. On main the check reads only the stored
  `me`, which is empty while it is read anew. **Nothing about that case is reported here.**
- It also changes `device/boot.ts:353-378`: a browser that wrongly says "offline" no longer skips
  `device.open` when the offline grant opens nothing, so a refusal still wipes. Not reported here.

Left open by design and written in THREAT_MODEL (not findings): inside the window an unlocked
device shows what its user could read; a kept queue can be opened by whoever can run scripts in
that browser profile; a device that never connects keeps its sealed rows.

## 4. Checks that were run and passed

- **Run 3**, `egress1.mjs`: 43 address forms through `isPublicAddress` and 25 URLs through
  `checkUrl`, the socket resolver with mixed answers. All refused as they should be.
- **Run 7**, crafted files into `readSource` of `packages/intake-files`
  (`/tmp/claude-0/s/418002599696/scratchpad/review-f/intake/make.mjs` and `child.mjs`). My limits:
  90 s and a 2 GB heap for each file. 21 files: a zip of one 480 MB table, zips six deep, 19 000
  entries, a sheet of 4.9 million empty cells, one long text shared by 4 million cells, entities
  that expand and one that names a local file, a cell at the last address of a sheet, row numbers
  that go backwards, JSON two million deep, 190 000 different long keys, keys named `__proto__`
  and `constructor`, an open quote of 48 MB, 12 million separators, 50 MB of zero bytes, noise, a
  folded vCard line of 40 MB, 1.2 million empty cards, lone surrogates. **The slowest took 2.6 s
  and the largest 220 MB.** Each was refused with a code, or read as a small table. The
  `__proto__` keys became column names and changed no prototype.
- **Run 8**, `deploy1.mjs`: `DEPLOY_MODE=test` against 19 settings. It is refused with `APP_ENV`
  spelt as production in any case or spacing, with a local or missing `APP_ENV`, and with a tenant
  domain that is not a shared platform domain. It is honoured with `APP_ENV=prod` or
  `production-eu`: those are plain names to the rule, and the mode still needs a shared platform
  domain, so this is not a finding.

## 5. Suspicions, not proven

- **S1, native `fetch` past the guard on Workers.** Under `workerd` the native function may be
  reachable past the guard in `runtime/core.mjs`, which would pass the guard's call count. The
  outbound Worker (read: its host rule is strict) and `subRequests` would still bound it. Cannot
  be run here.
- **S2, limiter key from a list in the edge header.** `middleware/client-ip.ts:89-90`: with
  `CLIENT_IP_HEADER` set, `clientIp` takes the first entry of a comma list. Run 6 (`limiter1.mjs`)
  shows the mechanism: with a limit of 5, 200 requests whose header is `<chosen>, <real>` are
  refused 0 times; with one value 195 times. `trustedClientIp` refuses such a list. It matters
  only behind an edge that appends to that header instead of overwriting it; no such edge is
  shown, so this stays a suspicion. Repair if wanted: take the last entry, or refuse a list as
  `trustedClientIp` does.
- **S3, print and report files started in a support session.** Read only: the job builds as the
  member with no staff id. The request that asks for the file is audited with both identities. Not
  run (it needs the object store and a renderer).
- **S4, the compile walk.** `compile.ts` refuses `eval`, `Function` and `import` by name; that is
  easy to pass, and the file says the sandbox is the boundary. Named so nobody leans on it.

The first part's suspicion about the upload scan became F5, and the one about jobs from a support
session became F4.

## 6. Existing tests run for the lines that stood by reading

Each file alone, under the lock. All passed unless the table says otherwise.

"Run" in section 1 means that at least one test that exercises the line ran and passed, not that
every test of the track ran. 45 files, 1 576 tests, 0 failed.

| For | Test file | Passed |
| --- | --- | --- |
| Offline on a device | `packages/runtime/test/offline-app/wipe.test.ts` | 61 |
| | `packages/runtime/test/offline-app/grant.test.ts` | 31 |
| | `packages/runtime/test/offline-app/binding-session.test.ts` | 22 |
| | `packages/runtime/test/offline-app/idb-queue.test.ts` | 19 |
| | `packages/runtime/test/offline-app/identity.test.ts` | 8 |
| | `packages/runtime/test/offline-app/window.test.ts` | 5 |
| | `packages/runtime/test/offline-app/at-rest.test.ts` | 2 |
| | `packages/runtime/test/device/boot-offline.test.tsx` | 35 |
| | `packages/runtime/test/device/wipe-fails.test.tsx` | 20 |
| | `packages/runtime/test/device/wipe.test.tsx` | 12 |
| | `packages/runtime/test/device/store-session.test.ts` | 3 |
| | `apps/client/test/offline-start.test.ts` | 48 |
| | `apps/client/test/sign-out.test.ts` | 19 |
| | `apps/client/test/refuses-user.test.ts` | 18 |
| T21B | `packages/server/test/isolation/offline.test.ts` | 9 |
| T10A | `packages/permissions/test/matrix/part-10a.test.ts` | 145 |
| | `packages/server/test/isolation/print.test.ts` | 17 |
| | `packages/server/test/print/email.test.ts` | 10 |
| | `packages/server/test/print/outputs.test.ts` | 9 |
| | `packages/server/test/print/cleanup.test.ts` | 9 |
| | `packages/server/test/print/render.test.ts` | 8 |
| T10B | `packages/permissions/test/matrix/part-10b.test.ts` | 353 |
| | `packages/server/test/reports/export.test.ts` | 12 |
| | `packages/server/test/reports/as-person.test.ts` | 9 |
| | `packages/server/test/isolation/reports.test.ts` | 5 |
| T10D | `packages/server/test/crm-template.test.ts` | 6 |
| | `packages/server/test/print/crm-quote.test.ts` | 6 |
| | `packages/server/test/crm-template-reach.test.ts` | 5 |
| T19W | `packages/server/test/workspace/host.test.ts` | 19 |
| | `packages/server/test/workspace/session.test.ts` | 13 |
| TDEP | `packages/server/test/tenant-domain/deploy-mode.test.ts` | 65 |
| | `packages/server/test/tenant-domain/deploy-mode-review.test.ts` | 52 |
| | `packages/server/test/tenant-domain/production.test.ts` | 37 |
| TDSN | `packages/server/test/design/settings.test.ts` | 13 |
| | `packages/server/test/isolation/theme-public.test.ts` | 10 |
| | `packages/server/test/design/review.test.ts` | 5 |
| TPERF | `packages/server/test/isolation/client-functions.test.ts` | 22 |
| | `packages/records/test/scope-index-review/agreement.test.ts` | 6 |
| | `packages/records/test/scope-index-review/implies.test.ts` | 3 |
| TOBX | `packages/server/test/adapters/scrub.test.ts` | 26 |
| | `packages/server/test/request-path/route-limiter.test.ts` | 19 |
| | `packages/server/test/isolation/health-ready.test.ts` | 1 |
| TIMPFB | `packages/server/test/isolation/kept-files.test.ts` | 199 |
| TIMPV1 | `packages/server/test/intake/sources/pipedrive-connector.test.ts` | 99 |
| | `packages/server/test/intake/sources/harden.test.ts` | 81 |

The three T10D tests pass and do not cover finding F3: none has one seller write on another
seller's quote.

Not run, although they exist: the tests of the egress gate, the script sandbox, the file
procedures, the CSV procedures and the import job. The lock was shared with five other reviewers
and one full `pnpm verify`, and a queue of mine was stopped twice at its time limit; these tests
cover lines that are not owed in this review.

## 7. Not looked at

- `auth/signin-hooks.ts` (TDEP, 1 102 lines), `offline/settings.ts`, the platform migration with
  the design definer function and the public pack routes, the scoped-read code of TPERFS03, the
  store's own `thenBy` code: judged by their tests only.
- Most of the client's offline code line by line: `offline-app/binding.ts` (1 292 lines),
  `workset.ts` (1 445), `device/store.ts`, `persist.ts`, `live.ts`. Their tests ran.
- `packages/intake`, `intake/ai-map*`, `intake-setup/`, the Pipedrive source, the rest of
  `intake/sources/run.ts`. None is called by a procedure or a job on main.
- Connectors of type `http`, the knowledge crawl, `adapters/files.ts`, `file-jobs.ts`,
  `object-store.ts` after line 520, the widget's upload.
- The 12 plan reviews (skipped, see the top).
- Nothing on `workerd`, no spreadsheet program, no browser suite, no outside service.
