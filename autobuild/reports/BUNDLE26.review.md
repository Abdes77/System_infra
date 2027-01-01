VERDICT: APPROVED

# Independent review of the join of chain F's bundle 26 with track TWS12 (1 January 2027)

The reviewer did not see the work on either side nor the join being made. Read: commit aefc07a9c8, its merge db23102eb4 and both parents (f71fa8f178, 377906322e). Only what the two sides do together was asked; each side has its own review. Nothing was started: no database, no server, no test suite. The one check run was `tools/checks/frozen.mjs`.

## The frozen file

`docs/contracts/tenancy.md` (sha256 0fb9db88c55a588f1f369ce17de594f1d258ce44c354d68a0bac864614537341)

- It is main's file with every line the two sides changed, and no other: compared line by line with both parents and their common base.
- Section 3 has the rows of both: `hosting_call_begin` and `hosting_call_end` (migration 6007); `site_domain_give_main`, `site_state_put`, `site_states_of`, `site_look_note`, `site_report_put`, `site_measures_add` (4565 to 4568). Each was compared with its migration. Clause 1.7 is TWS12's and agrees with the grants of 4567; 6003 and 6007 give their functions to the client role alone, as their rows say.
- The change line in `docs/DECISIONS.md` for sha256 761ffe71c091c75268cc11e575a012b9e75fd7c741cf6bdb4f6360c0e3f4f2b6 is true: commit aaeaff9768 has that file, its parents have 72bca31a... and 7d615f7c..., and the file is the union of the two with no clause of its own.
- The last merge line names the hashes the two parents really have. The manifest agrees. The check passes; with `--reviewed` it lacks this report only.

## What was checked

- Release of names of a deleted workspace (`packages/server/src/domain-release.ts`): lease, time limit, the told error and the exception for the main domain are all kept.
- Names: the guard of 6007 covers the main domain too. Staff can give it and take it back; locks are taken in one order; no path was found by which a note lets a name through wrongly.
- Migrations: 4565 to 4568 give the same result before or after 6001 to 6007; no function is replaced by both.
- Deletion, restore list, schema, role list and isolation tests: the lines of both sides are there, none doubled.
- Build tools: the guard of keeper 68 and TWS12's entry in the list are both kept; the list agrees with the code.
- `docs/DECISIONS.md` and `autobuild/FINDINGS.md`: no line lost or doubled by the join.

## Findings (none blocks)

| Area | Severity | What |
| --- | --- | --- |
| Build records | after | the run files in `autobuild/` are TWS12's, with its last step still in review; its archive has to follow |
| Main domain, documents | low | after an unanswered call to the hosting, another company can have to wait up to 5 minutes for the name; "at once" in the decisions and the text shown to staff do not say so |
| Findings list | low | one id (F-KEEPER66-2) stands for two entries; older than this join |
| Measurement KWS23 | low | its seed now takes one lock for each of 3,000 names in one statement; enough room at PostgreSQL's defaults, not run again since the join |

Not checked: running the joined tests, the measurements, the screens, and each side by itself.
