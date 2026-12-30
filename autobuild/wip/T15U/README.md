# Work of T15U that is ahead of the branch (30 December 2026, 09:40 UTC)

Steps, each built AND independently reviewed (reports and briefs in the patches), wait here for their turn: build gate, a whole green GitHub run, the gate of the review (board order 1031).
They were joined in this order on 5fd557f585 (T15US07 with main 5656e4d24a) and T15US08, each on top of the one before: `T15US09.patch`, `T15US10.patch`, `T15US11.patch`, `T15US12.patch`, `T15US13.patch` (this one in review). T15US08 is on the branch since 1d8da558c0.

Apply with `git apply --3way --index`. A step's report and review come with its patch; put them back after `ab.mjs next`, which deletes the report it asks for. This folder is deleted when T15US11 is on the branch.
