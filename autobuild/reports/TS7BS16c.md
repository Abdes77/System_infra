STATUS: BLOCKED

Written by the track's orchestrator, not by a builder. No agent was started for attempt 2.

The step's work is complete in the working tree (attempt 1: every other check up to this one passed). It cannot pass the gate because the gate is wrong: the brief asks for `OPENING_WAITS_FOR = ['TS6B', 'TS6C', 'TS7B-F2', 'TS7B-F3']`, and the check in autobuild/plan.json still looks for the first two names alone. The orchestrator added the two findings to the brief after the merge of main and did not change the check. The plan needs a check for all four names.
