# TADCS17b · Documents and acceptance

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1734, Q41.1729, Q41.1730, Q41.1731, Q41.1732, Q41.1733. Print them: `node autobuild/steps/tadc-checks.mjs
  req Q41.1734 Q41.1729 Q41.1730 Q41.1731 Q41.1732 Q41.1733`

## Outcome

Whoever runs, changes or judges this part finds what it does and what only the owner or a lawyer can do; and the track is proven
as a whole, every reading beside its target and beside the reading at the start.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4 6` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1734; autobuild/SPEC.md: "Screens for later", "Out of scope", "Decisions taken by default", "What changes for
  people using the app", "KPIs of this track"
- `node autobuild/steps/tadc-checks.mjs provides`: only `Provides:` and `Deviations:` of every step report, not the reports
  themselves; `autobuild/reports/late.review.md`; the sections TADS and TADI wrote in the same documents (form and length)
- the head comments of the files in `packages/server/src/advertising/results/`
- `autobuild/kpi.json`, `autobuild/reports/kpi/`; which defaults stand in docs/DECISIONS.md already: `grep -n "^- TADCS"
  docs/DECISIONS.md` (never open it whole)

## Owns

- `docs/ARCHITECTURE.md`
- `docs/HOWTO.md`
- `docs/RUNBOOK.md`
- `docs/THREAT_MODEL.md`
- `docs/BUILD_REPORT.md`
- `docs/HUMAN_TODO.md`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md`
- `docs/acceptance/suites.json`
- `THIRD_PARTY.md`
- `autobuild/UI_DEFERRED.md`

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- **First the documents**, added sections and lines only; what other tracks wrote stays. Say only what the code does; each path
  and name is checked against it.
  - ARCHITECTURE: from sale to platform, the consent table, "in doubt" with the table of second sends, the person and the kept
    "no", the tie at LinkedIn. HOWTO: "Change what a platform is told", "A platform repeats safely: change one line".
  - RUNBOOK: results wait; a target must be chosen (every connected Google account: default 32); a tie is refused; the feed had
    a gap; all results off; a person asks where the data went; the number the cron carries. THREAT_MODEL: the ways of the attack
    groups, the two gaps the spec names, and the third: a "no" on a record type the bound role cannot read (default 30).
  - HUMAN_TODO: `41-TADC-1` (the lawyer: the consent table, own ids with `unknown` outside the protected countries, the
    platforms as recipients, our role towards the tenant, a hashed "no" that outlives the person's erasure, the third gap),
    `41-TADC-2` (one live check per platform with the binding's command: the same key twice at Meta and LinkedIn; what the
    platform counted of what it took; **whether LinkedIn counts a result for a click older than the tie**, and how soon after
    it), `41-TADC-3` (Google's terms and Meta's dataset accepted by a person in each account).
  - UI_DEFERRED: the two lines of "Screens for later". DECISIONS: the sixteen defaults of the spec and those of TADC-common.md
    section 4 that no step has written.
- **Then the readings.** Quote KAD5, KAD36, KAD37, KAD38 with step and seed; the gate measures again only what no longer stands
  on the same code. Put the reading of K1, K2, K4, K6 at the plan's commit beside today's (`git show
  <commit>:autobuild/kpi.json`). KAD13 is the full `pnpm verify` with K1 and K2.
- The full run of the track session after you stands for `pnpm accept:run --only verify`, which stops at 1,000 s (CHAIN_C,
  differences 5 and 8). No limit is raised, no test removed or loosened.
- `Deploy:` "migrations 4160 and 4161 run; no variable is needed; nothing runs until `advertising.results` is on". `Deleted
  files:` the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which is empty.
- `Not verified:` no platform was called; how Meta and LinkedIn treat a repeat from a server; what a platform counted of what it
  took; whether TADL2 is in `main` and its `tieConversion` behaves like the simulated one (if it is not: whichever merges later
  checks it). `Fable reviews:` the three steps and the late one, on which model each ran.
- A failure is `STATUS: BLOCKED` with the command and its last thirty lines; mend no code here.

## Done when

- each point of Q41.1734 has its place, listed under `Sections:`
- docs/BUILD_REPORT.md has every KPI of the track with target, reading and verdict; a missed target is said to be missed
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs scope TADCS17b`; run by
  the gate alone, not by you: `node autobuild/steps/tadc-checks.mjs late-review`, `node autobuild/steps/tadc-checks.mjs attacks
  --all`, `node autobuild/steps/tadc-checks.mjs clean`, `pnpm check:licences`, `pnpm accept:run --only check:selftest --strict`,
  `node autobuild/steps/tadc-checks.mjs kpi KAD5`, `node autobuild/steps/tadc-checks.mjs kpi KAD5-planted`, `node
  autobuild/steps/tadc-checks.mjs kpi KAD36`, `node autobuild/steps/tadc-checks.mjs kpi KAD36-planted`, `node
  autobuild/steps/tadc-checks.mjs kpi KAD37`, `node autobuild/steps/tadc-checks.mjs kpi KAD38`, `pnpm kpi:k1 --gate`, `pnpm
  kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Sections:`, `Readings:`, `Deploy:`, `Deleted files:`, `Not verified:`, `Fable reviews:`, `For the chain
  session:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by you**

## Out of scope

- Code. Merging `main`, `pnpm test:e2e`, the archive, the message "ready": the track session.
