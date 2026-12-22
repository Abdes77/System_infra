# TADPS11a · [free] Useless search words; the port for a fresh text
Mark: free. It needs nothing that is missing: the rows of words are a plain input, and `TenantDb` and `Actor` come from `@erp/db`.
Reading the words with `readWire` of TADS is TADPS11b.

Requirements: Q41.1318, Q41.1319. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1318 Q41.1319`

Beside: TADPS07b, TADPS08a and TADPS09 (disjoint files).

## Outcome

The words that cost money and never brought a lead are chosen from a complete list, and never one of the tenant's own names. TADA
can register the function that writes a fresh text.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1318, Q41.1319, Q41.1315
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/{day,format,series}.ts
- packages/server/test/advertising/policies/cases/days.ts and days-terms.json
- packages/ads-signals/src/waste.ts; packages/db/src/contract.ts lines 800 to 806 (`Actor`)

## Owns

- packages/server/src/advertising/policies/terms.ts, packages/server/src/advertising/refresh-port.ts
- packages/server/test/advertising/policies/terms.test.ts, packages/server/test/advertising/refresh-port.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `planTerms(input)`: nothing when `terms` is null or the rule is off. Rows are added up per campaign and word (trimmed, spaces
  made one, compared without regard to case in Unicode NFC); waste is asked with the same parameters and target as in Q41.1315;
  the condition of the rule is asked. `targetOf` and `resultsCount` of `series.ts` give the target and whether anything may be
  judged.
- Blocked only: a campaign of ours that is active, without an open change and `countsLeads`; no lead in any row of the word there;
  no keyword of that campaign (any status); no brand of `terms.brands` in it as whole words; at most 80 characters and 10 words;
  no control character or line break. At most `maxPerDay`, most certain first, then `termId`.
- `wastefulTerms(input, sums)`: of sums `{ campaignId, termId, spendMinor, clicks, leads }` without a text, the ids that are
  wasteful without a lead; `planTerms` asks it too. TADPS11b needs it, because it keeps no text between two readings.
- More than 200 blocked already or with this one: outcome `full`, once per campaign. `complete` false: one row `list_incomplete`,
  and nothing blocked.
- Only the text of a blocked word is in a decision. A word that is not blocked appears nowhere, not in `figures`, a thrown error
  or a log line: people type about themselves.
- `refresh-port.ts`: the block of Q41.1319 word for word, the same as in autobuild/specs/TADA/SPEC.md (Q41.1426); a module
  variable, a second registration replaces the first. Its test compares the block as text, as TADPS04a's test does for `pace.ts`.

## Done when

- every day case with `"step": "TADPS11a"` passes
- table-driven: 80 and 81 characters, 10 and 11 words, a brand inside a word and as a word, an accent written two ways, a lead of
  0.2 in one of three rows, the 200th and 201st, a row of another campaign
- a word that is not blocked is in no byte of the answer
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/terms.test.ts
  packages/server/test/advertising/refresh-port.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `attacks --step TADPS11a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS11a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Reading and keeping the list (TADPS11b). Calling the port (TADPS10a).

## Review

By an agent that did not see the work, on Opus at high effort. TADA's spec holds the same port: a changed name is a MUST. A
reviewer does not run the full `pnpm verify` (contract section 1).
