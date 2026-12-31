# TINB4S08 · Procedures: lead binding, lead settings, assessment, suggestions and merge

**If you review this step: do not open `autobuild/reports/TINB4S08.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

Administrators bind the assessment map and set what qualifies a lead, and members read
assessments and confirm or dismiss duplicates, through the API only (`autobuild/SPEC.md` QINB.69;
design 13 L5). In TINB's files `packages/api-contract/src/contract/inbox.ts` and
`packages/server/src/procedures/inbox.ts`, each with `effect`, its feature key and documented errors:

| Procedure | Feature, grant, effect | Input → output |
| --- | --- | --- |
| `inbox.settings.bindLeads` | `inbox.core`, `customize`, change | `{ map }` (the JSON of `templates/crm/inbox/lead-map.json`, passed by the caller) → `{ leadBinding }`; `bindLeads` of TINB4S02; issues as `VALIDATION` with the key |
| `inbox.leads.settings.get` | `inbox.ai.leads`, `customize`, read | `{}` → `{ settings, version, issues }` (`readLeadSettings`) |
| `inbox.leads.settings.set` | `inbox.ai.leads`, `customize`, change | `{ expectedVersion, settings }` → `{ settings, version }`; issues under `settings.<path>`; stale version `CONFLICT`; one `commitChange`, audit names the changed sections, never a value |
| `inbox.leads.assessment.get` | `inbox.ai.leads`, none, read | `{ leadId }` → `NOT_FOUND` unless `ctx.store.get` returns the lead; `{ leadId, values: { <assessment key>: value }, assessedAt, state: 'idle' \| 'pending' }`: values only from that row through the lead binding (a hidden field is absent), `state` from `inbox_lead_assessments` for that id only |
| `inbox.leads.assessNow` | `inbox.ai.leads`, none, spend | `{ leadId }` → `{ queued: true }`; the caller reads the lead and holds the update right on it (`mayWrite` of `@erp/records`, else `FORBIDDEN`); at most 10 per lead per UTC day (`countDailyKey('inbox-assess-now:<tenant>:<lead>', 10)` of `packages/server/src/ai-limit.ts`, T13E, which adds the day; else `VALIDATION` `inbox_assess_limit`); meta `quota: 'ai.tokens_month'` as `ai.ask` and `aiBuilder.propose` carry it, with the procedure in `QUOTA_SITES`; queues `job.inbox.leads.assess` |
| `inbox.leads.suggestions.list` | `inbox.core`, none, read | `{ state?: 'open', cursor?, limit? (≤ 50) }` → rows `{ id, reason, keyKind, state, createdAt, betweenStrangers, leads: [row, row] }` (`betweenStrangers`: `TINB4-common.md` section 5, 4, by TINB4S04's function, one statement for the page) only for suggestions whose two leads `ctx.store.getMany` returns (others left out without a sign); keyset on `(created_at, id)` under TINB's F-19 rule as `unreadLeads` of `inbox/leads.ts` keeps it: the next cursor names only a returned row, and a scan of at most `UNREAD_SCAN_MAX` rows ends the page; no key value |
| `inbox.leads.suggestions.accept` | `inbox.core`, none, change | `{ id, keepId, strangersConfirmed? }` → `{ id, state: 'merging' }`; `startMerge` (TINB4S04) with the caller as `decidedBy`, which also records whom the member confirmed as one person; a suggestion between strangers without `strangersConfirmed: true` is `VALIDATION` `inbox_leads_strangers`, nothing written |
| `inbox.leads.suggestions.dismiss` | `inbox.core`, none, change | `{ id }` → `{ id, state: 'dismissed' }` (with `decided_by`, `decided_at`; the suggestion's rows of `tenant.inbox_identity_confirmations`, which a restore can leave, go in the same change) |
| `inbox.leads.merge` | `inbox.core`, none, change | `{ keepId, mergeId }` → `{ suggestionId, state: 'merging' }`; `startMerge` with reason `member` when the pair has no suggestion; with one between strangers it is refused as in `accept` (`strangersConfirmed?` here too) |

Rights, through the caller's own store as TINB's member procedures decide them: a suggestion or a
merge needs both leads returned by `ctx.store.get` (else `NOT_FOUND`, also for another tenant's id)
and the update right on both (`mayWrite`, else `FORBIDDEN`), checked before any write; a lead
already merged, a pair of one lead or a `keepId` outside the pair is `VALIDATION`
(`inbox_leads_merged`, `inbox_leads_same`, `inbox_leads_keep`, and above `inbox_leads_strangers`); merging without a lead binding is
`VALIDATION` `inbox_leads_not_bound`. Catalog keys for the new codes in
`packages/server/src/inbox/locales/en.json`.

Also: each new procedure's isolation entry in `packages/server/test/isolation-inputs/inbox.ts`
(B's lead or suggestion ids answer `NOT_FOUND` and change nothing of B; the world gives each
tenant a lead binding and a suggestion); the three read procedures added to the read list and
`inbox.leads.assessNow` to the spend list of `packages/server/test/billing-stage/matrix.test.ts`;
`inbox.leads.assessNow` in the list of `ai.tokens_month` in `packages/api-contract/src/quota.ts` (the
check `quota-sites`); four rows in the procedure table of `docs/ARCHITECTURE.md` section 10 ("## 10.
API contracts", read by `packages/api-contract/test/contract.test.ts`), after the TINB3 rows (the last
`| `inbox.` rows of that section, lines 2287-2289) and in their format:
`` `inbox.settings` `` (`bindLeads`), `` `inbox.leads.settings` (feature `inbox.ai.leads`, grant `customize`) ``,
`` `inbox.leads` (feature `inbox.ai.leads`, no grant) `` (`assessment.get`, `assessNow`) and
`` `inbox.leads` (feature `inbox.core`, no grant) `` (`suggestions.*`, `merge`). Existing procedures
do not change (the check `contract` of `pnpm check` refuses a change), and none of the new ones is
`publicApi`. Your report lists the three
screens of `autobuild/SPEC.md` "Screens for later" as `UI_DEFERRED:` lines (rule 16); the one of the
suggestions adds: for `unverified_channel_key` the screen says that a website visitor only typed the
key, so the two may be strangers, and that confirming lets the AI use both sides' messages; for a row with
`betweenStrangers` it says that both are known people and that a website visitor, or what one of them wrote,
is the only link, and it asks for a confirmation of its own (`strangersConfirmed`).

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.69, "Screens for later"; `docs/design/part-36.md` 13 L5, L7
- `packages/api-contract/src/contract/inbox.ts`; `packages/server/src/procedures/inbox.ts`
- `packages/server/src/inbox/ai/drafts.ts` (`mayWrite` before a system-store write), `packages/server/src/inbox/leads.ts` (`readable`, `unreadLeads` and F-19), `packages/server/src/ai-limit.ts` (`countDailyKey`), `packages/api-contract/src/quota.ts`
- `packages/server/src/inbox/leads/{binding,settings,merge,jobs}.ts`; `TINB4-common.md` section 5
- `packages/server/test/procedures/inbox-ai.test.ts` (the test shape); `packages/server/test/isolation-inputs/inbox.ts`; `docs/HOWTO.md` "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/inbox.ts`, `packages/api-contract/src/quota.ts` (one path), `packages/server/src/procedures/inbox.ts` (additions); `packages/server/src/inbox/leads/api.ts` (new: the handlers' logic)
- `packages/server/test/procedures/inbox-leads.test.ts` (new); `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/billing-stage/matrix.test.ts` (names in the lists)
- `packages/server/src/inbox/locales/en.json` (error keys); `docs/ARCHITECTURE.md` section 10 (four rows); `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S04, S06, S07a, S07b; `packages/server/test/procedures/inbox.test.ts`,
  `inbox-admin.test.ts`, `inbox-ai.test.ts`, `inbox-channels-2.test.ts` and
  `isolation/procedures.test.ts` keep passing as they are. Every frozen file; `e2e/**`.

## Interfaces

**From the build of TINB4S04 (its report, "For the next steps"):** `startMerge` refuses with `inbox_leads_same`, `inbox_leads_merged`, `inbox_leads_keep`, `inbox_leads_strangers`, `inbox_leads_merging` (another merge is moving one of the leads now) and, without a member, `inbox_leads_member`. Only `inbox_leads_merged` has a catalog text; add the others a caller can meet. `betweenStrangers(tx, ids)` answers a page in one statement. `suggestions.dismiss` must set `decided_by`: that is what blocks automatic merges of the pair.

- Consumes `bindLeads`, `readLeadBinding`, `readLeadSettings`, `parseLeadSettings`, `startMerge`,
  the job names, `inboxRecords`.
- Spec names corrected to the code: procedures are declared in the contract with `procedure({
  feature, scope: 'tenant', grant?, effect })`; isolation inputs live in
  `packages/server/test/isolation-inputs/inbox.ts`.

## Reuse and port (builder rules 14 and 15)

- Reuse before port: TINB's procedure files and error mapping, `mayWrite` (the update right
  without a write, TINB3S08), `countDailyKey` (the daily counter under any key, on main since T13E)
  and the quota meta (T06C); no new counter table and no second policy check. Nothing is ported. Lines at the end of `docs/DECISIONS.md`:
  `- TINB4 (18 December 2026), TINB4S08: reuse existing mayWrite of @erp/records instead of a second
  rights check for the update right on both leads: ...` and `... TINB4S08: reuse existing
  countDailyKey (ai-limit.ts, T13E) and the quota ai.tokens_month (T06C) instead of port or a new
  counter table for the assessNow limit: ...`.
- The reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it
  `packages/server/test/procedures/inbox-leads.test.ts` passes, under
  the CRM roles: bindLeads round trip and each refusal; settings round trip, version conflict,
  16,385 bytes refused; `assessment.get` without a hidden field and `NOT_FOUND` for an unreadable
  lead; `assessNow` queues, `FORBIDDEN` without the update right, the eleventh call of a day
  refused; `suggestions.list` leaves out a pair with an unreadable lead, and its cursor never names
  an unreturned row (a page of unreadable pairs ends at the scan cap); accept, dismiss and merge
  need the update right on both leads (`FORBIDDEN` with one),
  a pair of two proven people linked only by a visitor's typed key is listed `betweenStrangers` and refused
  by accept and merge until `strangersConfirmed`, a visitor alone on a lead and its owner are not, merge an unmerged pair after the job
  runs; every refusal writes nothing
- in the same run TINB's and TINB3's procedure tests, `packages/api-contract/test/**`,
  `isolation/procedures.test.ts`, `billing-stage/matrix.test.ts`, `limits/quota.test.ts` and
  `request-path/request-path.test.ts` pass (the last calls every tenant procedure in one 5 s case: a
  time near the limit is a `FINDINGS:` line, never a changed test)
- the new test file takes at most 20 s inside verify
- `pnpm kpi:k1 --gate` passes with every tenant procedure covered (run it in the background)
- the report holds the three `UI_DEFERRED:` lines

## Out of scope

- Any screen, page or browser test (rule 16); the attack cases and matrix rows (TINB4S09).

## For the reviewer (independent: you did not see the work)

**After the build (orchestrator, 23 December); look at these first:** `scanReturned` now carries `inbox.leads.list` with `unreadOnly` as well:
its answers, cursors and limits must be exactly TINB's. `suggestions.list`: `betweenStrangers` and the two leads' ids only when the caller can
read both; no count, cursor or error tells of a pair they cannot. Every refusal answers the same for a lead that does not exist, belongs to
another tenant, or may not be read. `strangersConfirmed` is honoured only for the pair and the leads as they are at that moment, not as they were
when the list was read. `assessNow`: 10 a day per lead cannot be passed by parallel calls, and a refused call costs none of the ten.

This changes permissions. Check: every procedure decides read and update with the caller's own
store and policy before any system-store write or job; nothing of a lead the caller cannot read is
returned or counted; hidden fields absent; an id of tenant B never reaches B's data; `effect` and
feature on every procedure; `assessNow` cannot spend past its limit. Do not read
`autobuild/reports/TINB4S08.md` before you have formed your own findings.

## For the orchestrator

After this review, add one row to the track's `autobuild/FABLE_OWED.TINB4.md`, in its format: `|
TINB4S08 | independent review of the lead procedures (permissions on both leads, hidden fields)
done on Opus at high; Fable second look owed | git log --oneline --grep '^TINB4S08' |`.

**From the review of TINB4S07a:** `inbox.leads.assessment.get` reads the time of the last assessment from the row's `assessed_at`; the lead
record's own value can be up to an hour old.
