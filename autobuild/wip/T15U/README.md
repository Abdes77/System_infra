# Work of T15U that is ahead of the branch (30 December 2026)

Each step waits here for its turn: build gate, a whole green GitHub run, the gate of the review (board order 1031). In this order, each on top of the one before:

1. `T15US08.patch` (on 5fd557f585): built and reviewed, its reports in it.
2. `T15US09.patch`: built and reviewed, its reports in it; also the briefs after merge 7.
3. `T15US10-first-form.patch` (on T15US08 and 09 before merge 7): built; being changed so that only documents taxed by the provider start the job.
4. `T15US11.patch` (on T15US08 and 09 before merge 7): built, in review.

Apply with `git apply --3way --index`. This folder is deleted when T15US11 is on the branch.
