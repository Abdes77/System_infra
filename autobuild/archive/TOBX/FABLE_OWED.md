# Fable reviews owed by track TOBX

Fable reviews wait for the owner (docs/DECISIONS.md, 9 December 2026). Each review below ran on
Opus at high effort by an agent that did not see the work; a Fable second look is owed.

| Step | What Fable was to do | Commits |
| --- | --- | --- |
| plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TOBX/PLAN_REVIEW.md` |
| TOBXS01 | second look at the review of the scrub patterns (secrets kept out of logs and error reports) | `9467e8e`, `826b93a` |
| TOBXS02 | second look at the independent review (`docs/REQUIREMENTS.md` section 12) of the route limiter and `clientIp` in front of every tenant's open routes, and at the track session's extra review of the review commit and its repair at closing | `ed067fb`, `117758b`, closing repair |
| TOBXS04 | second look at the independent review (section 12) of the open route `GET /api/health/ready` and its K1 case | `1df521a`, `5e72599` |
