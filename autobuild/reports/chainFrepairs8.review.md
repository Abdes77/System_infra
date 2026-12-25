# Review of the frozen contract changes of chain F repairs 8

Independent Claude review. The reviewer did not see the work. Branch `claude/chain-f-repairs-8`
at `ce77548a03`, against main `fccd63fb6`. The full review, with the planted faults, is
`autobuild/reviews/chain-f/R8-repairs-8.md`. Verdict: APPROVED.

Three frozen contracts changed, each for repair F3 (a `via` entry may name `action`, `read` or
`update`; the lines of a quote follow the right to change the quote). No contract test changed.

- `docs/contracts/records.md` §3.4: `AccessBranch` gains the optional `action`. With `update` the
  linked record must pass the target type's `read` and `update` rule of the same policy, each
  without its own branches; absent and `read` are the same; any other value never allows. Matches
  `packages/records/src/store/condition.ts` (`branchesOf`, `targetRule`, `targetConditions`). A
  policy without `action` compiles to the SQL it compiled to before. Right.
- `docs/contracts/permissions.md` §1.3, §2.2, §2.12, §2.14, §3.2: the entry shape and what is
  malformed, the branch carries the action, the action is part of the duplicate key and of the
  compared list, absent equals `read`, an unknown action does not compile. Matches `viaEntries`,
  `combine`, `checkedRule` (`packages/permissions/src/policy.ts`) and `canonicalVia`
  (`packages/permissions/src/rule-compare.ts`). A role without `action` gives the policy and the
  comparisons it gave before. Right.
- `docs/contracts/configuration.md` §2.8: an entry is `{ field }` or `{ field, action }` with
  `read` or `update`; any other member or value is `invalid_shape`. Matches
  `packages/config/src/format/schema.ts`. Right. The clause is one-way for readers: code from
  before it refuses the whole document that holds `action`. The release order and the roll-back
  are in `docs/RUNBOOK.md` ("Release the rule that the lines of a quote follow the quote") and the
  seed command asks before it publishes such a version (`tools/seed/templates.mjs`).

Proof: 36 planted faults over two rounds, each restored; every one that changes behaviour is
caught by a test of the branch (one has no effect). Tests ran in a private database of the
reviewer. Not run: the full `pnpm verify` and the browser suites.
