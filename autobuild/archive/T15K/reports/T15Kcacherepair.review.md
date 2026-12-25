VERDICT: APPROVED

Covers 0a4161952dfbf6b894e8a4aad35148283887a108, reviewed in an own worktree by a reviewer who did not see the work.

Findings: none that asks for a change.
- Note: the DECISIONS line says "forced equal keys give the same failure on main fccd63fb6 and here". I ran it here only; the test file, `packages/config/src/server`, `format/stack.ts` and `packages/db/src/id.ts` are the same on both commits.

Plants (all restored)
- Tenant id dropped from `resolvedKey` (`packages/config/src/server/loader.ts`): red, 2 of 2 cases; A's answer holds B's data.
- The same, with the bump loop and its version check taken out: green, 2 of 2. So the loop is what gives the test its teeth.
- Old line with both keys forced to `x_bump_zzzzzzzz`: the set-up is red, `ValidationError` at `packages/config/src/server/object-store.ts:557`; the caught issue is `duplicate_key` on the second page. The code is given in `format/stack.ts`, thrown in `object-store.ts`.

Proved by running
- The repaired file, untouched, twice: 2 of 2 each time.
- A goes from version 1 to 3 (B has 3) in two bumps, `x_bump_1` and `x_bump_2`. With the tenant id taken out, the cache keys of A and B at version 3 have the same hash.
- Before the loop A has 28 live pages; those starting `x_` are `x_own_page`, `x_own_print`, `x_own_print_email`, `x_own_report`; none starts `x_bump`.
- 1 in 1,157: (100 + 6) / 256 per character, to the power 8, is 1 in 1,157.4. Own measurement 2,613 of 3,000,000 pairs (1 in 1,148); the 2,502 on record is within chance (2,592 expected, deviation about 51).
- GitHub's log of `tests (1)` on 7305d53f0: one failed suite, this one, in its set-up, `ValidationError` at `object-store.ts:557`; the word `duplicate_key` is not in the log. The line says so and does not claim more.

Only read
- The diff: a counter and the key in the test, one line in DECISIONS. No retry, limit or case changed; `newId` still makes the object and block ids.
- `x_bump_<n>` matches `KEY_PATTERN` (`/^[a-z][a-z0-9_]{0,39}$/`) and a counter cannot repeat. The test file is the same at fccd63fb6 and HEAD~1.

Not run: the plant on a checkout of fccd63fb6, full verify, `kpi:*`, browsers.
