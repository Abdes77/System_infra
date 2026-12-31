STATUS: DONE

# TINB4S08: the procedures of the lead binding, settings, assessment, suggestions and merge

Nine procedures in the contract and in `packages/server/src/procedures/inbox.ts`. The members' logic is in
`packages/server/src/inbox/leads/api.ts` (new): rights first, with the caller's own store and policy, then the write.

## Read first

1. **`inbox.leads.list` runs on a shared loop now** (deviation 1). The page loop of `unreadLeads` with the F-19 rule became
   `scanReturned` in `inbox/leads.ts`, and both lists use it. Its tests pass unchanged.
2. **`isolation/inbox.test.ts` got new setup, no changed assertion** (deviation 2).

## Done when

- **Full `pnpm verify`**: first run, exit 0; 58,653 tests passed, 27 files skipped as before. See the `Verify:` line.
- **Time**: the new test file took 12.9 s inside verify (limit 20 s); the request-path case over every tenant procedure 2.7 s of its 5 s.
- **`packages/server/test/procedures/inbox-leads.test.ts`**: `pnpm test` of the file, 18 passed. By item:
  - bindLeads round trip and each refusal: the group `inbox.settings.bindLeads`;
  - settings round trip, version conflict, 16,385 bytes: the group `inbox.leads.settings`;
  - `assessment.get` without a hidden field: "answers the values of the lead record as the caller sees them ..."; the time in
    `assessed_at` is withheld too when that field is hidden; `NOT_FOUND`: "is NOT_FOUND for a lead the caller cannot read ...";
  - `assessNow`: "queues for who may update the lead, ten times a day per lead" (refused calls do not count);
  - the list and its cursor: "leaves out a pair with a lead the caller cannot read ...", "pages newest first ..." (1,000
    unreadable pairs end the page);
  - the update right on both leads, tried with neither, the first only and the second only: "both leads are readable, else
    NOT_FOUND, and both may be updated ...";
  - strangers: "two proven people only a visitor links ..."; "a visitor alone on a lead ... are no strangers" (real website
    visitors, stored by the ingest);
  - a pair nobody suggested, merged by the job: "merge joins a pair nobody suggested, once the job ran ...";
  - every refusal writes nothing: `refused()` compares the suggestions, confirmations, assessments, settings and the number of
    audit rows and events before and after each refused call.
- **Five guards broken one at a time**, each turned the test that covers it red: the right on the second lead, the hidden time,
  the cursor's anchor, a pair with one unreadable lead, and a dismissal beside a running merge of the pair.
- **Existing tests** (TINB's and TINB3's procedure tests, `packages/api-contract`, the whole `isolation` and `billing-stage`
  folders, `limits/quota.test.ts`, `request-path`): 77 files in one run, 1 failed (deviation 2). After its repair that file,
  `isolation/jobs.test.ts` and `packages/server/test/inbox` passed (72 files, 1,379 tests); all of them again in the full verify.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2614 cases, 0 failed; tenant tables covered 101 of 101; tenant procedures
  covered 238 of 238; tenant jobs covered 53 of 53)`.
- **Typecheck, lint, check** (`node tools/verify.mjs --only ...`): exit 0 each, with `contract` and `quota-sites`.

## Deviations

1. **A shared scan instead of a second copy**, as the reviewer treats a duplicate as a MUST: `scanReturned` (above). For the same
   reason `inbox.ai.settings.*` and `inbox.leads.settings.*` share one get and one set in `procedures/inbox.ts`, and `mayUpdate`
   of `inbox/ai/drafts.ts` takes the record type and is exported.
2. **The world's lead binding made a TINB3 attack case red**: its scripted reply model was then also asked by
   `inbox.leads.assess`, which left a second turn. The `beforeAll` of the TINB3 cases takes the binding away and `afterAll` puts
   it back.
3. **`dismissMerge` is in `inbox/leads/merge.ts`**, beside `startMerge`, because it needs the same locks of the two leads.
4. **`assessment.get`**: `assessedAt` is the row's exact time, null when the caller may not see that field. `state` is `idle` after
   a run whose last attempt failed. No values without a usable lead binding.
5. **`assessNow` without a usable lead binding** is `inbox_leads_not_bound`: the job would do nothing.
6. **A dismissal is refused** with `inbox_leads_merging` or `inbox_leads_merged` while any suggestion of the pair is that far. A
   dismissed suggestion can still be accepted.
7. In the isolation cases a `keepId` of B in `suggestions.accept` is `inbox_leads_keep`, not `NOT_FOUND`, as the brief says for a
   `keepId` outside the pair; the answer is the same for an id that does not exist.

## Reuse

`mayWrite`, `countDailyKey`, the quota meta, `startMerge`, `betweenStrangers`, `bindLeads`, `readLeadSettings`. Nothing ported. No
package search: rule 14 does not apply.

## Screens left out (rule 16)

UI_DEFERRED: TINB4 | TINB4S08 | Lead settings: bind the assessment map, required facts, services, service area, scoring, the qualifying score | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `inbox.leads.settings.set`
UI_DEFERRED: TINB4 | TINB4S08 | In the lead view: the assessment (score, qualified, reasons, missing facts, when), "Assess now" (then "queued" until `state` was `pending` and is `idle` again) | `inbox.leads.assessment.get`, `inbox.leads.assessNow`
UI_DEFERRED: TINB4 | TINB4S08 | Possible duplicates: the two leads side by side with the kind of the shared key and the reason; merge (choose which to keep) or dismiss. For `unverified_channel_key` the screen says that a website visitor only typed the key, so the two may be strangers, and that confirming lets the AI use both sides' messages. For a row with `betweenStrangers` it says that both are known people and that a website visitor, or what one of them wrote, is the only link, and it asks for a confirmation of its own (`strangersConfirmed`) | `inbox.leads.suggestions.list`, `inbox.leads.suggestions.accept`, `inbox.leads.suggestions.dismiss`, `inbox.leads.merge`

Skipped: none.

Verify: exit 0 in 1402 s
