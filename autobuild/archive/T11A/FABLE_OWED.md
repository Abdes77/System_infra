# Fable reviews owed by track T11A

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T11A | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T11A/PLAN_REVIEW.md` |
| T11A | T11AS01 | independent review (isolation: schema, flag, dated tables) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `a1ed19b9`, `b737169d` |
| T11A | T11AS02 | independent review (isolation: owner function with security off inside it) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `72e5c619`, `656bd1bb` |
| T11A | T11AS03 | independent review (isolation: the write path) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `9e9bedeb`, `c3032b5e` |
| T11A | T11AS04 | independent review (isolation: readers of both tables, jobs.retry, audit.list) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `509314f4`, `2c837a75` |
| T11A | T11AS05 | independent review (isolation: remaining readers) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `a411bf0b`, `5e071e85` |
| T11A | T11AS07 | independent review (isolation: the migrator copies and deletes) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `596e4c84`, `4c0354c3` |
| T11A | T11AS01 attempt 3 | build retry the ladder gave to Fable, run on Opus at high | `autobuild/archive/T11A/reports/T11AS01.md`, commits `a1ed19b9` |
| T11A | T11AS01 attempt 4 | build retry the ladder gave to Fable, run on Opus at high | `autobuild/archive/T11A/reports/T11AS01.md`, commits `a1ed19b9` |
| T11A | T11AS10 attempt 3 | build retry the ladder gave to Fable, run on Opus at high | `autobuild/archive/T11A/reports/T11AS10.md`, commits `2a8175d0`, `5110084e` |
| T11A | merge of main (T06A) | independent review of the merged write path and tenancy contract (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT06A.review.md` |
| T11A | merge of main (T20A) | independent review of portal-users outbox count and tenancy merge (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT20A.review.md` |
