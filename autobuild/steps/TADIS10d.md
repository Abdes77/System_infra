# TADIS10d · The proof of a managed Page connected

- Mark: after TADM. Requirements: Q41.1615. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1615`

## Outcome

TADM's proof and its held Pages answer our port, TADM's "lost" uses our `giveUpPage`, and one test runs through both.

## Read

- autobuild/SPEC.md: Q41.1613, Q41.1614, Q41.1615
- the newest autobuild/specs/TADM/SPEC.md, Q41.1234 and Q41.1267 (on 22 December 2026: `git show
  e70e7167819e1fcf0f18878b9468c0bb8173718f:autobuild/specs/TADM/SPEC.md` (`git fetch origin` first; the same text as
  autobuild/specs/TADM/SPEC.md once that says "one text with TADI's Q41.1615"))
- `packages/server/src/advertising/leads/{page-proof,give-up-page,match-routes,accept}.ts`;
  `packages/server/src/advertising/managed/{index,page-proof}.ts`

## Owns

- `packages/server/src/advertising/managed/page-proof.ts`
- `packages/server/src/advertising/managed/index.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/leads/managed-page.test.ts`
- `docs/KPI_LOG.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- **This step may be left out**: when TADM is not in `main` at the end of the run the orchestrator blocks it, nothing depends on
  it, and the chain session is told that TADM connects both. The full run of KAD18 is the gate's. Until then managed Pages are
  not read, and that is safe.
- `registerPageProof({ pageProof, pageHolders })` where the jobs of both processes are registered; TADM's "Lost" calls
  `giveUpPage` in place of what it did by itself. If TADM merged second and did this already: only the test, if it lacks.
- The test through both, the eight cases at the end of Q41.1234: five in which nothing is stored for A (A's sign-in no longer
  lists the Page; the same an hour after a good proof; back after a month; only staff vouched, sold and back, sign-in on day 35;
  40 days without a sign-in), where in the last two a lead of A's own form with A's own ad **is** stored; and three in which A's
  leads must not be lost (one list breaks off between two good ones; two sign-ins of which one loses the Page; staff first,
  sign-in later).
- `after`: TADM asks the list again when its proof is **not later** than it, our side takes a proof whose `until` is **not
  before** it: show in a test that the same instant neither loops nor loses a lead.

## Rules that bind this step

- It needs TADM in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS10d: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- the eight cases and the case of the same instant pass
- no test of TADM or of this track changed its expectation
- these pass: `pnpm test packages/server/test/advertising/leads/managed-page.test.ts`, `pnpm test
  packages/server/test/advertising`
- `node autobuild/steps/tadi-checks.mjs needs tadm`, `node autobuild/steps/tadi-checks.mjs scope TADIS10d` pass
- run by the gate alone, not by you: `node tools/kpi/ads-leads.mjs --only KAD18 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS10d.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS10d.md`) also has `Rule 14:`, `Provides:`, `Left out:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS10d 'Rule 14:' 'Provides:' 'Left out:'`
  finds nothing missing but the line `Verify:`

## Out of scope

- Anything else of TADM.

## Review

**By what proof** (the part of TADIS10 that could not be built before). Read
`packages/server/src/advertising/leads/{page-proof,page-time,accept,give-up-page,match-routes}.ts` and TADM's `page-proof.ts`
side by side with Q41.1615 and Q41.1234. Do both sides mean the same by "gap", "complete list without the Page", `from` and
`after`? One tenant with two sign-ins of which one lost the right keeps the Page.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/advertising/managed/page-proof.ts`
- `packages/server/src/advertising/managed/index.ts`
- `packages/server/src/advertising/leads/page-proof.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS10d | second
look at the proof of a managed page connected (independent review done on Opus at high) | git log --oneline --grep '^TADIS10d';
the files named in its brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. Of the KPI commands only the small size; the gate runs the
full one. When you changed code, your report names every changed file under `Changed after the full run:`; the next step's full
run covers them.
