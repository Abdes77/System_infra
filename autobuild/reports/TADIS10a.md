STATUS: DONE

# TADIS10a: Whose lead it is by its time: the judgment

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

## Done when

- Every row of `page-time.json` gives its verdict: `pnpm test packages/server/test/advertising/leads/page-time.test.ts` gives "Test Files 1 passed, Tests 71 passed". The 56 rows (`page-proof-101` to `156`) run, also with the proofs in reverse order, and a test checks that no row of the file is left out.
- The attack cases of this step, among them the two sign-ins of which one still proves the Page (`page-proof-1`): same run; `page-proof-1, 3, 5, 7, 9, 11, 12, 13, 14, 15` and the table rows. `node autobuild/steps/tadi-checks.mjs attacks TADIS10a` gives "tadi-checks attacks: ok".
- 5,000 seeded histories against a slow reference walked minute by minute: same run. It compares the chain state, "was ever lost", the verdict of 8 leads per history, that a take without own form and own ad lies in a signed time, and the same result with events of one instant and answers of one round shuffled. Histories of the one order case below are left out (more than 4,500 of 5,000 are compared, asserted) and have their own test.
- `node autobuild/steps/tadi-checks.mjs free` gives ok; `attacks TADIS10a` ok; `scope TADIS10a` ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full verify: not run here (worktree under `/home/user/wt/`); see the Verify line.

Rule 14: nothing generic to search for. The rules are the product's own; `Date.parse` reads the instants; the test has a few lines of seeded generator (mulberry32), since no property-testing package is in the repository and none was added.

Provides: from `packages/server/src/advertising/leads/page-time.ts`
- `interface PageProof { from: string; signedFrom: string | null; until: string }`
- `interface PageLeadForm { ours: boolean; reading: boolean }`
- `type PageLeadAd = 'ours' | 'foreign' | 'unknown' | 'none'`
- `type PageLeadVerdict`: `{ verdict: 'take' }`, `{ verdict: 'drop'; why: 'clock' | 'before_hold' | 'not_ours' | 'form_not_read' }`, `{ verdict: 'hold'; why: 'newer_than_proof' | 'ad_unknown' }`
- `judgePageLead(input: { proofs: readonly PageProof[]; at: string; now: string; form: PageLeadForm; ad: PageLeadAd }): PageLeadVerdict`
- `interface ChainState { chainFrom: string | null; chainUntil: string | null; missingSince: string | null }`
- `type ListAnswer = 'has' | 'lacks' | 'broken'`
- `type ChainEvent = { kind: 'proved'; at: string } | { kind: 'lists'; at: string; answers: readonly ListAnswer[] }`
- `type NextChain = ChainState & { lost: boolean }`
- `nextChain(state: ChainState, event: ChainEvent): NextChain`

For TADIS09a: a chain that ended has `chainFrom` and `chainUntil` null, so the last proof time is not kept by this function. `PageProof.until` with `signedFrom` null signs nothing, so the caller may put any proof time it has there.

Deviations:
- `docs/DECISIONS.md`: two lines under the TADI heading (owned).
- "Order of equal events does not matter" holds but for one case the three members of the state cannot remember: the Page is already missing and, at the very same instant, a further round without it and a proof arrive. Round first: a new chain of that one instant; proof first: no chain and `missingSince` at that instant. No other time is signed either way.
- "An older event than the state is ignored" means older than `chainUntil` or `missingSince`. The time of a later round without the Page is not in the state, so a proof that lies between `missingSince` and that round and arrives after it is taken (a chain of that one instant; the next round ends it again).
- Not named by the brief: a time that is no ISO instant ending in `Z` is a `TypeError` that names the member only.

Skipped: none.
