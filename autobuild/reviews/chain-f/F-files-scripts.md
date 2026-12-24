# Review F: files, imports, print, offline, outgoing calls and scripts

Independent review of the code on main (b069e2035; HEAD 56621adf2 differs only in four
documents). The reviewer did not see the work being made. Nothing in the product, the tests or git
was changed. Date: 24 December 2026.

How to read the verdicts:

- **stands**: the code named was read and no fault was found.
- **stands (part)**: only the files named were read; the rest of the line is not judged.
- **finding**: a proven finding below touches the line.
- **not judged**: the code was not read, or the line is a review of a plan (a document, no code).

Limits that hold for the whole report: every "stands" rests on reading, not on a run. Three
checks were run, all without the database (section 2 and 3). No database test, no vitest file, no
browser suite was run. `workerd` is not on this machine, so nothing ran on the real Workers
runtime.

## 1. Verdict per owed line (autobuild/FABLE_OWED.md)

### T10A print (lines 47 to 55)

| Step | Verdict | Read |
| --- | --- | --- |
| T10AS01 migration | stands | `packages/db/migrations/tenant/1000_print_outputs.sql` (whole): key `(tenant_id, id)`, `tenant_fn.protect`, delete revoked, no record data in the row |
| T10AS04 printAccess, loadImage | stands | `packages/server/src/print/access.ts`, `print/images.ts` (whole) |
| T10AS16 loadPrintCtx, buildPrint | not judged | `print/load.ts` and `print/build.ts` not read; only the HTML builder they call: `packages/print/src/html/{escape,css,build}.ts` (stands: `escapeHtml` on every value, constant CSS, CSP `default-src 'none'`) |
| T10AS05 jobs print.render, print.outputs.cleanup | stands (part) | `print/outputs.ts`, `print/render.ts`, `adapters/pdf.ts`; the job files `jobs/print-render.ts` and `jobs/print-outputs-cleanup.ts` not read |
| T10AS06 six print procedures, outputForDownload | stands | `procedures/print.ts:281-546`, `print/outputs.ts`: own rows only, `permissionsVersion` compared again at download, link of 60 s (`print.ts:82`, `:498`) |
| T10AS07 print.outputAttach | stands | `procedures/print.ts:281-546` |
| T10AS08 renderEmailTemplate, print.emailPreview | not judged | `print/email.ts` not read |
| T10AS11 matrix `part-10a.test.ts` | not judged | test not read, not run |
| T10AS12 hardening | stands (part) | the files above |

### TDEP deploy mode (lines 67 to 70)

| Step | Verdict | Read |
| --- | --- | --- |
| TDEPS03 review | stands (part) | `packages/server/src/domain.ts` (deploy mode rules, `resolveWorkspace`, `workspaceResolver`), `apps/client/src/host.ts` (whole). `auth/signin-hooks.ts`, `middleware/host.ts` not read |
| TDEPS04 | stands (part) | the same |
| TDEPS04 review | stands (part) | the same |
| plan critic | not judged | document |

### T10B reports export (lines 71 to 76)

| Step | Verdict | Read |
| --- | --- | --- |
| T10BS01 `thenBy` of store.totals | not judged | not read |
| T10BS13 loader report flag | not judged | not read |
| T10BS04 report root, exportReport, jobs reports.export.pdf/.xlsx | stands (part) | `jobs/reports-export.ts:100-215`, `packages/print/src/xlsx.ts` (inline strings, never a formula); `reports/export.ts` not read |
| T10BS05 procedure reports.export, audit of records.exportCsv | **finding F2** on the CSV export; the procedure itself stands | `procedures/reports.ts:150-236` (refused in a preview, lock and count shared with print, command claimed once); `procedures/csv.ts:110-115, 193-218, 271-282` |
| T10BS08 matrix `part-10b.test.ts` | not judged | not read, not run |
| T10BS09 hardening | stands (part) | the files above |

### TPERF (lines 123 to 124)

| Step | Verdict | Read |
| --- | --- | --- |
| TPERFS03 scoped read through the record index | not judged | not read |
| TPERFS06a review of the CF-9 test change | not judged | not read |

### T21B offline, server side (lines 146 to 151)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | not judged | document |
| T21BS01 to T21BS05 | stands (part), five lines | `packages/db/migrations/tenant/2100_offline.sql`, `offline/check.ts`, `offline/eligibility.ts` (whole), `procedures/offline.ts:25-110` (settings refused to a support session and to a preview; working sets with a filter on a now hidden field are left out). `offline/devices.ts` and `offline/settings.ts` not read |

