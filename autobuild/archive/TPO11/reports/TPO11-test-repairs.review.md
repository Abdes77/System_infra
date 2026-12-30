# TPO11: independent review of the ten test repairs taken early

Ten commits of other chains, test files only, cherry-picked unchanged: a831a084de d71a5cffb2 d460ba0d34 02a3105b45 (keeper-repairs-20-a) and e6d97a1a13 65e22e95d0 80c6b5d728 63f773050a 0dd2b14924 15aada37cc (bundle 13). Read only; the reviewer did not see the work and ran nothing.

Verdict: all ten sound. No assertion lost or looser, no raised limit on an existing case, no skip, no retry. The isolation case (d71a5cffb2) still shows a leak: the strays of the two other tenants are equally deletable, and their state and fingerprints are asserted.

Two gaps that do not block, both around a831a084de, for the chain that owns it:

1. `packages/server/test/billing/advance-support.ts:61-85`: when the 120 s hook times out while it waits for the lock, `release` is not set yet; the queued lock is granted later and kept until that worker ends, so the other files that sweep wait too. Only after a hook that is already red. Repair: a `lock_timeout` just under 120 s.
2. `packages/server-admin/test/tenants/reopen.test.ts:66-82` calls `billing_advance` on the shared database without the lock, so the old race with the notice tests can still happen there.

Proved before only by passing, and no longer: one run that sends 1,100 index rows and also works out 1,100 verdicts (65e22e95d0); a zip of 101 full tables in one collect (e6d97a1a13); any start order of the three later callers (d460ba0d34).
