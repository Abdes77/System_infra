# TADIS10b · Receipts and the cursor

- Mark: free. Requirements: Q41.1623, Q41.1621. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1623 Q41.1621`

## Outcome

What was accepted of one page of leads becomes sealed receipts, one job for each new one, and a moved cursor, all in one
transaction; a killed or doubled job changes nothing twice and forgets nothing.

## Read

- autobuild/SPEC.md: Q41.1602, Q41.1615 ("Held back means"), Q41.1621 points 1 to 4, Q41.1623
- `packages/db/migrations/tenant/4150_ads_leads.sql`
- `packages/server/src/connectors/secret-box.ts` (`sealSecrets`, `openSecrets`, `SecretsUnavailableError`)
- `packages/workflow` export `canonical` (`canonicalJson`); `jobEvent` in `packages/jobs/src/enqueue.ts`; `Change` in
  `packages/db/src/contract.ts`
- `packages/server/src/advertising/leads/rules.ts`

## Owns

- `packages/server/src/advertising/leads/receipts.ts`
- `packages/server/src/advertising/leads/reads.ts`
- `packages/server/test/advertising/leads/receipts.test.ts`
- `packages/server/test/advertising/leads/reads.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `receipts.ts`: `sealLead(tenantId, receiptId, fields)` and `openLead`: canonical JSON, at most 50 fields, a name at most 200
  and a value at most 2,000 characters (cut, and `cut: true` noted), control characters removed, sealed with owner
  `ads_lead:<receipt id>`. `LeadReceipt` is the row type with `readReceipt`, `lockReceipt(tx, id)`.
- `reads.ts`: `takeRead(db, actor, { platform, scopeId, formId, from, to, deep, holdSince, now })` takes the lease (60 seconds)
  of the row of `ads_lead_reads`, or goes on where a stopped one was, else null; a new read sets `asked_at` = now, `from_at`,
  `to_at` (null: to now), `hold_since`, `cursor` null, `held_back_at` null, and one that went on keeps all of them.
  `renewLease`. `endRead(tx, …)`: `last_complete_at` = the earlier of `asked_at` and `held_back_at`, `last_full_at` =
  `asked_at`, `failures` 0, `deep_at` = `asked_at` after a deep one; **only while the row has the lease and the cursor of this
  read, like `storePage`, else nothing and `{ stale: true }`**. `saveNarrow(tx, …)` keeps or clears the state of going round a
  bad lead. `restartRead` (cursor null, same `from_at`), `dropAnswer`, `noteFailure`. **`rereadFromHold(tx, { platform, scopeId,
  formId })`** clears `last_complete_at`, cursor and lease of the read that covers this form (the account's where one read
  covers the account): a read that is running then ends as `stale`, so it cannot write its own end over the new beginning. Every
  path that makes a form readable calls it (TADIS08, TADIS09b). **`last_complete_at` is the instant the read before began, never
  the time of the newest lead.**
- `storePage(db, actor, { read, accountId, accepted, refused, notTaken, heldBackAt, nextCursor, now })`, one `commitChange`:
  only while the row still has the lease and the cursor the page was asked with, else nothing at all and `{ stale: true }`;
  receipts with `on conflict do nothing` on the key of Q41.1602 (`submissionKey`); `jobEvent('advertising.lead', { receiptId })`
  for **each new row only**; `not_taken` of the forms raised; `held_back_at` lowered, never raised, **in this same
  transaction**; the cursor moved. The job's name is plain text: the job comes with TADIS12b and until then nobody takes the
  event.
- A lead with `test` true: state `test`, no fields, no job. `refused`: state `refused`, `error_code`, no fields. It decides
  nothing about whose lead it is: the caller hands over what it accepted (TADIS10c), and the head comment says so.
- Without a sealing key nothing is written, and `SecretsUnavailableError` reaches the caller, which ends the read: the lead is
  still at the platform.
- Audit row and event hold ids, codes and counts only. No log line, error or test name holds a field.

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
- A choice of yours: one line `- TADIS10b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `receipts.test.ts`: each limit on both sides, 10,000 fields, a value of 1 MB, control characters, the box opens only for this
  tenant and this receipt
- `reads.test.ts`: the same page twice; two workers on one read; a stop before the commit and one after it; LinkedIn's id twice;
  a cursor moved by another run; a stop between two pages after something was held back forgets nothing; `rereadFromHold`
  between any two pages and just before the end: the next read begins at the hold; no sealing key
- a search of audit, outbox and job payloads finds no value of a lead
- these pass: `pnpm test packages/server/test/advertising/leads/receipts.test.ts
  packages/server/test/advertising/leads/reads.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS10b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS10b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS10b.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS10b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS10b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Asking the platform, which lead counts (TADIS10c), when to read (TADIS11a, TADIS11b).

## Review

Find an order of two workers, a kill and an expired lease after which a lead is lost, stored twice, or stored without its job.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
