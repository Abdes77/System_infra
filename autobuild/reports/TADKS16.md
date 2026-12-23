STATUS: BLOCKED

Written by the orchestrator, not by a builder: no agent was started for this step and nothing was built.

The review of TADKS15 (autobuild/reports/TADKS15.review.md, points 2 and 3) found that the guard's worst case can be lower than what
a platform may spend. The histories of this step must not be built on that rule. A new step, TADKS15B, mends the kernel first; the gate
of TADKS15 had already issued TADKS16, so the plan can only be changed from a rescue of it.
