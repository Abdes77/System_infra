# TADL2S13 · [after TADM, TADR] Conformance run

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1507 Q41.1508`

## Outcome

Whole campaigns run with the real wire against the simulated LinkedIn, and after each case our tables equal its truth to
the last minor unit.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `tools/kpi/ads-bindings.mjs`, `tools/kpi/ads-bindings/`; TADR's `shared/run.ts`, `cases/`
- autobuild/SPEC.md, B4

## Owns

- packages/server/test/advertising/platforms/linkedin/conformance.test.ts,
  packages/server/test/advertising/platforms/linkedin/histories/; `tools/kpi/ads-bindings/linkedin*.mjs` (our three
  planted faults)
- repairs in our own files

## Do not change

- the tool itself and TADR's cases
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- All cases of Q41.1507, the whole again for a second tenant on the same manager and on the same sign-in, each class of
  error and each fate at every step.
- Our planted faults `empty_ours_costless`, `open_with_active`, `half_start_applied` run in the KAD28 cases of LinkedIn
  and are found, beside TADR's.
- A failing history is shrunk and kept; its cause is repaired where it lies. In a file of another track: `BLOCKED` with
  the history.
- Raising changes are allowed in at least 80 % and refused in at least 50 % of the histories.

From S09a (money, board orders 477, 494 and 508): a case through the binding with a currency and digits that do not fit, and one with a currency the wire does not know:
no request with money leaves, the change ends with a clear code, and a pause of the same account still goes out.

The reserve of TADS (S05): a case that a managed LinkedIn campaign that names the United States alone still has the dearest rate held back. TADS holds back nothing: `STATUS: BLOCKED`.

## Done when

- KAD26 passes with 200 histories, and with every plant found
- KAD28 passes with 200 histories, and with every plant found
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the report has `Plan changes needed:` and the seeds
- the gate's `scope`, `report` (`Rule 14:`, `Plan changes needed:`, `Seeds:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Kills and pace (S14).

## Review

By an agent that did not see the work, Opus, high. Is a case left out in silence? Plant a fault of your own.
