CHANGES NEEDED

The required independent review of track T15U (steps T15US01 to T15US13 on main 37dc321c4c), worktree
`/tmp/claude-0/s/696641680671/scratchpad/stack`. One MUST was found and repaired in the working tree, with
its test; nothing else found is a MUST. With that repair taken over, the track may go to main. No frozen
contract file was changed by this review. Nothing was committed.

## MUST

### M1 (repaired): a posting that posts nothing asked the paid provider at every call, uncounted and unseen

- Where: `packages/server/src/invoicing/post.ts`, `prepareWithProvider` (the question `taxForPosting`, then
  `assertExpected`) and `post` (`assertPeriodOpen`, line 1137 before the repair: only inside the change, after
  the question); `packages/server/src/invoicing/tax-quotes.ts` ("A posting and its retry never come here").
- Proof (a run): `invoicing.documents.post` on one US draft with `expectedTotal` 1 cent, five times: five
  calls of the provider, the draft a draft still, no counter, no audit row. The same holds for a draft dated
  in a closed period and for every refusal of the change after the answer.
- Consequence: anybody with the action `post` on one draft (or a script, or the assistant's confirmed calls)
  could have the provider asked without end on the platform's key. The caps of T15US11/T15US13
  (`finance.taxQuotesPerDay`, `finance.taxQuotesPerPersonPerDay`) and `docs/THREAT_MODEL.md` UT-5 ("one person
  uses up the paid questions of a day") did not hold: the quote under another name was free of them, and
  Settings, Usage showed nothing.
- Repair (in the working tree):
  - `tax-quotes.ts`: `unpostedLeft` and `countUnposted`, a daily counter of its own per person
    (`tax-unposted-of:<tenant>:<staff or user>`, the counters of `ai-limit.ts`, no table). Its limit is the
    person's quotes of a day, never fewer than 20.
  - `tax-provider-engine.ts` `askTaxProvider`: `deps.beforeQuestion` is called right before the adapter's
    call, where the quote is counted.
  - `post.ts` `carryOut`: a person's posting (not the job's retry, which ends its wait or counts an attempt)
    passes `beforeQuestion`: it refuses `too_many_person` at `quote` when the person's day is used up, before
    the provider is asked; when the provider was asked and the call ends in a refusal, one is counted.
    `isBeside` takes the path `quote`, so the cap is never turned into `hidden_field`.
  - A posting that posts is never counted, and the quotes' own caps still refuse no posting (the existing
    case "never a posting" of `calculate.test.ts` holds unchanged).
  - No audit row: `us-tax/post.test.ts` (`traces`) holds a refused posting to leaving nothing in the
    workspace; those tests were not touched.
  - `packages/api-contract/src/contract/invoicing.ts`: the comment of `post` says it. `docs/DECISIONS.md`: one
    line at the end.
- Test, red without the repair: `packages/server/test/invoicing/us-tax/calculate.test.ts`, "a posting that
  asks and posts nothing counts for its person and ends at their cap; one that posts never counts".
- Left as it is: a question the provider did not answer, followed by a failed opening of the wait, counts too
  (the call cannot be told from an answered one at that place); it errs to the safe side by at most a few a day.

## SHOULD (described only)

- S1. `packages/server/src/finance/tax-provider-accounts.ts:118` (`setProviderAccount`): any well-formed
  `acct_...` is stored; the adapter sends it as `Stripe-Account` under the platform's key. A workspace's admin
  who knows another workspace's account could have tax calculated and recorded there. Known and written down
  (DECISIONS T15US04 review and T15US13; THREAT_MODEL UT-2): accepted only while `finance.tax_provider` stays
  off for live workspaces. It is the one open way from one tenant to another in this track: the feature must
  not be granted with the live provider before an onboarding ties the account to the workspace.
- S2. The unposted questions of M1 are counted but shown nowhere (no audit row, not in `limits.status`).
  Repair: a number of its own in Settings, Usage read from the counter, or a row outside the workspace's
  audit log.
- S3. `packages/server/src/workflows/principal.ts:66` (`userPrincipal`): the features are `runtime.features`
  as stored, not narrowed by the billing stage as a request's are. Harmless for `invoicing.tax_retry` (its
  account class `waits` and its own check of `invoicing.core` keep it from an account that is not open), but
  a later caller of `principalOf` outside such a job would give more than a request does.
