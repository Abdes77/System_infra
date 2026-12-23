# TSI0S09 · Documents

## Outcome

Somebody who builds TSI1, TSI2 or TSI3 finds in `docs/ARCHITECTURE.md` what the package decides and how it is called, and in `docs/DECISIONS.md` every choice this track made. Nothing else changes.

## Read

- packages/automations/src/contract.ts and the head comments of the other files of `src`
- autobuild/PLAN_NOTES.md ("Decisions of the plan"); in autobuild/reports: every `TSI0S0*.md` and `TSI0S0*.review.md`, their lines `Deviations:`, `Rule differs:`, `Contract changed:`, `Changed in src:`, `Case corrected:`, `Number wrong:`
- docs/ARCHITECTURE.md lines 40 to 60 and 130 to 142 (the import list), and section "6i. Advertising signals (track TADN)" as the model; the last 20 lines of docs/DECISIONS.md

## Owns

- docs/ARCHITECTURE.md: a new section `## Automations with versions (track TSI0)` at the end; one line `automations   -> (none)` in the import list of section 2, and one bullet beside that of `packages/ads-signals` ("imports nothing and has no dependency; no package may import it yet; TSI1 lets `server` import it")
- docs/DECISIONS.md: a new block at its end, headed `## Track TSI0 (the guards as arithmetic)`

## Do not change

- What other tracks wrote in the two files; docs/design/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/plan/**, CLAUDE.md, docs/README.md; code, tests, `autobuild/kpi.json`, docs/KPI_LOG.md (rule 4 of autobuild/CHAIN.md: "a track adds its own section or lines and does not rewrite what other tracks wrote").

## Interfaces

- The section, at most 120 lines: what the package is and that it has no clock, no chance and no input of its own; the files of `src`; a table of the 17 exports (question, what the caller hands in, the rule that decides in one line); what a caller must do itself (the age of a remembered state, drawing the arm, counting different units, leaving out the tenant with the most, storing the tenants' changes once, both lines of defence); what may change and what may not (`RARER_LEAST` only upwards, `a` stays, cases are the specification); how it is proven (cases, properties, KSI 1, KSI 2 with the readings of `autobuild/kpi.json`, the eight planted faults) and the commands.
- The decisions: one line each, date first, `track TSI0, P<n>: <choice>. Rejected: <what and why>`. P1 to P28 as far as they still hold in the code (look; a reviewer may have changed one), then the reviewers' findings, then builders' deviations. Every `Number wrong:` is a line that begins with `For the chain session:`.
- Plain words, short sentences. State only what the code does today.

## Done when

- `node -e "const t=require('fs').readFileSync('docs/ARCHITECTURE.md','utf8');const s=t.split('## Automations with versions (track TSI0)')[1]||'';const x='defineAutomation checkContent differences mayAct drawOpen choose harm harmOfTenants tenantsOnNew splitByChance splitLeast shouldReturn burstLeast nextStep stageMost STAGES tenantOrder'.split(' ').filter(n=>!s.includes('\`'+n));if(!s||x.length||!t.includes('automations   -> (none)')){console.error('missing',x);process.exit(1)}"` exits 0
- `node -e "const t=require('fs').readFileSync('docs/DECISIONS.md','utf8').split('## Track TSI0 (the guards as arithmetic)')[1]||'';for(let i=1;i<=28;i++)if(!new RegExp('P'+i+'\\\\b').test(t)){console.error('P'+i);process.exit(1)}"` exits 0
- `git diff --numstat docs/ARCHITECTURE.md docs/DECISIONS.md` shows no deleted line
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

The full `pnpm verify` ran in S08 and is not repeated: only documents change.

## Out of scope

- A repair of the code, also a small one: name it in the report.
