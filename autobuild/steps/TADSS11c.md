# TADSS11c · Identity

- Mark: needs TADK and TADH. Exactly: `listIdentities` of the wires through `readWire` (TADH, TADK). Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1121. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1121`

## Outcome

An account speaks in the name of a Page, organisation or TikTok identity that its own sign-in lists and that no other tenant holds.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/accounts/{rows,routes,life,connect}.ts, core/send.ts, binding.ts
- autobuild/steps/TADS-part-a.md, A: `namedAs`, `identityRefusal`, `identityNames`, point 10

## Owns

- packages/server/src/advertising/accounts/identity.ts
- packages/server/test/advertising/accounts/identity.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `setIdentity(db, actor, { accountId, identityId, now })`: only one that `listIdentities` of that connection returned, asked now;
  else `not_found`. The binding's `identityRefusal` is asked with origin, parent and our manager's id; its code refuses.
- **The route `page` is claimed at Meta, TikTok and LinkedIn** with the text of `namedAs` (TADSS11a), before the row is written, and
  the old one given back after it. Held by another tenant: `account_in_use`, which names nobody.
- **An identity under our own Business Center (TikTok) is never listed or accepted at the tenant's door**. The identity of a managed
  account is TADM's, through `sendManager`, filtered by the identities we hold; there is no way to it from here.
- `listIdentities` pages by `readPages`. Names are only shown: `identityNames` with at most 50 ids; an answer that fails or leaves
  one out shows the number.
- The identity stored in the account's row is a source for `sourcesOf`, one that was only listed is not.
- For a managed account TADM asks TikTok's `listIdentities` without `managerId` (TADHS16); nothing here does it.

**From the finished steps (23 December 2026, chain C):**

- Every `commit` passed to `withRoute` takes `lockSettings` first (TADSS11a, attack case A1-25).
- `setIdentity` also works for an account in `lost_access` (review of TADSS11a): an account whose Page another tenant holds becomes active only once its identity was changed or the Page is free. A reconnect that calls `setAccountStatus` itself holds both routes first.
- A managed account that gives up its Page clears `identity_id` in the same transaction (review of TADSS10a): the row's identity counts as owned, and the Page may belong to another tenant by then. Test it.

## Done when

- per platform: one that is listed, one that is not, one of another tenant in two spellings, changed to another and back, two
  tenants at once
- TikTok: an identity of our Business Center in the list is left out, and refused when it is named
- names missing: the number is shown
- the attack cases of TADSS11b on Pages are run here (contract section 4: their `step` moves)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/accounts/identity.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS11c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The identity of a managed account (TADM). The procedure (TADSS25c).

## Review

By an agent that did not see the work, on Fable at high effort. Take the Page of another customer of the same agency. A reviewer does
not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: who holds an identity at Meta, TikTok and LinkedIn, and those of our own Business Center (tenant isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS11c | second look at who holds an identity at Meta, TikTok and LinkedIn, and those of our own Business Center (tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11c'` |
```
