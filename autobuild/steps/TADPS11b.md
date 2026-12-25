# TADPS11b · [after TADS] Reading the search words
Mark: after TADS. It needs of TADS `readWire` with the operation `readSearchTerms`, the leases and cursors of `ads_reads`, and the
simulated platform for its tests.

Requirements: Q41.1318. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1318`

## Outcome

On Mondays the job knows every search word of the last 28 settled days or knows that it does not, and the useless ones are
blocked. No other word is kept anywhere.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1318, Q41.1324
- packages/server/src/advertising/policies/{terms,read,store,job}.ts, packages/server/src/advertising/core/send.ts,
  packages/server/src/advertising/sync/{pages,figures}.ts
- autobuild/specs/part-41/wire.ts.txt: `readSearchTerms`, `addNegativeKeywords`, `Paged`
- packages/server/test/advertising/sim/ (the simulated platform)

## Owns

- packages/server/src/advertising/policies/read-terms.ts, packages/server/test/advertising/policies/read-terms.test.ts
- packages/server/src/advertising/policies/{read,job}.ts: the call
- the simulated platform's answer to `readSearchTerms`, if it has none (added, nothing changed)
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/terms.ts; packages/server/src/advertising/transport/**
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- The sums are `TermSum` of `terms.ts` (`campaignId`, `termId`, `spendMinor`, `clicks`, `leads`). The reader also fills
  `terms.brands` from `facts.brands` of the plan version (TADPS13a.md, "Plan changes needed").
- Only where the binding has both operations; else `terms` stays null and nothing is asked. Only on a Monday of the account's
  zone, before the account is decided.
- All pages with the helper of TADS (`readPages`), one page per slice, at most 10,000 rows, the cursor in `ads_reads` with kind
  `terms`. Page and cursor are one transaction, so a page is added once.
- **No text is kept between slices.** First reading: only sums per campaign and `termId`, in `tenant.ads_term_sums`. When the end
  was reached, `wastefulTerms` names the candidates; a second reading of the same days takes the texts of those only, and
  `input.terms.rows` holds just them. A candidate the second reading does not find again is left out. The rows of the account are
  deleted when the reading ends, however it ends, and before a new one begins.
- The end was not reached (10,000 rows, an error, the same cursor twice, the day is over): `complete: false`, so nothing is
  blocked. The account is decided all the same.
- No word in a log line, an error, an alarm, an audit row or an event but the blocked ones in their own change.

## Done when

- the reader leaves out words already blocked in the campaign, else the same five words fill the five places a day for four weeks
  (TADP-F5 of autobuild/FINDINGS.md, TADPS11a.review.md); a test over two Mondays
- a blocked word works as a phrase at Google and Microsoft: the second reading also hands over the words **with a lead** that contain a
  candidate, or drops those candidates, so that the protection in `terms.ts` sees them; a test (candidate "shoes", a lead on "buy red
  shoes" in another slice: not blocked)
- on the simulated Google: three pages, stopped after each and resumed; the blocked words arrive as `add_negative_keywords` once
- 10,001 rows, an error on page 2, a repeated cursor: `list_incomplete`, no change, the budgets of the day are decided
- a platform without the operation is not asked; on a Tuesday neither
- a search of all tables, logs and events of the test after a run finds no word that was not blocked, and `ads_term_sums` is empty
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/read-terms.test.ts
  packages/server/test/advertising/policies` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS11b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS11b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The judgement (TADPS11a).

## Review

By an agent that did not see the work, on Opus at high effort. Look for a place where a typed word survives. A reviewer does not
run the full `pnpm verify` (contract section 1).
