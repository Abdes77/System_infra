# TADMS16c · The proof of a Page: the rules

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1234, Q41.1231, Q41.1232. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1234 Q41.1231
  Q41.1232`.
- Beside: wave 1 (contract section 6, point 29)

## Outcome

From the columns of a request and an instant it follows, without a database, since when and until when a Page is proven to be
the tenant's, when the chain of proofs breaks, and when the Page is lost.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.18
  6.29 7.page-proof-rules 8`
- with `req`: Q41.1234 in full, twice
- autobuild/specs/TADI/SPEC.md, Q41.1604, Q41.1613 to Q41.1615 (background: who asks for the proof)
- `packages/server/src/advertising/managed/{request,look-times}.ts`;
  `packages/server/test/advertising/managed/attacks/pages.json`

## Owns

- `packages/server/src/advertising/managed/page-proof-rules.ts`
- `packages/server/test/advertising/managed/page-proof-rules.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- Pure, on `ProofColumns` (a part of `RequestRow`) and instants. `afterSignIn`, `afterStaff`, `afterListWithout`, `afterChange`
  answer the columns to write; `proofOf(columns, now)` the `PageProof` or null; `nextProof(columns, facts, now)` what is to be
  done now. The chain, the gap of 48 hours, 180 days and "each proof is judged alone" stand here and nowhere else.
- A proof has the instant its list was **asked for**, never when the answer came. One that is older than what stands changes
  nothing.
- `afterChange` is for the same Page (a connection made anew, access that came back). That another Page clears everything is the
  store's (TADMS16d).
- Lost: a second complete list without the Page (`lastCompleteWithoutAt`) 60 minutes or more after `identity_missing_at`, with
  no proof between them; staff's `refuse` (`refusedAt`); or, **only where a sign-in could prove it** (`canSignIn`), 14 days
  after `page_check` was opened for a Page without a proof for 30 days. A list that broke off is no list and never makes one
  lost.
- The columns are written by TADMS16b, `where identity_id =` the id the list was asked for; this file says nothing of it but
  takes the id as part of the columns.
- Where the words of Q41.1234 leave two readings: the strict one (fewer leads), and a line for `docs/DECISIONS.md`.
- **A Page that only staff can prove** (`canSignIn` false: TikTok, or no connection of the tenant for the platform):
  `page_check` as soon as it is granted and again 30 days before its 180 days end; it is never lost for lack of a proof, however
  slow staff are, only by `refuse` or by two complete lists without it (Q41.1234, "Unclear").

## Done when

- `page-proof-rules.test.ts`: every sentence under "Proved", "The chain" and "A lead is judged by its own time" at its exact
  border (48 hours, 180 days, 60 minutes, 30 and 14 days), one minute before and after
- the eight cases of "Who connects it" as columns over time, with the days whose leads count
- attack cases: a Page sold and back between two proofs in six ways; staff in the middle of a chain; a proof from before a
  change used after it; an answer that arrives late; a clock that goes back
- properties, seeded: `signedFrom` is never before the last gap; `until` is never later than the last proof; the order in which
  two answers arrive does not change `proofOf`
- `slow staff lose nobody's Page`: `canSignIn` false on days 14, 30, 44 and 90 without an answer: `page_check`, never `lost`; a
  list that breaks off after 61 minutes is not the second list
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/page-proof-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS16c` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS16c --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS16c` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Asking a platform, the lease, "Lost" (TADMS16b), the store (TADMS16d), leads (TADI).

## Review

By an agent that did not see the work, on Opus at high effort. Draw the times of a Page that is sold and comes back in six ways
and compare `proofOf` with what a person would say. Judge the text of Q41.1234 too. A reviewer does not run the full `pnpm
verify` (contract section 1).