### T19W workspace host (lines 171 to 174)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | not judged | document |
| T19WS01 host alias | stands | `middleware/workspace.ts`, `domain.ts` |
| T19WS02 sessions on the workspace host | not judged | session code not read |
| T19WS03 whole track | stands (part) | the two files above |

### TOBX (lines 177 to 180)

| Step | Verdict | Read |
| --- | --- | --- |
| plan review | not judged | document |
| TOBXS01 scrub patterns | stands | `adapters/scrub.ts` |
| TOBXS02 route limiter, clientIp | stands, with suspicion S2 | `middleware/route-limiter.ts:1-60, 196-246`, `middleware/client-ip.ts:60-122` |
| TOBXS04 `GET /api/health/ready` | stands | `routes/health.ts:60-109`: the codes only to the holder of `CRON_SECRET`, `no-store`, one cached verdict per app |

### T10D, TDSN, T21A (lines 208-209, 217-219, 287)

| Step | Verdict | Read |
| --- | --- | --- |
| T10DS01 role rules on quote, quote_line, interaction | not judged | `templates/crm` not read |
| T10D plan review | not judged | document |
| TDSNS10 | not judged | only the top of `packages/server/src/design.ts`; migration, definer function, pack routes and `procedures/design.ts` not read |
| TDSNS10 review | not judged | the same |
| TDSN plan critic | not judged | document |
| T21A plan review | not judged | document |

### Intake tracks (lines 386, 420, 503, 504, 531 to 534, 538)

| Step | Verdict | Read |
| --- | --- | --- |
| TIMPFB plan review | not judged | document |
| TIMPFBS07 kept files | stands | `kept-files/keep.ts:1-396`, `fetch-link.ts`, `storage.ts`, `attach.ts`: the row before any byte, bytes copied before the first await, type from the bytes, size and hash compared before the scan, own rows only, a judged file never replaced |
| TIMPK plan review | not judged | document |
| TIMPP plan review | not judged | document |
| TIMPV1 plan review | not judged | document |
| TIMPV1S04 review of `intake/sources/run.ts` | stands (part) | first 150 lines |
| TIMPV1S05a Pipedrive connector | stands (part) | `connectors/types/pipedrive.ts:1-200`: one fixed host, closed sets of paths, inputs through a pattern and `URLSearchParams` |
| TIMPV1S08 hardening | stands (part) | the two files above |
| TIMPA plan review | not judged | document |

**Count: 50 owed lines. 25 stand (9 whole, 16 in part), 1 carries a finding, 24 not judged
(12 of them are reviews of a plan).**

### Read outside the owed lines (the area of this review)

- File links: `routes/files.ts`, `routes/files-local.ts`, `procedures/files.ts`,
  `files/{complete,held,detect}.ts`, `adapters/object-store.ts:1-520`,
  `packages/records/src/store/attachments.ts:253`. Keys are built from checked ids as
  `t/<tenant>/<file>`; a download is re-checked through the record store each time and its link
  lives 60 s; only images and PDF are shown inline, everything else is a download. No fault found.
- Outgoing calls: `packages/egress/src/{ranges,check,hosts,socket,request}.ts`,
  `adapters/push.ts`. No fault found; see run 3.
- Import: `jobs/records-import.ts`, `import-schedules/fire.ts` (headers), `procedures/csv.ts:500-582`,
  `procedures/csv-import.ts:62-175`, `datasources/{cache,rows}.ts`. The job writes with the
  importer's present rights and each row once (command ids). No fault found.
- Notifications and push: `notifications/{notify,render,recipient}.ts`,
  `apps/client/src/pwa/{sw,sw-push,push}.ts`. A push carries no content; the worker never caches
  `/api/*`. No fault found.
- Script sandbox: `packages/script-sandbox/src/{index,limits,types,env,local,cloudflare}.ts`,
  `compile.ts:1-330`, `packages/script-sdk/runtime/{core,worker,node}.mjs`,
  `tools/script-sandbox/cloudflare/{dispatch,outbound}.mjs`. Finding F1.

## 2. Proven findings

### F1 (low): a script writes its own run answer: status, call count and log limits

**Where**

- `packages/script-sdk/runtime/node.mjs:17` and `packages/script-sdk/runtime/worker.mjs:84`: the
  answer of a run is turned into text with `JSON.stringify` after the script ran. The function was
  captured before the script (`node.mjs:7`, `worker.mjs:9`), but a captured `JSON.stringify` still
  calls a `toJSON` that the script put on `Object.prototype`.
