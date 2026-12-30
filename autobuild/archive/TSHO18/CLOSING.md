# Closing of TSHO18

- 7 of 7 steps done, none blocked or skipped. `main` 5656e4d24a merged in once.
- On commit 170f3c7930, on the build machine: `pnpm verify` exit 0 (163,045 passed, 89 skipped, 4,143 s, of which the tests are nearly all; the cap of 1,000 s is not met on this machine, no test failed) and `pnpm test:e2e` exit 0 (262 passed, 36.6 min). `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0. After that commit only this folder and the hand-over note changed.
- GitHub's jobs were not run: the pull requests of the lane waited for its machines.
- Draft pull request 316. Left: the chain session puts it in the lane; at the head merge `main` once and run what `autobuild/CHAIN.md` step 6 f names.
