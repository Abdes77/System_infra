# TOF3: hand-over

Chain E builds the whole track on `claude/final-build-tof3-e` (taken over from chain F's plan,
`abf9c8081d`). Base: TOF1S06aa, `fcc87d3c56`. Plan: `autobuild/plan.json`, briefs `autobuild/steps/TOF3S*.md`.
Migration `4201_offers.sql` was changed in place at the base: a local database made before is made anew.

| Step | State | Waits for |
| --- | --- | --- |
| S01 | being built | nothing |
| S02 | waits | TOF1S08 (the page of offers with versions), which waits for TOF1S06b |
| S03 | its database part (`4242`) touches functions of `4201` only; its server part waits | TOF1S09a, TOF2S06 (the order of `signup.start`) |
| S04 to S08 | wait | the whole of TOF1 and TOF2 |
| S09 to S11 | wait | also the second part of TUI26 (S04b, S06) and TOF1's `5998`; the numbers 6190 to 6199 are given |
| S12 | waits | all |
