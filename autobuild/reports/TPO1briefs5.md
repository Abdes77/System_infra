STATUS: DONE

# TPO1, the briefs fitted to main 4117a9995

29 December 2026, on the merge commit 37f15a7eb. Code read, text edited; no test, no database, no build ran. No requirement, case or check was dropped; ids, groups and order of the plan are as they were.

## In all 25 unbuilt briefs with a verify section

- The builder and the reviewer run no full verify and wait for none; the track session does it for the group. The gate's line is unchanged. S07d and S18 are no exception any more.
- A new test file that changes process-wide things gets the undo block of `social-connectors.test.ts`. The count baseline is the session's (`autobuild/RUN.md`, point 4).

## Per brief

- **S01b**: lines of refresh.ts; under a seal `refresh_retry_at` moves for a sign-in marked `oauth_refresh_refused`, since `claimRefreshLease` sets it itself. The brief had asked for "as before" everywhere: that one column cannot hold for such a row.
- **S06**: lines of both stores; what makes a channel `active` again after a mark that healed, with its case. **S06c**: lines.
- **S07c**: lines of stack.mjs and lib.mjs; the two features of the workspace gallery come from `workspaceFeatures`; the pretended LinkedIn refuses with both texts.
- **S08**: lines; the hook stands after `checkRefused` and only when `turned`; cases for a second mark, a healed mark and LinkedIn's sentence. **S08b**: lines; `revokeTokens` reads the row itself, so it needs a part that takes a row already read; a connector with account hosts has no `tokenUrl` that `new URL` reads. **S08c**: lines, `refusedBy`, two cases.
- **S09**: lines; the member is for `invalid_request` without LinkedIn's sentence. **S09b**: the generator has both texts and a mark that heals. **S09d**: lines; "not due while the mark stands" in place of "until a new sign-in"; `refreshAwaySince` null for the 20 hours; cases for both.
- **S10**: the contract test pins the last four staff permissions (three before); lines. **S11**: 14 and 24 rules on main, so 16 and 26. **S12, S12b, S18b**: lines; a queued deletion can wait for a refund too.
- **S13**: the namespace `posts` comes last after `sharing`; the ten rows for the assistant are part of the step now, with a check of their own in the plan.
- **S14**: a section "After the merge of main 4117a9995": what the patch's three conflicts want and four more rows for its test.
- **S15**: icon, the two `page` members of the assistant's rows (one more file in its test check), K6 at 344.26 of 350 kB, 235 browser tests. **S17**: 235 browser tests.
- **S18**: a healed mark and LinkedIn's sentence in the attack. **S20**: 235. **S21**: what TPO2 and later parts must know of the two new things.
- **S06b, S07, S07b, S07d, S07e**: nothing but the common lines. **S19b**: nothing.
- `autobuild/RUN.md`: who runs the verify, the table, the count baseline, 235. `autobuild/SPEC.md`: Q58.107 and the assistant's list.

## Settled (each a line in `docs/DECISIONS.md`)

1. A healed mark `oauth_refresh_refused`: the check or `test` brings the channels back, no hook. Nothing leaves while the mark stands; KPO11 counts from the mark, which turns and tells at once.
2. LinkedIn's sentence marks at once; the long way of S09 and S09d stays for any other text.
3. The 20 hours of S09d want `refreshAwaySince` null.
4. The assistant: four `read`, four asked every time, `connect` and `add` never.
5. Icon `megaphone`.
6. The session runs the verify of the groups of one step too, and writes the count baseline once a group.

## Newer rules, looked at in the code

- **Blocks first**: no `packages/module-registry`, no `tools/checks/blocks-first*`, no block that reads or calls a module's procedures. So S15 and S17 stay hand-coded as docs/design/part-60.md section 11 says, with their `NOT FROM BLOCKS:` lines; both briefs say what to add when the allow file exists.
- **`versions.ts`, `export-columns.ts`, `feature-keys.ts`**: no step left adds a tenant table, a tenant column or a feature key. The one migration left is on the platform side.

## What a step can no longer meet

Nothing but the one column in S01b above. The patch of S14 does not apply by itself: callback.ts, start.ts and docs/DECISIONS.md conflict.

Not proven: line numbers were read in the code of this commit and move with the steps before; nothing was run but `node autobuild/ab.mjs validate`.
