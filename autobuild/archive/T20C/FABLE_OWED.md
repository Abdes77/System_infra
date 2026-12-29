# Fable reviews owed by track T20C

Owner rule (9 December 2026): no agent runs on Fable. Each task below ran on Opus at high instead, by
an agent that did not see the work; the Fable pass runs only when the owner says so. T20CS05 writes
the rows from the `Fable owed:` lines of the step reports. At closing this file
moves to `autobuild/archive/T20C/FABLE_OWED.md` and its lines go into the trunk's
`autobuild/FABLE_OWED.md`.

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
| T20C | T20CS01 | independent review of the portal's request charging (tenant bucket, subject keys, sign-in routes) done on Opus at high; Fable second look owed | git log --oneline --grep '^T20CS01' |
| T20C | T20CS02 | independent review of the ceiling on portal users (count, lock, refusal, limits.status) done on Opus at high; Fable second look owed | git log --oneline --grep '^T20CS02' |
| T20C | T20CS03 | security review of the portal's fair use (throttles by spelling, subject keys, refusals, ceiling) done on Opus at high; Fable second look owed; it includes the sign-in repair d40810833, made in the step's review | git log --oneline --grep '^T20CS03' |
| T20C | plan review | the plan review of the track (completeness and architecture, and the replan of 23 December) done on Opus at high; Fable second look owed (`autobuild/PLAN_REVIEW.md`) | 611b22ce2, ffec05027, 999e89c03 |
