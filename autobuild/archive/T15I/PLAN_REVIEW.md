# Plan review, track T15I (23 December 2026)

One round. Three read-only critics (Opus, high), none of whom had seen the planning: completeness
and architecture (15 findings), step design (15), model, effort and cost (14). No Fable
(`autobuild/CHAIN_C.md`, difference 4).

- **Applied by the planning agent:** 40 of 44. Among them: credit amounts per tax row, with the
  last credit taking what remains; sign rules on totals; one pure computation shared by calculate,
  the draft job and posting; a hidden VAT number or country is refused, never taxed as domestic;
  the product's tax code; the entity re-read under lock; a repeated command answered before state
  is judged; no `before_issue` refusal; a missed latency target is reported and stops nothing; the
  contract record after each single merge; a new pure step (04a) built before any need is merged.
- **Declined by the orchestrator:** COST 1, 6, 7 and 8. They would run the full `pnpm verify`, K1,
  K2 or K4 in fewer steps. Difference 8 of `autobuild/CHAIN_C.md` and section 7 of
  `autobuild/COORDINATION.md` ask every build step for its full verify.
- **Applied differently:** STEPS 15 (step 11 split between settings functions and procedures, so
  that no contract stands without its handler); ARCH 2 (one tax row of a credit may be zero or
  negative where the invoice's row is); COST 4 (a missed KI1 is reported, also in the acceptance).
- **Not reviewed again:** the corrected plan had no second round of critics. `ab.mjs validate`
  reports no errors and one intended warning (documents come after the acceptance). Some paths of
  `autobuild/steps/t15i-checks.mjs` (`kinv`, `floor`, success of `k4`, `k6`, `ready`) have not run yet.
- **Conditions on T15D**, asked for through the chain session and checked at merge 2b: system writes
  that fill empty user fields at posting, line `tax_code` included; the store locks the parent
  document before a line; a period lock and a posting wait for each other.
- **Left for T15S:** the last credit's remaining tax can differ by a cent from taxable times rate,
  which `packages/einvoice/src/rules.ts` (BR-CO-17, BR-S-09) compares exactly.

Migration number 1522 is used by no design, spec or need branch: T15IS17 may take it if T11F is in main without room for invoices.