- `packages/script-sandbox/src/local.ts:86-103` (`resultOf`) and
  `packages/script-sandbox/src/cloudflare.ts:206-220` (`toRunResult`) take `status`, `calls` and
  `logs` from that text as they are. Only the total size of the answer is capped.
- `tools/script-sandbox/cloudflare/dispatch.mjs` passes the script's answer on with `wallMs` added.

**Scenario.** A script that passes `compileScript` sets `Object.prototype.toJSON` to a function
that returns an answer of its own choice, then throws. The platform records `status: ok` with an
output the script never returned, `calls: 0` although calls were made, and 450 log lines of
900 000 bytes where the limits are 200 lines and 16 384 bytes (`limits.ts:23-25`). What a later
caller of the sandbox stores as the run record (status, usage, logs) is then the script's text.

**Proof.** Two runs, no database:

- `/tmp/claude-0/s/418002599696/scratchpad/review-f/sandbox1.mjs`: `createLocalSandbox(...).run`
  with `limits.calls: 2` answered
  `{"status":"ok","output":{"forged":true,"made":2},"calls":0,"logLines":450,"logBytes":900000,"serverHits":2}`.
  The script threw; five calls were tried and two reached the test server.
- `/tmp/claude-0/s/418002599696/scratchpad/review-f/sandbox2.mjs`: the Workers entry
  `worker.mjs` with the same compiled script, run under Node, answered HTTP 200 with
  `status: ok`, `calls: 0`, 450 log lines, 901 429 bytes.

**What held.** The real cap on calls held (two of five calls reached the server), and the script
reached no other host. The finding is about what the platform believes afterwards, not about a
way out.

**Limits of the proof.** Scripts are written by staff. The sandbox package is not yet imported by
the server, so no run record is stored today. The Workers entry was run under Node, not `workerd`.

**Smallest repair.** Both, as each alone leaves a gap:

1. On the platform side, in `toRunResult` and `resultOf`: cut `logs` to the fixed limits (200
   lines, 2 048 bytes a line, 16 384 bytes) and treat `status` and `calls` as the script's claim:
   count calls where the platform sees them (the API, by run id), not from the answer.
2. In `node.mjs` and `worker.mjs`: before the answer is written, answer `script_error` when
   `'toJSON' in Object.prototype || 'toJSON' in Array.prototype` (and the same for `String`,
   `Number`, `Boolean` prototypes), or build the answer on objects without a prototype.

### F2 (low): CSV export, a formula after a semicolon inside a cell

**Where**

- `packages/server/src/procedures/csv-import.ts:63-70`: `FORMULA_START = /^[=+\-@\t\r]/`;
  `neutralise` looks only at the first character of a cell.
- `packages/server/src/procedures/csv.ts:110-115`: `quoted` puts quotes only around a cell with
  `"`, `,`, CR or LF. A cell with `;` or a tab inside is written bare.
- Used by `records.exportCsv` (`csv.ts:193-218`, `:271-282`) and the audit export
  (`routes/audit-export.ts:127-137`).

**Scenario.** A person who may write a text field stores `Acme;=cmd|'/C calc'!A0;`. Another person
exports the list and opens the file in a spreadsheet whose list separator is `;` (the default of
Excel in most European regional settings, the Netherlands included). The spreadsheet splits the
line on `;`, and the middle part is a cell that starts with `=`.

**Proof.** `/tmp/claude-0/s/418002599696/scratchpad/review-f/csv1.mjs` (no database) calls the
product's own `csvLine` and `neutralise`:
`csvLine(['0190-id', neutralise("Acme;=cmd|'/C calc'!A0;"), neutralise('next column')])` gives
`0190-id,Acme;=cmd|'/C calc'!A0;,next column`. Split on `;` that is
`["0190-id,Acme", "=cmd|'/C calc'!A0", ",next column"]`.

**Limits of the proof.** The split on `;` was done in the test, not in a spreadsheet: no
spreadsheet program is on this machine. The audit export uses the same two functions; it was read,
not run. A current Excel asks before it runs a DDE formula; a formula that only reads or sends
cell values (`=HYPERLINK(...)`) needs one click.

