# Replan of 29 December 2026, prepared and not yet applied

`replan.patch` is the difference of the plan, the briefs and `tads-checks.mjs` against commit 63efbd1ca7 (the commits of the local branch
`local/tads-replan-c`, with this branch merged into it). It is applied at the review gate of TADSS10d, when no action is issued: `pause "plan edits"`, the gate,
`git apply --3way autobuild/reports/replan-2026-12-29/replan.patch`, `node autobuild/ab.mjs validate`, commit, `replan`, `resume`. Then this folder is removed.

## For the builder of TADSS10d (its brief is issued and was not changed)

In `transport/accounts.ts`, "lines 700 to 870" is now 836-1016 (`centersAsked` 836, `AccountIds` 855, `AccountCheck` 870, `checkAccount` 924,
`checkTenant` 939); `MEMBERS` is line 69, `named()` 535. Before comparing any id, LinkedIn's door now refuses a `PUT` that is not a campaign's
tie to a conversion rule (`isLinkedinTie`, `not_listed`), a `DELETE` of anything but a draft (`isLinkedinDraft`, `manager_call`), a list not
written as the wire writes it (`checkLists`), and ids under five digits. Use ids of five digits or more, or the case proves nothing. The door
gives the tie's two ids no kind: `idsOfInput` must name `campaign` and `conversion`. Read, but do not change,
`packages/server/test/advertising/platforms/linkedin/cases/*.json`.
