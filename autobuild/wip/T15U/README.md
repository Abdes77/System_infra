# Work of T15U that is ahead of the branch (30 December 2026, 09:40 UTC)

Steps, each built AND independently reviewed (reports and briefs in the patches), wait here for their turn: build gate, a whole green GitHub run, the gate of the review (board order 1031).
They were joined in this order on 5fd557f585 (T15US07 with main 5656e4d24a) and T15US08, each on top of the one before: `T15US09.patch`, `T15US10.patch`, `T15US11.patch`, `T15US12.patch`, `T15US13.patch`. T15US08 is on the branch since 1d8da558c0.

Apply with `git apply --3way --index`. A step's report and review come with its patch; put them back after `ab.mjs next`, which deletes the report it asks for. This folder is deleted when T15US11 is on the branch.

**Newer than the single patches:** `stack-09-to-13-and-required-review.patch` is T15US09 to T15US13 joined on the branch as it is at this commit (T15US08 with main 37dc321c4c), with the repair of the required review. T15US14 follows. They go onto the branch together and share one whole run (board orders 159, 1123 and chain A's word of 30 December, 12:04 UTC); each step then closes through its own gates on that code.
