# TAS1 is paused between two steps

Since 04:10 UTC, 25 December 2026: the account's usage is nearly full (cut at about 05:05 UTC), and TAS1S02c with its full verify (35 minutes here) would not end before it.

- Done, reviewed and pushed: TAS1S01, S01b, S02a, S02b (4 of 31). No step is in progress; nothing half built is in the working tree.
- Next: `node autobuild/ab.mjs resume`, then `next` gives TAS1S02c. Its draft with the corrections is in `autobuild/wip/TAS1-draft-s02c/`; its brief says how to use it.
- Go on when the chain session writes that usage is back (weekly reset: Thursday 13:00 UTC or as it says), or when a check-in finds that agents can be started again. Then delete this file.
- Before TAS1S04: TAS8 must be merged. TAS1S07 (and the live cases of S09, S12) waits for TAS8's reviewed commit with the closed sentence forms of `permit.ts`; its brief is then planned again.
