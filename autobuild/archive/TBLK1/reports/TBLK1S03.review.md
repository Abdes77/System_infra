No changes needed.

# Review of TBLK1S03 "One `problemOf`"

No code, test or document was changed. `autobuild/steps/tblk1.sh` and the frozen contract files are not in the step's diff.

## Old answers against the new

A throw-away script of my own (not in the repository) took the seven old functions from 35fd3673f0 and the maps as they are now, and gave both the same answers: 19 error codes, each bare, with empty data and with a `reason`, and `VALIDATION` with one issue. The reasons and issue codes were every quoted word of the server files for members, domains, org, email and connections, also in lower case, plus all codes in the maps (about 78,700 answers a page).

- organisation, members, domain, groups, member-org, email: the only differences are `VALIDATION` with a `reason` that is an issue code (3 to 13 a page). The order in the brief causes it, and `validationDataSchema` has no `reason`, so the API does not send it.
- connections: besides those, only an issue code without a text, which gave the bare key and now gives the general sentence. The brief allows it and DECISIONS has it.
- Several issues in one answer: read in the code, not run. organisation, groups and member-org already took the first issue they knew. members, domain and email now do so too, which the brief allows and DECISIONS has.

## Read, and right as built

- Invitations: the server sends the library's codes in lower case. In the installed library the only codes that contain `already_invited` or `already_a_member` are the two long ones in the map. `invalid_email_format` and `invalid_email_or_password` contain `invalid_email` and would now give the general sentence. The builder's report places the first in the anonymous plugin; I did not trace either one to its caller.
- Seat sentence: `used` and `limit` come from the answer, 0 when missing. They now go to the other sentences of the page too, none of which has a place for them.
- `isStale` is true for `CONFLICT` with `stale_version` only. `onConflict` still runs for every `CONFLICT` in organisation and in the group form, with or without a reason.
- `errorCode`, `issuesOf`, `conflictReason` and `Issue` are moved unchanged; `api.ts` re-exports `errorCode`; nothing under apps, packages, tools or e2e names `parts/problem` any more.
- Tests: the expected keys are written out, every line of a map needs a case, and every key must be a text in en.json. In the connections and email tests only the function's name and the imports changed.
- The tables stand in `apps/client/test/settings-problems.test.ts` instead of the file the brief names. The reason in DECISIONS holds: a test of `@erp/ui` should not load pages of an app.

## For later steps

The shell is 344.67 kB, 0.08 kB under this step's figure of 344.75.

## Commands

- `bash autobuild/steps/tblk1.sh verify TBLK1S03`: "VERIFY-END exit 0 in 7382 s", on 9d2f337005; `verified TBLK1S03`: exit 0.
- `pnpm test packages/ui apps/client`: 77 files, 1462 tests passed.
- `pnpm test:e2e e2e/members.spec.ts e2e/org-units.spec.ts`: 6 passed.
- `pnpm bundle:report`: 344.67 kB.
- `grep -rnE "function problemOf\b" apps/client/src`: nothing; `parts/problem.ts` is gone.
