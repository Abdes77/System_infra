# TADQS11 · Break it

> TADQS07 corrects this brief when names of TADS or TADA changed what it reads.

- Requirements: Q41.2301 to Q41.2307. Needs TADQS10. The builder of this step has seen none of the work before it.

## Outcome

Somebody who wants to reach another tenant's profile, make the product write or tell something it must not, or keep a text past its day, has tried in earnest, and every way found is closed with a test that was red before.

## Read

- `autobuild/SPEC.md`; `autobuild/steps/TADQ-common.md`, all; `git log --oneline` and the diff of this track (`git diff origin/main...HEAD -- packages tools`), code before reports
- `docs/THREAT_MODEL.md`, "Boundaries"; `packages/server/test/connectors/leak-support.ts`, `needles.ts`

## Owns

- `packages/server/test/advertising/business-profile/attacks.test.ts`, `packages/server/test/isolation/ads-business-profile.test.ts`
- `packages/server/src/advertising/business-profile/**`, `packages/server/src/connectors/types/google-business.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Try at least

1. Another tenant's connection id, location id and row through each procedure, the staff one, the job's payload and `connections.*`; a connection that was removed and one of the same id made anew.
2. A workflow, a script, a data source, an import, the AI builder and the public API that reach one of the three operations, or their answers, by any name.
3. A hostile profile (title, service, description, category, area, website, page token): into the model, the logs, an audit row, an event, an error of PostgreSQL that quotes the row, a job's failure, an e-mail or notification.
4. Google lies: an answer cut short, 1 MB, a redirect to another host, another location than the one asked for, 200 with an error in it, a page token that never ends, a list that changes between two pages.
5. Time: a copy that lives past day 28, in **every** table and in both planner tables (`tenant.ads_briefs`, `tenant.ads_planner_state`, by ids that begin with `gbp:`) and `tenant.ads_plan_versions.facts` when they exist; the tenant
   closed in the middle of a read, closed by the billing (`billing_advance`), `refresh` between the two deletions; a clock that jumps back; a restore of the tenant; an export.
6. Signing out: any request to Google's revocation; the same person's `google_ads` connection before and after.
7. The place outside the United States: is it lost on any way from the answer to the brief?

## Done when

- each try is a test or a line in the report that says why it cannot happen (with file and line); each fault found has a test that failed before its repair
- `node autobuild/steps/tadq-checks.mjs tests - packages/server/test/advertising/business-profile packages/server/test/connectors packages/server/test/isolation/ads-business-profile.test.ts` exits 0
- **gate:** `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`
- `node autobuild/steps/tadq-checks.mjs scope TADQS11` exits 0; the report has `Tried:`, `Found:`, `Rule 14:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- New features; a repair outside the track's files (a line in the report for the chain session).
