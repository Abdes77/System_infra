# TADVS00 · [free] The free half together

- Mark: free.
- Requirements: Q41.2003 to 2006, 2009, 2031. Print them:
  `node autobuild/steps/tadv-checks.mjs req Q41.2003 Q41.2004 Q41.2005 Q41.2006 Q41.2031`

## Outcome

The trigger for events is whole, safe and written down, so that the run can pause here and a new session can go on from the
documents alone. With the key off nothing of it can be noticed.

## Read

- autobuild/steps/TADV-contract.md
- the reports: `grep -nE -A6 "^[-*\` ]*(STATUS|Provides|Deviations|Screen|Size):" autobuild/reports/TADVS*.md`, and the reviews of
  TADVS03 and TADVS05A
- packages/workflow/src/events.ts; packages/server/src/jobs/workflows-event-trigger.ts;
  packages/server/src/workflows/{runs,triggers}.ts
- packages/server/test/isolation/workflows.test.ts lines 1 to 130 (attack cases and their world)
- docs/ARCHITECTURE.md lines 3585 to 3650; docs/HOWTO.md, "React to an event"
- the lists "Read", "Owns" and "Interfaces" of autobuild/steps/TADVS{01B,02B,05B,06,08,09C}.md

## Owns

- the product files of TADVS03 and TADVS05A, to mend a seam at its cause
- packages/server/test/isolation/advertising-tadv.test.ts (new)
- docs/RUNBOOK.md: the line about the key; docs/ARCHITECTURE.md: rows in the workflow section (the seventh job, `event` among the
  ways a run starts); docs/HOWTO.md: a section "Offer an event to workflows"

## Do not change

- packages/server/test/advertising/reach/cases.ts, cases.test.ts. Briefs and plan: what no longer fits is named under
  `Plan changes needed:`. packages/server/test/advertising/reach/cases/**.

## Interfaces and what is settled

- **Review the combined diff** of all steps before this one as an agent that did not see the work:
  `git diff origin/main...HEAD -- packages tools` (right before and after a merge of `main`), then these attack cases, each a
  test: an event of A with B's record, account and run ids in every member; the same workflow id published in A and B; an event of
  A whose workflow names a role of B; a payload with `__proto__`, with 1 MB of text, with 10,000 members; an event of a closed
  tenant; a topic in capital letters; a published body whose topic is not in the list (written past the check, as an older build
  would find it): the tenant's other workflows still run.
- `HOWTO`, "Offer an event to workflows": one entry in `WORKFLOW_EVENTS`, its feature key, ids and codes only in the payload,
  input names in lower case with `_`, a topic never leaves the list, the test that compares the sender's payload, the document's
  table.
- The documents say what is there: no sentence about a sender of the seven topics.
- `Merge notes:` for the day `main` is merged in: which shared lists of ours other tracks also change (feature keys,
  `workflows/index.ts`, `publish-check.ts`, `procedures/workflows.ts` of T09E, `public.test.ts` of T09A, `configuration.md` and
  `tools/contract-frozen.json`) and how to join each. Its first line: **"`advertising.workflows` is not to be granted to any
  tenant before TADVS05B is in `main`"**, because until then only a tenant's own key or plan stops the events, no switch for all;
  the same line stands in docs/RUNBOOK.md, and TADVS05B removes it.

## Done when

- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach packages/workflow packages/config
  packages/server/test/workflows` passes; `node tools/checks/frozen.mjs
  --reviewed` passes (it reads the review of TADVS03; in a shallow clone first `git fetch --unshallow origin`); `pnpm kpi:k1
  --gate` (it holds the new isolation file) and `pnpm kpi:k2 --gate` pass
- `proof KAD20 TADVS00` passes (it measures again only when code changed)
- `C clean`, `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS00`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`, `Plan changes needed:` (brief by brief, or none), `Merge notes:`

## Out of scope

- Merging `main`; anything that needs TADS.

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. It is the last look before the pause: read the free half as one piece for tenant isolation, and say
whether it could be merged into `main` as it is.
