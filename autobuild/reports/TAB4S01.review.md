# Review of TAB4S01

Two problems found, both repaired. One note for later steps. No frozen contract file and no path of the "not allowed" list was changed, by the builder or by me.

## Found and repaired

1. **Medium: story PS16 did not ask for "one `prepare`".** It compared only the distinct ids of the calls. A copy of the memory home that calls `prepare` again at every try, also after the ref was saved, passed all 38 stories. The reason given in docs/DECISIONS.md holds for one kill point only: between `prepare` and the saving of its ref.
   - packages/server-admin/test/experiments/propose/stories/stories.ts, PS16: at most two calls at `after_prepare`, one at every other point; the distinct id is asked for as before.
   - memory-home.ts and stories.test.ts: planted fault `makes_a_version_again`, found by PS16 and by no other story. There are 25 faults now; the builder's report says 24.
   - docs/DECISIONS.md: one line at the end of the section of this track. The builder's line above it stays and is narrowed by it.
2. **Low: a fault in `missingOf` could hide.** `expected` (answers.ts) and the memory home both take the missing codes from `missingOf` in stories/kinds.ts. The stories name the codes of the empty list for two sorts only, so nothing said the codes of an incomplete list by hand.
   - answers.test.ts: a test with the codes of all 4 sorts and 3 lists written out.

## For later steps

- **TAB4S05b, TAB4S05c: a tenant's turn can be skipped for a day.** Read from the code, not run. `claimPage` (packages/server-admin/src/fleet/cursors.ts:158) with `pageSize: 1` leaves its walk open when a pass ends right after a question. The next claim only closes that walk and answers null, although a new walk is due by then. The stories make one pass a day, so a `nextTenant` that takes this null for "no tenant is due" loses that day, and PS02 for a tenant would fail (question on day 0, the next expected on day 8). `nextTenant` should claim once more after such a null.
- The builder's finding on TAB4S02a is right: `^[a-z][a-z0-9_.:]{0,79}$` refuses `price_floor:EUR`, which `missingCodes` answers and PS04 stores.
- The builder's finding on `canTake` for `op: 'is'` (packages/experiment-rules/src/limits.ts) is right too. Not changed: it belongs to other tracks.

## Checked, nothing to change

- **The 22 stories** against the brief and the briefs of TAB4S02a to S05d, S07a, S07b and S08a: the borders of 7 and 30 days, the codes, the scopes left out (PS04, PS12, PS19, PS20 for a tenant; PS21, PS22 for the platform). `startGate` of the branch of TAB3 was read for the order of its refusals and for exact confirmation.
- **Do the stories bite?** Besides the planted faults I broke the memory home by hand and put it back: no look at an open test, 29 instead of 30 days after a return, no look at a waiting or written proposal (each found by PS11), a share of at most 20 % (found by PS02). Each was found in both scopes.
- **The 200 answers:** counts, every kind with every list in every group, one broken limit per answer, and the expected codes against the order of `checkFacts` in packages/experiment-rules/src/limits.ts (by reading). The final code passed with the seeds 101 to 125.
- **Imports:** the stories take only types from the product, and nothing from `src/experiments/propose` or `@erp/experiment-rules`. The seeded generator is imported from packages/runtime, not copied, so no row in THIRD_PARTY.md is due.
- **Security:** only tests, one line of `.env.example` and documents changed; no secret, no request to a model.

## Commands, on the final code

- `tab4-checks.mjs tests --told 'memory platform,memory tenant' …`: 82 tests passed, with every story, attack and count asked for
- `tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tab4-checks.mjs report TAB4S01 …`: exit 0
- No full `pnpm verify`, as the brief and TAB4-common.md say; the run of TAB4S02a covers these files.
