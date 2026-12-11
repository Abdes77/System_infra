# Fable reviews owed (one list for the whole build)

The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T10P | T10PS03 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T10P | T10PS09 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S17 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| TOBS | TOBS02 | independent review (section 12, tenant isolation) done on Opus; Fable second look owed | `autobuild/archive/TOBS/FABLE_OWED.md` |
| TOBS | TOBS03 | independent review (section 12, tenant isolation) done on Opus; Fable second look owed | `autobuild/archive/TOBS/FABLE_OWED.md` |
| TOBS | TOBS04 | independent review (section 12, tenant isolation) done on Opus; Fable second look owed | `autobuild/archive/TOBS/FABLE_OWED.md` |
| T08C | T08CS05 | second look at `buildServicePolicy` and `coverIssues` (permissions review done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T08C | T08CS06 | second look at the editing path of workflows and the `connections.*` grant (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T08C | T08CS06 (T08CS01's row) | second look at the `workflow` row of `grantOfKind` and `forbiddenOp` (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T08C | T08CS07 | second look at the publish and rollback check (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T08C | T08CS08 | second look at `workflows.check` (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T08C | T08CS09 | second look at the hardening pass (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| TFX1 | TFX1S02 | independent review of the `pingDb` repair in `packages/db/src/platform-api.ts` (done on Opus at high) | `git log --oneline --grep '^TFX1S02'`: 5e273e74, a47a8f22 |
| TFX1 | TFX1S03 | independent review of the units repair: the closure statements of `packages/permissions/src/server/org.ts` (done on Opus at high) | `git log --oneline --grep '^TFX1S03'`: 9efe8847, 64f264d4 |
| TFX1 | TFX1S05 | independent review of the isolation-probe and leak repairs (done on Opus at high) | `git log --oneline --grep '^TFX1S05'`: 5dbea8be, 6e27a94e |
| T15X | plan review | completeness critic of the plan done on Opus (Fable reviews wait for the owner); no step of the track changes isolation, sign-in or permissions | `autobuild/archive/T15X/FABLE_OWED.md` |
| T08E | T08ES01 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES02 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES03 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES04 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES05 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES06 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES07 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES19 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES08 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES09 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES10 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES20 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES11 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES21 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES13 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES18 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES14 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES15 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES16a | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES18b | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | plan review | completeness critic of the plan done on Opus (Fable reviews wait for the owner) | `autobuild/archive/T08E/PLAN_REVIEW.md` |
