# TADCS18 · Documents

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1734. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1734`

## Outcome

Whoever runs, changes or judges this part finds what it does, how to change what a platform is told, what to do when results
wait, and what only the owner or a lawyer can do.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1734
- autobuild/SPEC.md: "Screens for later", "Out of scope", "Decisions taken by default", "What changes for people using the app"
- the reports `autobuild/reports/TADCS*.md`; the sections TADS and TADI wrote in the same documents (form and length)
- the head comments of the files in `packages/server/src/advertising/results/`

## Owns

- `docs/ARCHITECTURE.md`
- `docs/HOWTO.md`
- `docs/RUNBOOK.md`
- `docs/THREAT_MODEL.md`
- `docs/BUILD_REPORT.md`
- `docs/HUMAN_TODO.md`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md`
- `autobuild/UI_DEFERRED.md`

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Added sections and lines only; what other tracks wrote stays.
- ARCHITECTURE: from sale to platform, the consent table, "in doubt" with the table of second sends, the person and the kept
  "no", the tie at LinkedIn. HOWTO: "Change what a platform is told", "A platform repeats safely: change one line". RUNBOOK:
  results wait; a target must be chosen; a tie is refused; all results off; a person asks where the data went; the number the
  cron carries. THREAT_MODEL: the ways of the attack groups, and the two gaps the spec names.
- HUMAN_TODO: `41-TADC-1` (the lawyer: the consent table, own ids with `unknown` outside the protected countries, the platforms
  as recipients, our role towards the tenant, a hashed "no" that outlives the person's erasure), `41-TADC-2` (one live check per
  platform with the binding's command: the same key twice at Meta and LinkedIn; what the platform counted of what it took;
  **whether LinkedIn counts a result for a click older than the tie**, and how soon after it), `41-TADC-3` (Google's terms and
  Meta's dataset accepted by a person in each account).
- UI_DEFERRED: the two lines of "Screens for later". DECISIONS: the sixteen defaults of the spec and those of TADC-common.md
  section 4 that no step has written.
- Say only what the code does; each path and name is checked against it.

## Done when

- each point of Q41.1734 has its place, listed under `Sections:`
- `node tools/verify.mjs --only check` passes (documents, runbook, owner documents)
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs scope TADCS18`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS18` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report also
  has `Rule 14:`, `Provides:`, `Deviations:`, `Sections:`

## Out of scope

- Code. The readings (TADCS17b).
