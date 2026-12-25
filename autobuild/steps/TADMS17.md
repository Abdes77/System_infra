# TADMS17 · Fable review 2: isolation

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1215, Q41.1216, Q41.1217, Q41.1220, Q41.1223, Q41.1224, Q41.1226, Q41.1230, Q41.1231, Q41.1232, Q41.1233,
  Q41.1234, Q41.1265. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1215 Q41.1216 Q41.1217 Q41.1220 Q41.1223
  Q41.1224 Q41.1226 Q41.1230 Q41.1231 Q41.1232 Q41.1233 Q41.1234 Q41.1265`.

## Outcome

Someone who did not see the work has tried to give a tenant another's account, Page or place, or to pass the tenant procedures, and
has written down what worked.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.4 6.10 6.17
  6.18 6.22 8`
- with `req`: Q41.1215 to Q41.1234, Q41.1265 -
  `packages/server/src/advertising/managed/{details,trade-check,choose,choose-rules,request,facts,create,find,open,by-hand,identity,identity-store,page-proof-rules,page-proof,page-lost}.ts`
- `packages/server/src/advertising/managed/door.ts`, `packages/server/src/advertising/transport/{accounts,managed,reach}.ts`
- `packages/server/test/advertising/managed/attacks/{pages,hand-accounts,greedy-tenant,foreign-ids}.json`

## Owns

- `packages/server/test/advertising/managed/review-2.test.ts`
- `packages/server/test/advertising/managed/attacks/{pages,hand-accounts,greedy-tenant,foreign-ids}.json` (added cases)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Read first what nobody has re-read:** Q41.1234, Q41.1231 and Q41.1201. The spec's last check of the proof of a Page ended with
  five "should" findings that were taken into the text and read by nobody after that. Judge the **text** as well as the code: the
  chain and its gap, `identity_missing_at`, staff first and a sign-in later, `after`, "Lost" in every order of failing steps,
  `refuse` that gives the Page up, the columns. A mistake of the spec is a finding like any other.
- **You report; you change no product code.** Own cases first. A case that holds becomes a test in `review-2.test.ts`; one that does
  not becomes an attack case with `step` `TADMS17r` and a finding: where, what happens, MUST or SHOULD, what would mend it.
- Then: a hand-made account; adoption by marker; two rounds of one tenant; a tenant deleted between claim and record; `wantAccount`
  after `force`; the two tenant procedures as every kind of member; the port `registerPageHolders` in TADS's file.
- **TikTok's identities:** try to see B's TikTok account from A's managed account: through the list, an error, a count,
  `account_in_use`, the store that `accounts.get` will read, and the tenant's door.
- **`advertising.details.lookAgain`** (TADMS16e): press as tenant A until something of tenant B is slower, asked twice, or named.

## Done when

- `review-2.test.ts` holds at least fifteen cases of your own, five of them on Q41.1234 over simulated months, and passes
- the report has `Findings:`, `Looked at:` and `On the text of Q41.1234:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS17`
  exit 0; the report has the lines `Findings:`, `Looked at:`, `On the text of Q41.1234:`. **You do not run `save`**: the
  orchestrator runs the full `pnpm verify` after you have ended (contract section 1)

## Out of scope

- Mending (TADMS17r).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort (contract section 1), by an agent that
did not see the work. What it finds is mended and reviewed in the next step.
