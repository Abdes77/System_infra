# TIMPVMS12 · Documents after the outside reading

The run of this track is archived; the orchestrator runs this step by hand, without `ab.mjs`. Reports go to `autobuild/archive/TIMPVM/reports/`. Do not commit.

## Gate note

Documents and one description in packages/config/src/features.ts: `node tools/verify.mjs --only check`, `--only typecheck` and the tests of packages/config and packages/api-contract. No full `pnpm verify`.
**Reviewer.** Read each sentence against the code and correct it; follow what features.ts's description is shown in or compared with.

## Outcome

Nobody grants the key too early, and whoever runs this knows what a secret's end, a removal and a shared app mean.

## Read

- autobuild/archive/TIMPVM/reports/outside-reading.review.md (M2, M3, L2, L3, L4, N3, section 6), TIMPVMS10.md and TIMPVMS11.md beside it with their reviews
- docs/HUMAN_TODO.md 12.TIMPVM-1 to 12.TIMPVM-6 and 12.TSCH2-2; docs/THREAT_MODEL.md "Data from a connected platform (track TIMPV1)"; docs/design/part-40-sources.md section 4 "Known gap until TIMPVH"
- packages/server/src/workflows/steps/callConnector.ts, connectors/oauth/refresh.ts, connectors/oauth/callback.ts, jobs/connections-oauth-refresh.ts; docs/DECISIONS.md lines of TADHS09 on refusals of a refresh

## Owns

docs/HUMAN_TODO.md (this track's lines), docs/THREAT_MODEL.md (a new section at the end), docs/ARCHITECTURE.md and docs/BUILD_REPORT.md (this track's sections), the paragraph "Known gap until TIMPVH" of docs/design/part-40-sources.md, the description of `intake.microsoft_contacts` in features.ts, `- TIMPVMS12:` lines in docs/DECISIONS.md, autobuild/FINDINGS.md (lines added)

## Interfaces

- **M2.** 12.TIMPVM-6 and the description of `intake.microsoft_contacts`: no customer gets the key before TIMPVH has closed `import_*` to workflows, because every holder of the workflow grant could read the signed-in person's address book through a step. The sentence of part-40-sources.md ("the `http` connector gives the same person the same ability today") does not hold for a connector that signs a person in: correct it.
- **M3.** Verify in refresh.ts what a refused refresh with `invalid_client` does TODAY (main has changed the sign-in code since the reading) and write what is true: a line in autobuild/FINDINGS.md for that file's owner with the smallest repair, if it still marks the connection; and in 12.TIMPVM-1 that the new secret is made before the old one ends, both being valid side by side.
- **One app.** `microsoft_calendar` and `microsoft_contacts` read the same `OAUTH_MICROSOFT_CLIENT_ID` and `_SECRET`: 12.TIMPVM-1 must say one app with the permissions of both (refer to 12.TSCH2-2), instead of "no more than those three".
- **L2, L3.** A section `## Data from a person's Outlook address book (track TIMPVM)` at the end of THREAT_MODEL: whose data it is, M2, M3, the grant that lives on at Microsoft after "remove" and the refresh every half hour that keeps it alive, the client secret in the form body, the `common` address, N3 (another mailbox after a new sign-in), what a 404 may mean and what TIMPVMS10 did about it. Refer to TIMPV1's section, do not repeat it.
- **L4.** The length of an authorization code against `MAX_CODE_LENGTH`: into 12.TIMPVM-6 as a thing to look at; do not change callback.ts.
- **BUILD_REPORT**: the steps TIMPVMS10 to TIMPVMS12; "Not verified: nothing was checked against Microsoft" stays. Each of L1 to L4 and N3: built, or refused with its reason, in one table in your report and in DECISIONS.

## Done when

- every sentence agrees with the code; no line of another track is changed but the paragraph named; the gate's commands exit 0

## Out of scope

Code beyond the one description.
