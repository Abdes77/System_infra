# TADIS05a · Origins: writing and reading the row

- Mark: free. Requirements: Q41.1605, Q41.1606, Q41.1607, Q41.1608, Q41.1629. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1605 Q41.1606 Q41.1607 Q41.1608 Q41.1629`

## Outcome

A row that says how a record's person arrived can be written once, with exactly one first row per record, and read only by
someone who may read the record. It works for every source, without any advertising.

## Read

- autobuild/SPEC.md: Q41.1603, Q41.1605 to Q41.1608, Q41.1629
- `packages/db/migrations/tenant/4151_record_origins.sql`
- `packages/server/src/comments/store.ts` lines 85 to 106 (one answer for unreadable, hidden and gone)
- `packages/server/src/money/entities.ts` lines 255 to 275 (an advisory lock in a transaction)
- `packages/server/test/advertising/leads/attacks/landing.json`, `foreign-ids.json`
- `packages/server/test/schedule/support.ts` (a tenant on the CRM template)

## Owns

- `packages/server/src/origins/store.ts`
- `packages/server/src/origins/count.ts`
- `packages/server/test/origins/count.test.ts`
- `packages/i18n/test/i18n.test.ts`
- `packages/server/src/origins/read.ts`
- `packages/server/src/origins/sources.ts`
- `packages/server/src/origins/sources.json`
- `packages/server/src/origins/address.ts`
- `packages/server/test/origins/store.test.ts`
- `packages/server/test/origins/read.test.ts`
- `packages/server/test/origins/sources.test.ts`
- `packages/server/test/origins/support.ts`
- `packages/i18n/locales/en.json`
- `packages/i18n/locales/ar-XB.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `store.ts`: `writeOrigin(tx: TenantWriteTx, row: OriginRowInput): Promise<{ id; first; repeated }>`. The input holds the
  finished columns (source, sourceKey, at, landedAt, platform as text or null, our ids or null, `externalIds`, `platformLeadId`,
  `clickIds`, `utm`, `landing`, `referrerHost`, `country`, `consent`). It is the layer below `recordOrigin`, which TADIS05c adds
  on top (it reads the landing address and finds the ad); **do not name or export a `recordOrigin` here**, and say in the head
  comment that a caller outside this folder waits for it.
- The tenant is the transaction's. A repeat (same record, source, source key) writes nothing and answers `repeated`. An advisory
  lock on tenant, type and record, then the unique index: of 20 calls at once with one key one row, with 20 keys 20 rows and
  exactly one `is_first`.
- **The count is part of the row** (Q41.1629: a new origin row whose platform is known counts one lead, whatever its source; the
  spec tells only the lead job of it). `writeOrigin` also gets `timeZone: string | null`, and `count.ts` counts in the same
  transaction when this is the first row of that record **for that platform**: day of `at` in the zone, without one in UTC, kept
  in `counted_day`; unknown keys are `''`. Nobody else counts. `moveCount(tx, …)` moves one lead from old keys to new ones and
  never below 0 (TADIS05c uses it). A repeat counts nothing.
- Consent (Q41.1606): with `denied` neither click id nor landing nor referrer is stored, and of `utm` only `source`, `medium`,
  `campaign`. `setOriginConsent(tx, { typeId, recordId, consent })` answers the number of rows; `denied` empties the same
  columns of all rows of the record; a later `granted` brings nothing back.
- `address.ts`: `landingText(url)` is host and path, at most 500 characters, **never the query or the fragment** (they can hold
  a person's data) nor a user name; `referrerHost(url)` the host only. Both answer null for what is no http(s) address and never
  throw.
- `sources.json`: `[{ "key": "ad_form", "labelKey": "origins.sources.adForm" }]` with its text in
  `packages/i18n/locales/en.json` ("Advertising form"), then `pnpm i18n:test-language`; `origins` also goes to the end of the
  exact list of namespaces in `packages/i18n/test/i18n.test.ts`. `sources.ts` checks a key; an unknown source is a `TypeError`.
  The tests add a source of their own through a seam that only tests use, and take it from the call to the reading.
- `read.ts`: `originOf(store: RecordStore, db, typeId, recordId): Promise<OriginView | null>` reads the record with the
  **caller's own store first**; unreadable, hidden, deleted, malformed id: `NotFoundError`, one answer for all. Then the first
  row and the number of later ones: `{ source, at, landedAt, platform, campaign, adGroup, ad, utm, landing, consent, hasClickId,
  others }`. `campaign`, `adGroup`, `ad` are the names; they stay null until TADIS05c joins them. **A click id, a platform's
  lead id and an account number are never returned.** `originsForResults(tx, typeId, recordId)` answers whole rows for the
  server only; its comment says that no procedure may hand it on. There is no function that lists origins without a store.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS05a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `store.test.ts`: the 20 calls at once, a repeat, a second source, each consent, a key of 201 characters refused, a tenant
  without any advertising
- `count.test.ts`: a website lead with a platform counts, one without does not; a second row of the same platform does not, of
  another platform does; a day in two zones; 20 calls at once count once
- `read.test.ts` on the CRM template: a role that may not read the type, a record of another tenant, a deleted record and an id
  of nobody give the same error; no answer holds a click id (search the JSON)
- these pass: `pnpm test packages/server/test/origins/store.test.ts packages/server/test/origins/count.test.ts
  packages/server/test/origins/read.test.ts packages/server/test/origins/sources.test.ts`, `pnpm test packages/i18n`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS05a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS05a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS05a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS05a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS05a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Reading click ids and markers out of an address, our ids of the ad and its names, the recipe in HOWTO: TADIS05c. Deleting and
  keeping: TADIS05b. Any procedure: TADIS15a.

## Review

`read.ts` decides who may see where a person came from; the Fable review of TADIS15b reads it again. Try to learn from any
answer or its timing whether a record exists.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
