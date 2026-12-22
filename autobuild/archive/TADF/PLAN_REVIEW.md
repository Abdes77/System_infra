# Plan review of track TADF

The planning agent (opus, high) wrote the plan from `autobuild/SPEC.md` and `docs/design/part-41.md`. Three
read-only critics reviewed it: completeness and architecture (A; on opus at high, not Fable), step design
(B), cost (C). One round. The first plan had 18 steps, this one has 19.

| # | Finding | Outcome |
| --- | --- | --- |
| A | `fable` in `models` would start Fable on retries | Applied: three tiers; a replan must not add it back |
| A | `maxResults` by measurement (CHAIN_E difference 11) | Applied: 250 is the start value (reckoned 1,029 bytes an entry, 254 fit); TADFS11 measures and corrects it, test `results-size:`, named in `WIRE_NOTES` |
| A1 | Account figures without a status filter | Applied; whether `DELETED` may stand in the filter is a question to TADFS01a |
| A2 | Budgets `"0"`, campaign end from `stop_time`, shared budget | Applied (`sharedBudgetId` always null) |
| A3 | `accountOf` never reads free text | Applied; the business id in the paths of Q41.708 still counts, or the manager operations would name no account |
| A4 | Results too old from 7 days minus 1 hour | Applied |
| A5 | Keys and click ids carry no plain data | Applied. The design fixes no shape for `event_key`; its only key format (`changeKey`) is 64 hexadecimal characters and fits. The same person's phone digits in a key are caught; another person's cannot be, and the notes say so |
| A6 | Results' value in whole units, bad ones refused singly | Applied; digits by the result's own currency from a table held equal to `packages/money`; 0 counts as no value |
| A7 | TADFS01's findings reach later briefs | Applied: `finalize()` stops only after kind `integrate`, so TADFS01b and TADFS12 have it; TADFS01a's list is carried on by 01b. Order of precedence as given; a limit of ours that is stricter than Meta's counts as no conflict |
| A8 | 100/33 is not proof of absence | Applied: class `notFound`, code `100/33`, an error; null only for 803; TADFS01a confirms both meanings |
| A9 | Size of a page of figures | Applied: 250 rows, `maxResponseBytes` 8,388,608, test `figures-page-size:` |
| A10, A11 | A 200 without proof; 5xx always outcome `unknown` | Applied, with tags and fixtures |
| A12 | Names without marker, `group:` with other text | Applied, for campaign and lead form too |
| A13 | European places; other facets | Applied: TADFS01b reads, TADFS06 follows a written rule; unclear means refuse |
| A14 | End days | Applied. `setEndDay` cannot check "before start": its input has no start day |
| B15 | KAD14 line hidden by vitest | Checked and applied (hidden without `--reporter=default`) |
| B16 | Runner repairable, then frozen | Applied: frozen from TADFS08 |
| B17 | Fixture changes named; required cases | Applied: `drift`, `fixtures all`, fixed file names |
| B18 | Research check demands content | Applied |
| B19 | Red tests outside the track | First applied with one accepted red form; replaced on 22 December 2026 by the chain session's rule: only `Verify: exit 0`, no exception; an outside test red under load goes into the step report and `autobuild/FINDINGS.md`, and the run is repeated |
| B20 | Narrow scope and exact shared lines | Applied. The orchestrator commits its own files under `autobuild/` before a gate, or `scope` fails |
| B21, B22 | Shared modules; TADFS12 and TADFS13 ownership; bare id | Applied |
| B23 | K6 once, a missed time is reported | Applied; a shell over 350 kB still fails |
| B24 | Split 01, 03c, 04 | Applied: 01a/01b, 03c/03d, 04a/04b |
| C25 | Who runs what | Applied. The three `--only` phases stay in every gate (CHAIN_C difference 8) |
| C26 | TADFS15 without review, suite once | Applied: the builder runs the full `pnpm verify` to its end as its last command; the gate reads its record (`fullrun`), does not repeat it, and `docs/DECISIONS.md` says so |
| C27, C28 | Saved pages; review effort | Applied |
| C29 | No licence step | Applied: `check:licences` runs in every `--only check`; notices in TADFS13 |
| C30 | `Verify:` only where code is written | Applied; the acceptance step keeps it |
| C31 | Figures into TADFS05; reviews of 02 and 16 | Applied. TADFS02 has no review: hash, dependencies, imports and the exact shared lines are proven by the plan's own script |
| C32 | Less reading | Applied: `tadf-checks.mjs show`; the appendix of `autobuild/SPEC.md` is a pointer |

Not a planner's fact but a question to TADFS01 (nothing in the plan asserts it): `is_transient` on rate limits, the
meaning of `spend_cap` after a change, the smallest cap, the host for videos, the filter for archived objects,
European payor fields.

## Refresh after TADFS01b (22 December 2026)

Every item of `Plan changes needed:` is in the later briefs, the common file (points 2, 4, 13, 17 to 21) and
`tadf-checks.mjs`; no step changed. Decided by the orchestrator: the label `Message`; `bid_amount` unchanged; a city with a
special category throws; European places go out without payor and beneficiary (TADF2 sets the account's defaults).
Added by the planner: the runner and the JSON writer carry whole numbers of 17 digits (`$int`, `bareNumber`), without which
a wrong `lead_id` would pass; `OPEN_QUESTION_LABEL` is exported by the entry; whether a bid counts a click or 1,000
impressions needs a running ad, so it is not part of the live check that spends nothing.

## Warnings of `node autobuild/ab.mjs validate`

| Warning | Answer |
| --- | --- |
| the last step should be kind "accept" | The spec puts the documents after the acceptance run, as T16V and T17P did |
| milestone M2 has 5 steps but no "integrate" step | M2 is the package shell, tables and JSON fixtures; four of its steps are reviewed and `fixtures all` runs in every later gate. TADFS12 integrates the code |
