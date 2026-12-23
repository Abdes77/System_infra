# Fable reviews owed by track TINB4

Fable reviews wait for the owner (autobuild/CHAIN.md, "Fable reviews wait for the owner"). Each
review below was done on Opus at high effort, by an agent that did not see the work; the Fable
second look is owed. At closing this file moves to `autobuild/archive/TINB4/FABLE_OWED.md` and
the same lines go into the trunk's `autobuild/FABLE_OWED.md`.

| Step | What Fable was to do | Commits |
| --- | --- | --- |
| plan review | completeness and architecture critic of the plan (run on Opus at high) | `PLAN_REVIEW.md` |
| TINB4S01 | independent review of tenant 3630, 3631 and the lead fields (tenant isolation) done on Opus at high; Fable second look owed. The Opus reviewer read the builder's report before forming its own findings, so do not count that review as blind | git log --oneline --grep '^TINB4S01' |
| TINB4S03 | independent review of matching and of which keys attach an identity (lead isolation) done on Opus at high; one high problem repaired (a typed key could attach the person who later proves it); Fable second look owed | git log --oneline --grep '^TINB4S03' |