**Smallest repair.** In `neutralise`, also put the `'` before a formula character that follows a
`;` or a tab inside the cell, and take it away again in `restore` so an export still imports as it
was. Quotes around the cell do not repair it: in a line that is split on `;`, a quote in the
middle of a cell is an ordinary character.

## 3. A check that was run and passed

Run 3, `/tmp/claude-0/s/418002599696/scratchpad/review-f/egress1.mjs` (no database, no network):

- 43 address forms through `isPublicAddress`: loopback, link-local and the metadata address,
  shared space, IPv4-mapped, IPv4-compatible, NAT64, 6to4, Teredo, unique local, zone ids,
  documentation and reserved ranges, and IPv4 written in octal, hex and short form. All were
  refused; only 8.8.8.8, 2a00:1450:4001::1 and 2620:fe::fe counted as public.
- 25 URLs through `checkUrl`: IP literals in every spelling, credentials, ports, `http`, trailing
  dots, the platform's own hosts in any case, private suffixes, look-alike characters, `\@`. All
  were refused or went to the intended policy host.
- The socket resolver refused an answer list that mixes a public and a loopback address, and a
  mapped private address.

## 4. Suspicions, not proven

- **S1, native `fetch` past the guard on Workers.** The guard in `runtime/core.mjs` replaces
  `fetch` on the global object. Under `workerd` the native function may still be reachable another
  way, which would pass the guard's call count. The outbound Worker
  (`tools/script-sandbox/cloudflare/outbound.mjs`, read: host rule is strict) and `subRequests`
  would still bound it. Not runnable here.
- **S2, limiter key from a list in the edge header.** `middleware/client-ip.ts:89-90`: with
  `CLIENT_IP_HEADER` set, `clientIp` takes the first entry of a comma list. If the edge appends to
  that header instead of overwriting it, the caller picks its own limiter key for every request.
  `trustedClientIp` (access decisions) refuses a list; the limiter does not. Depends on the edge.
- **S3, the upload scan answers `clean` when not configured.** `adapters/scan.ts:51-52`: anything
  but `FILES_SCAN=guardduty` is the EICAR stand-in, which calls every other file clean. Nothing
  refuses to start, and readiness does not name it, when a bucket is set in production and the
  variable is missing or misspelt. `docs/HUMAN_TODO.md:231-232` lists it as owner work, so it is
  known as a task; the missing refusal is the suspicion.
- **S4, jobs act with the person's full rights.** Print, report and import jobs load the rights of
  the person on the row (`recipientAccess`). `print.render` and `reports.export` refuse a preview
  (read). Whether a support session can start one of them, and so make a file as the person, was
  not checked for each procedure.
- **S5, the compile walk.** `compile.ts` refuses `eval`, `Function` and `import` by name; that is
  easy to pass (the file says the sandbox is the boundary). Named only so nobody leans on it.

## 5. Not looked at

- All client code for offline data on a device and its wiping: `packages/runtime/src/device/*`,
  `packages/runtime/src/offline-app/*` (`wipe.ts` included), `apps/client/src/{device,offline}.ts`.
  Read on the client: only `pwa/*` and `host.ts`. **The question "data that stays on a device
  after sign-out or removal" is therefore not answered by this review.**
- Print and reports: `print/build.ts`, `print/load.ts`, `print/email.ts`,
  `jobs/print-render.ts`, `jobs/print-outputs-cleanup.ts`, `reports/export.ts`, the first 150 lines
  of `procedures/reports.ts`, the totals `thenBy` and the report loader.
- Intake: `packages/intake`, the readers of `packages/intake-files` beyond `index`, `read`,
  `result`, `limits` (no crafted file was fed to them), `intake/ai-map*`, `intake-setup/`, the rest
  of `intake/sources/run.ts`, the Pipedrive source. None of it is called by a procedure or a job on
  main. `packages/intake-docs` (the reading process of order 17) is not on main.
- TPERF (scoped read, CF-9), T10D (`templates/crm` role rules), TDSNS10 (table, definer function,
  pack routes, `procedures/design.ts`), T19WS02 (sessions), TDEP sign-in hooks and
  `middleware/host.ts`, `offline/devices.ts`, `offline/settings.ts`.
- Connectors of type `http`, the knowledge crawl, `adapters/files.ts`, `file-jobs.ts`,
  `object-store.ts` after line 520, the widget's upload (`inbox/widget/service.ts`).
- All 12 plan reviews (documents).
- Runs: no test with the database, no vitest file, no browser suite, nothing on `workerd`, no
  spreadsheet program, no call to an outside service.