- S4. `packages/server/src/workflows/principal.ts:64` (`tenantMember`): membership alone decides. Should the
  product get a way to block a person without removing the membership, the retry would still post for them;
  no such state exists in `packages/server/src/auth` today.

## What I changed

- `packages/server/src/invoicing/tax-quotes.ts`, `post.ts`, `provider-posting.ts`, `tax-provider-engine.ts`
- `packages/server/test/invoicing/us-tax/calculate.test.ts` (one case added)
- `packages/api-contract/src/contract/invoicing.ts` (comment), `docs/DECISIONS.md` (one line)

Run after the change, one file at a time: `us-tax/calculate.test.ts` 25 passed, `us-tax/post.test.ts` 57,
`us-tax/harden.test.ts` 34, `us-tax/retry.test.ts` 38, `isolation/part-15-us-tax.test.ts` 11;
`tsc --noEmit -p packages/server` clean; `biome check` of the changed files clean. Not run, as ordered: the
full `pnpm verify`, K1, K2.

## What I tried that held

1. Rights at the moment of the act
   - A person's request: `post` is asked of the row in `preparePosting` before the loader, VIES or the
     provider; a second request that meets its own wait is asked `post` again under the lock (`assertSameDraft`).
   - The retry job: the principal is rebuilt past the 30-second caches at each attempt, asked `post` before
     the question and once more after the answer (`stillAllowed`); gone or without the right ends
     `not_allowed`. The wait keeps a user or a role, never rights; `lockWait` under the document's lock
     refuses a wait that ended or was renewed.
   - Staff acting as a member and an API key cannot open a wait (`waiterOf`), so nothing is posted later in
     their name; the wait's principal never carries a staff id.
   - The record job acts as nobody, reads as the system, writes only `tax_transaction_ref`, and only where
     there is none.
   - Quote: `update` or `post` on the row, the sight of every line and of the jurisdiction columns, before
     the count and the question. `finance.taxProvider.set` and the registrations: the grant `customize`, checked
     by the request path; the assistant's row for `set` is `always`.
   - Restore: a command carried out before with the draft back ends `command_used`, never a second posting by
     the job; an account row emptied by a restore refuses `provider_account_missing`. A deleted draft ends
     its wait `deleted`.
2. Between tenants
   - Every table of 1540 to 1544 starts its key with `tenant_id` and is protected; the waits and accounts are
     read through `getTenantDb` only; the counters carry the tenant id; the dispatcher's job data carries the
     pointer's own tenant and outbox id; the gate reads `tenant_runtime` only. The one open way is S1.
3. The tax of a posted document
   - The change posts with the provider's answer only when the locked rows have the hash that was asked for,
     the customer, the products and the registrations are as they were read, the answer has not ended, and
     `asked` of the locked rows equals the answer's; else `stale_version` or `answer_mismatch`. Without an
     answer nothing is posted.
   - A credit note locks its invoice, reads the posted credit notes under that lock, and `creditLine` refuses
     more than is open; nobody is asked. The reversal at the provider is whole only when nothing was credited
     before and every line is taken whole, else by the note's own parts, so a repeat asks the same.
   - Provider and books: a refusal, 10 days without an answer and a document that lacks a reference end as a
     failed job with a code, where a person sees it; never silently done.
4. Paid questions
   - Quotes: per workspace and per person (a support session counts for its staff member), exact when many
     ask at once. The retry: at most 48 attempts or 14 days per wait, 100 attempts and 15 seconds per run, and
     a wrong total ends its wait at once. The hole was M1.
5. The dispatcher's gate
   - Nothing is left out while another build is or may be alive, for a pointer claimed before, or for an
     explicit job. A tenant without an answer within one second, or with its question given up, is a doubt:
     the job is queued and the runner decides. The pass always routes the oldest pointer whose tenant is
     decided, so a slow answer for one tenant holds back no other; `next()` cannot hang (the timer ends every
     open question). An event left with no job is settled; `without` is validated by `parseQueueData` and is
     no part of the job's key, and the runner waits for exactly the jobs that were queued.
