# TOF1, first half: whole runs at GitHub

TOF1S03b: GitHub run 1740, every job green at e6add237f43fdc3cfaf04549a2964ebd61b6c88b

Pull request 370. The run covers TOF1S01a, TOF1S03 and TOF1S03b with main up to 07ecfa14fa, and TOF1S02 and TOF1S04 as they were built. `migrate` and `deploy` are skipped on a pull request. Two runs before it have no result of their own: each push stopped the browser jobs of the run before. In the one on 204c103851 one test failed, `packages/server/test/auth/signin-second-factor.test.ts` ("an altered ... value reads as none"): its changed signature is now and then the right one. Main's keeper has the repair; it comes with bundle 23.

After that run main 4321c84b0e was merged. Conflicts in `packages/server/src/auth/instance.ts` and `packages/server/src/procedures/members.ts` were solved by hand (change of sign-in): the review of TOF1S05 reads them. On the merged code typecheck, lint, check and 391 test files (10,615 tests) near the merge are green.
