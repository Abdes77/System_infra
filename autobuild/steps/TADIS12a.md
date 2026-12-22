# TADIS12a · From a receipt to one record

- Mark: free. Requirements: Q41.1627, Q41.1628. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1627 Q41.1628`

## Outcome

One function takes a receipt and ends with exactly one record of the bound type, its origin, its day count and everything the
record has no place for kept sealed, whatever is killed, repeated or deleted in between.

## Read

- autobuild/SPEC.md: Q41.1605 rule 5, Q41.1627, Q41.1628, Q41.1629
- `packages/server/src/inbox/ingest.ts` lines 715 to 760 (`createOnce`: the pattern of ids first; not exported, do not edit it)
- `packages/records/src/contract.ts`: `RecordStore`, `CreateInput`, `UpdateInput`, `ConflictError`, `QueryLimitError`
- `packages/server/src/advertising/leads/{binding,receipts,map-fields}.ts`,
  `packages/server/src/origins/{store,count,clean}.ts`, `packages/server/test/advertising/leads/support.ts`
- `packages/server/src/workflows/principal.ts` (`principalOf` with a role)
- `packages/server/test/advertising/leads/attacks/role.json`, `foreign-ids.json`

## Owns

- `packages/server/src/advertising/leads/write.ts`
- `packages/server/test/advertising/leads/write.test.ts`
- `packages/server/test/advertising/leads/write-stops.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `writeReceipt(db, receiptId, ctx: LeadContext, now)` → `{ outcome: 'done' | 'again' | 'waiting' | 'skipped', … }`;
  `LeadContext { binding, roleId, country, unnamed, timeZone: string | null }` is given by the caller (TADIS12b loads it). It
  raises no alarm: it answers the code. Order of Q41.1627, each step with its own transaction:
- 1 **Claim**: lock the receipt; go on only from `new`, `waiting`, `writing`; under an advisory lock per person key (SHA-256 of
  tenant, kind and normalized e-mail or number) another receipt in `writing` with the same key means `again` after 5 seconds,
  for at most 10 minutes; write `writing`, `person_keys`, `attempts + 1`. 2 **Find**: `leadRoleFits` now, then the role's store
  through `leadStore`: `eq` on `email`, else on `phone`, limit 2; exactly one hit counts; none, two, or a `QueryLimitError`
  means a new record. **Two people are never joined by a guess.** 3 **Fix**: `type_id`, `record_id`, `command_id`, `matched` are
  written only where `record_id` is still null, and what then stands in the row is used.
- 4 **Write**: new: read first; not there: `create` with id and command id; after an error read again, there means done.
  `id_taken` or `NotFoundError` with `matched` false while the role fits: it was made and then deleted, so the receipt ends
  `done` without origin, `left_box` or count. Found: `update` of **empty** fields only, a version conflict tried 3 times; the
  found record gone or unreadable, or `type_id` no longer the bound type and nothing made yet: clear the three columns and begin
  at 2.
- 5 **Finish**, one transaction, only from `writing` **and only while `record_id` is still the one this run wrote** (else begin
  at 2, or stop when it is `done`): `writeOrigin` with source `ad_form`, the receipt's id as source key, consent `unknown`, the
  platform's ids in `externalIds` and **our ids null** (a legal state: Q41.1605 rule 5 looks them up later; TADIS12b puts
  `recordOrigin` in this place) and the zone, which also counts the lead; state `done`; `fields_box`, `person_keys`, `click_id`
  null; every value of the lead that is **not in the record now** sealed into `left_box`, all of them when the role may not
  change a found record; event `advertising.lead.received { receiptId, accountId, platform, typeId, recordId }`.
- `parkReceipt(db, actor, { receiptId, reason, code, now })`: `waiting` with `unbound`, `role`, `billing`, `required`.
  `ForbiddenError`, `role_gone`, a role that no longer fits: `role`. A `ValidationError` of one field: that field goes to
  `left_box` and the write is tried once without it; a missing required field: `required`. Nothing is ever dropped.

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
- A choice of yours: one line `- TADIS12a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `write.test.ts` on the CRM template: new, found by e-mail, by phone, two hits, a filled field that differs, `sales` finding a
  record it may not change, no name, a refused field, a required field missing, a receipt of another tenant
- `write-stops.test.ts`: a stop (a seam that throws, and the connection ended) before and after each of the five steps, then the
  repeat; two workers; the record deleted between any two steps with `origins.clean` run or not; the role widened, conditioned,
  deleted, the bound type swapped, each between any two steps: records made twice 0, lost 0, brought back 0, `left_box` and
  record together hold every value
- 20 receipts of one person at once give one record
- these pass: `pnpm test packages/server/test/advertising/leads/write.test.ts
  packages/server/test/advertising/leads/write-stops.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS12a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS12a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS12a.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS12a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS12a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The job, loading the context, alarms, billing, the names of ads (TADIS12b). The report (TADIS14a).

## Review

Written as which role, into which record. Draw the states and find a kill or a deletion after which a person is lost, doubled or
brought back, or two people are joined. The Fable review of TADIS12b reads `write.ts` again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
