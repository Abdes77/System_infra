STATUS: DONE

Verify: exit 0 in 3384 s

*Orchestrator:* this is the shared full verify of S12b, S11 and S11b (board order 159), on the reviewed step and main 60cd040ec: 97,189 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

The first attempt at this step ended BLOCKED: `formulas.check` does not ask for the feature `builder`, `builder.draftGet` does. The brief was changed for that and this is the second attempt.

## What was built

- `packages/server/src/procedures/formulas.ts`: the new pure function `draftPolicy(published, all, holder)` adds a read-only entry to the holder's policy for each record type that stands only in the draft, before `effectivePolicy` runs. `check` uses it only for a member, only with the feature `builder`, and only with `config.edit.data` in the member's published grants.
- `packages/server/test/procedures/formulas-draft-types.test.ts` (new, 79 tests).
- Three lines in `docs/DECISIONS.md` (the first quotes "checked against the caller's draft"), one sentence in `docs/ARCHITECTURE.md`.
- `callerHolder`, `publishedHolder`, `hiddenFor`, `visibleSchema`, the contract, the output and the error codes are unchanged. No SQL is added. The published stack comes from `loadConfigInput`, which keeps the document per version; with `builder` on, its small version query runs once more per check.

## Commands (last run, on the final files, in tui05-iso.sh)

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm test` on the three files of the brief | 0 | 3 files, 99 tests (79 new, 20 existing and unchanged) |
| `node tools/verify.mjs --only typecheck` | 0 | |
| `node tools/verify.mjs --only lint` | 0 | |
| `node tools/verify.mjs --only check` | 0 | |
| `node autobuild/steps/tui05-checks.mjs asserts TUI05S11b` | 0 | run before the last test case was added; the file has no `fc.assert` |

## Done when

All tests are in `formulas-draft-types.test.ts`.

| Item | Test |
| --- | --- |
| Each purpose, as administrator, as a member with only `config.edit.data`, as staff | "answers each purpose for ..." (staff: a support session) |
| Hidden field or unreadable type through a relation: byte for byte the answer of a missing field | "for each purpose, ..." and "reader / editor / admin: ... in ..."; only the name asked for is exchanged before the compare |
| Removed and added again, template layer, switched-off feature | "a published type ..." (the last is `schedule_booking` with `schedule.core` off) |
| Without `config.edit.data`, without `records.formulas`, another workspace | "who gets no answer" |
| A preview role changes nothing | "a preview, ..., changes nothing for ..." |
| Without `builder`: today's answer | "without the feature builder ..." |
| A moved published field, and a calculated field over a hidden one | the `x_moved_*`, `x_over_moved`, `x_total` and `x_chain` cases; the answers hold no id of the configuration |
| Another workspace's draft-only type is not found | "from another workspace ..." |
| DECISIONS quotes the contract's sentence | `docs/DECISIONS.md`, first `TUI05S11b` line |
| Existing formula tests unchanged | not edited, 20 passed |
| Full verify | not run: the shared run of the orchestrator |

The chain's conditions: (a) FORBIDDEN with and without the change, the same body as for a missing type; (b) and (d) the hidden cases above; (c) another workspace as above. Drafts are one per workspace, not one per person, so there is no "another person's draft".

## Faults planted (then taken out)

Each turned at least one test red: the rule widened to every type; to published types with fields added in the draft; only live objects counted (tombstones and patches forgotten); the layers forgotten; the own document forgotten; the `builder` gate forgotten; a moved field always shown; always hidden; judged by the plain and not the effective policy; the type added after `effectivePolicy`; the grant not asked; a published role's entry overwritten; the version not compared; the rights of the request (preview included) used; the draft read as the published stack.

The preview fault survived the first round, because a preview as the administrator role narrows nothing. A preview as a role that hides the amount was added, and it now turns red.

Tombstones and patches without a layer below, the grant and the overwritten entry are proven on `draftPolicy` directly, not through the API.

## Deviations

- One guard more than the brief: when a version is published between the start of the request and the check, no draft-only type is added for that request. Without it a published type that was just removed could look like a new one (tested).
- A type that a published role of the caller has a rule for is not counted as new ("when in doubt").

## For the findings, not repaired here

- With `builder` off, `check` still accepts a draft-only field on a readable published type (known).
- From reading, not tested: a hidden published field that the draft moves to another PUBLISHED type the caller reads is judged by that type's rule, so it is shown. This is today's behaviour. The brief says nothing changes for published types, but condition (b) read strictly would cover it. With `builder` on, the same person sees that field in `builder.draftGet`.

Not mine: `autobuild/steps/tui05-iso-inner.sh` was changed in this worktree at 18:51 UTC (a second network interface), as in wt-S11, wt-S15, wt-S21 and wt-V7. This step did not write it and left it as it is.

Skipped: none.
