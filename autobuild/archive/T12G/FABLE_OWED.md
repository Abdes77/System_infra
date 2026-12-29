# Fable reviews owed, track T12G (chain B)

Chain B runs without Fable. Each task below would have run on Fable; it ran on Opus at `high`
instead, by an agent that did not see the work. Commits are filled in at closing.

| Step | What Fable was to do | Commits |
| --- | --- | --- |
| plan review | completeness and architecture critic of the plan (run on Opus high) | plan commit |
| T12GS01 | independent review (section 12: sign-in, permissions): staff lock of `support.start`, redeem re-check, `platform/1204` | |
| T12GS02 | independent review (section 12: tenant isolation): `staffTenantDb`, every staff touch logged | |
| T12GS03a | independent review (section 12, frozen contracts): `tenant/1220`, client read of the audit log | |
| T12GS03b | independent review (section 12: isolation, permissions): tenant `audit.list`, masking | |
| T12GS03c | independent review (section 12: permissions): `authorizeProcedure`, `/api/audit/export` | |
| T12GS05 | independent review of the integration and repairs | |

## Done on 23 December 2026 (chain A)

By the owner's rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13) the reviews of steps
T12GS01 to T12GS05 were done on Fable at `high`: `reports/T12Gfable-support.review.md` (approved) and
`reports/T12Gfable-audit.review.md` (changes needed: attachment file names in the audit log). Step
T12GS06b repaired the findings; `reports/T12Gfable-second-look.review.md` approves the repairs. The
plan review was done on Opus, which that rule calls sufficient. Nothing is owed.
