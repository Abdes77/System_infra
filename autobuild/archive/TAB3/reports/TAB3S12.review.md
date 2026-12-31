
## After the first gate

The first gate of this review failed on one thing outside its changes. What follows is as the track session reported it; the review did not check it again.

- `tab3-checks.mjs verified TAB3S12` could not find the git tree 3ed5c3a7a30eed0b9d0e8c00fcc3c8663e1cbb7d. The builder's full run had recorded it on the previous machine, and it was never pushed.
- The track session rebuilt it with `git read-tree` and `git write-tree` from the builder's commit f737c4a8e without docs and autobuild. The id is identical.
- The check now passes ("changed by the review, covered by the next full run"). No code was changed for it.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tab3-checks.mjs`
- `autobuild/steps/tab3-verify.sh`
- `docs/contracts/tenancy.md`
- `packages/db/test/contract/platform-api.test.ts`
- `tools/contract-frozen.json`
