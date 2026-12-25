# TADL2S19 · [after TADM, TADR] Fable review 2: money

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1588 Q41.1589 Q41.1590 Q41.1591 Q41.1508
  Q41.1599`

## Outcome

It is known whether a request that raises can leave outside a judged change, not as its last step, or with a limit read
wrongly, and what was found is repaired.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- **first** the exception of Q41.1588 in `advertising/core/steps.ts`
- packages/server/src/advertising/platforms/linkedin/{raising,start,end-days,next-step,change}.ts;
  packages/ads-wire-linkedin/src/{run,group-budget,objects,amounts}.ts
- the lines for `linkedin` in `changes/{effect,apply-job,outside,pause-job,refused}.ts` and `limits/guard-input.ts`
- `tools/ads/live-linkedin.mjs` (`--start-ahead`)

## Owns

- a failing test for each finding, and its repair in the track's own files

## Do not change

- "the whole diff": only what is named here
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- **Two agents**, as in TADL2S18: the reader on Fable, high, only writes `autobuild/reports/TADL2S19.fable.md`; the
  builder, Opus, high, proves and repairs.
- The reading, in this order: the exception, line by line; both tables of Q41.1589; `setRun` and `startAgain`; `partial`
  and the pause after it; the empty group; the reading of budgets and end days; `--start-ahead`.
- **The reader names one fault to plant**; the builder plants it, runs KAD28, says whether it was found, and takes it
  out again.
- A money finding is repaired by its own test first; **the repair is read by Fable again** before S20 starts (the
  session starts that reading, after this step's gate and before its review). A fault in TADS's exception: `BLOCKED`, to
  the chain session.

Also read S09a (money): is there a path from `currencyDigits` to an amount sent or read that misses the wire's check, and can the check ever stop a pause.

Also read: "United States only" for managed rows (S10): can a place abroad be created or changed to.

## Done when

- the report has `Exception:`, `Findings:`, `Planted:`
- each repaired finding has its test
- KAD28 passes, and with every plant found
- KAD2 and KAD3 pass in full when a core file was repaired (else the report says that none was)
- `pnpm test packages/server/test/advertising` passes
- the gate's `scope`, `report` (`Exception:`, `Findings:`, `Planted:`, `Read by:`) and the three `--only` phases pass;
  last, builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Isolation (S18).

## Review

By an agent that did not see the work. Opus, high, another agent: read only what this step changed; then the second
reading of money repairs as contract section 4 says.
