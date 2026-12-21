# Fable reviews owed by track T20E

Owner rule (9 December 2026) and chain B's start message (18 December 2026): no agent runs on Fable.
Each task below ran on Opus at high instead; the Fable pass runs only when the owner says so. At
closing this file moves to `autobuild/archive/T20E/FABLE_OWED.md` and its lines go into the trunk's
`autobuild/FABLE_OWED.md`.

| Step | What Fable was to do | Commits |
| --- | --- | --- |
| plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T20E/PLAN_REVIEW.md` |
| T20ES01 | independent review of migration 2002, the six portal-domain functions, `domain_request` and the two frozen files (done on Opus at high; the step closed by the owner's timing rule) | 9660041d and the review commit |
| T20ES02 | independent review of the custom-host resolution, the host-bound portal session read and tenancy §6.4 (done on Opus at high; closed by the owner's timing rule) | 28ce221c and the review commit |
| T20ES03a | independent review of `portalDomains.*`, the hosting project split, the unavailable rule and session removal on remove and activation (done on Opus at high; closed by the owner's timing rule) | 40c04a18 and the review commit |
| T20ES03b | independent review of the job's portal path, expiry and 48-hour deactivation with session removal (done on Opus at high; closed by the owner's timing rule) | c01fe906 and the review commit |
| T20ES04 | independent security review of the whole track and of migration 2003 (`provision_tenant` with the hostname lock) and tenancy §3 (done on Opus at high; closed by the owner's timing rule) | 4e9c7ab7 and the review commit |
| T20EM1 | independent review of the merge of main: migration 2004 (`provision_tenant` = 0643 + the T20E hostname lock) and the merged tenancy.md and client-role.allow.json (done on Opus at high) | `autobuild/reports/T20EM1.review.md` |
| T20EM3 | independent review of the third merge of main (T06C): the merged `docs/contracts/tenancy.md` and its record lines (done on Opus at high) | `autobuild/reports/T20EM3.review.md` |
