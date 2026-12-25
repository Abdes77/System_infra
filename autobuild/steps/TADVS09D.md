# TADVS09D · [needs TADS] The whole track attacked

- Mark: needs TADS.
- Requirements: Q41.2031, 2012, 2004, 2030. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2004 Q41.2012 Q41.2030 Q41.2031`

## Outcome

An agent that built none of it has tried to read another tenant's spending, to act on advertising, to start what should not start
and to falsify a meter, and what it found is mended at its cause.

## Read

- autobuild/steps/TADV-contract.md; docs/design/part-41.md section 10.1 (the row of TADV) and A2 (line 514)
- this track's own changes, without what a merge of `main` brought: `git diff origin/main...HEAD -- packages tools`, read in parts
- packages/server/test/isolation/advertising-tadv.test.ts; packages/permissions/test/matrix/part-41-report.test.ts;
  autobuild/reports/TADVS07.review.md
- docs/THREAT_MODEL.md, the section of this track

## Owns

- packages/server/test/isolation/advertising-tadv.test.ts, packages/server/test/advertising/reach/attacks.test.ts (new)
- the product files of this track, to mend a finding at its cause; docs/THREAT_MODEL.md; autobuild/FINDINGS.md (at its end)

## Do not change

- packages/server/test/advertising/reach/cases/**, cases.ts, cases.test.ts; `reach/may-read-report.ts` and
  `procedures/advertising/public.ts` but for a defect: then the step's report says so on a line `Permissions changed:` and the
  review of this step is one of permissions (see "Review").

## Interfaces and what is settled

- At least these, each a test: the report on B's host with A's session and the other way round; A's administrator with every
  member of the input swapped for B's ids or for text with a quote, a script or a name of 10,000 characters; the answer of a
  tenant with figures and one without, to a caller without the right (the same words and about the same time); a published member
  that holds a name or an address of a person; an advertisement whose name is a formula or markup (it leaves as plain text); an
  event written with another tenant's `tenantId` in its payload; 10,000 events at once for one tenant (the month's limit holds,
  other tenants go on); the two switches thrown while a job is between its question and its commit; a meter's job with a payload
  that names B; a tenant that lost `advertising.core` with event workflows still published (TADS then writes `advertising.stopped` with the
  cause `feature_off`: that run may start, nothing else of advertising answers); a rolled-back configuration; a key of a role
  without the grant, and one whose role lost it a second ago, at `/api/v1/advertising/public/report`; the four new commands of the
  switch tool with `--platform`, twice, and beside a `stop` that runs.
- **One review of duplicates:** two functions of this track that do the same become one; what TADS already has is used.
- A finding outside the track is written to `autobuild/FINDINGS.md` and not mended.
- **Of a security fault that `main` still has, only number, area, severity and who repairs it** go into the report, the review report,
  `FINDINGS.md`, docs/THREAT_MODEL.md and any test title: the repository is public and every step is pushed. The steps of the attack go
  to the track session in your final message, which passes them on. An attack that was held off, or whose fault is mended in this
  step, is written out in full.
- The tool of KAD20 was repaired in TADVS09C (TADV-F4) and is not changed here. When a run still ends without a reading, that is a
  finding with its log, and the measurement is started again; a count that is not 0 is never run away.

## Done when

- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach` passes; `C reviewed` passes;
  `pnpm kpi:k1 --gate` (it holds packages/server/test/isolation/advertising-tadv.test.ts) and `pnpm kpi:k2 --gate` pass;
  `proof KAD20 TADVS09D` and `proof KAD20-planted TADVS09D` pass
- the report has `Attacks:` (each with its result), `Mended:` (or none) and `Open:` (number, area, severity and who repairs it, or none)
- `C needs`, `C clean`, `C scope`, the three `--only` phases pass; last `C save TADVS09D`; the report has
  `Verify: exit 0 in <s> s`, `Rule 14:`, `Provides:`

## Out of scope

- Documents (TADVS10A), readings (TADVS10B).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Five attacks of your own. If one of the two permission files changed (`Permissions changed:`), the
track session starts this reviewer on Fable at high effort, by the section "Review" of autobuild/steps/TADVS07.md, and the review
report has its line `Reviewed on:`; the gate asks for it (`C reviewer TADVS09D`).
