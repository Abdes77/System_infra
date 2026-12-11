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
| TFX2 | TFX2S01 | independent review of the `claimDue` lock clause in `packages/db/src/queue.ts` (done on Opus at high) | `git log --oneline --grep '^TFX2S01'`: ed3ed2ad, ed212da0 |
| TFX2 | TFX2S02 | independent review of the fake email provider and `readFakeInboxSince` in `packages/server/src/adapters/email-provider.ts` and `email.ts` (done on Opus at high) | `git log --oneline --grep '^TFX2S02'`: 6a76f9f6, dc758805 |
| T15X | plan review | completeness critic of the plan done on Opus (Fable reviews wait for the owner); no step of the track changes isolation, sign-in or permissions | `autobuild/archive/T15X/FABLE_OWED.md` |
| T07C | T07CS01 | independent review (section 12, tenant isolation) of `tenant.comments` and `tenant.activity` (`0720`, `0721`): protection, the append-only grants of `tenant.activity`, the extras lines, no foreign key or trigger; done on Opus at high, Fable second look owed | commits: 35550cfc, 64d8ad5c |
| T07C | T07CS03 | independent review (section 12, permissions and isolation) of `comments.list`, `create`, `edit`, `remove`: nothing without the store's `get`, order of refusals, author and `customize` rules, support sessions write nothing, attack cases 1, 2, 3, 5, 7; done on Opus at high, Fable second look owed | commits: 51204985, bae34699 |
| T07C | T07CS04 | independent review (section 12, permissions) of `commentRecipients` and the job `comments.notify`: each candidate through their own store (`recipientAccess`), the owner read without `systemPolicy`, no comment text in a notification, attack cases 4 and 6; done on Opus at high, Fable second look owed | commits: 684ce5b3, 6c6f966b |
| T07C | T07CS06 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07c.test.ts` through the real store and policy, the seven attack cases and the job case, the review list of design 5 (T07C) over the whole track; done on Opus at high, Fable second look owed | commits: f3d0f609, 4ee776d8 |
| T10A | T10AS01 | independent review (section 12) done on Opus at high; Fable second look owed: the migration `1000_print_outputs` and the isolation of `tenant.print_outputs` (primary key, `tenant_fn.protect`, no record data in the row) | `git log --oneline --grep '^T10AS01'`: e83e8e14, b49fb87d |
| T10A | T10AS04 | independent review (section 12) done on Opus at high; Fable second look owed: `printAccess` over `recipientAccess` and `loadImage` (the checks of a download, no `systemPolicy`) | `git log --oneline --grep '^T10AS04'`: 536bdee3, 6316b6dd |
| T10A | T10AS16 | independent review (section 12) done on Opus at high; Fable second look owed: `loadPrintCtx` and `buildPrint`: every read through the person's store, hidden fields blank, `strict` | `git log --oneline --grep '^T10AS16'`: 2691c446, 41249ca4 |
| T10A | T10AS05 | independent review (section 12) done on Opus at high; Fable second look owed: the job `print.render` and `print.outputs.cleanup`: the job acts as the person, one tenant per statement, nothing removed that is attached | `git log --oneline --grep '^T10AS05'`: 98892bc8, 11687f37 |
| T10A | T10AS06 | independent review (section 12) done on Opus at high; Fable second look owed: the six `print.*` procedures and the copy rule of permissions.md section 5.2 (`outputForDownload`) | `git log --oneline --grep '^T10AS06'`: 1ae2c11d, 5fcd8cd0 |
| T10A | T10AS07 | independent review (section 12) done on Opus at high; Fable second look owed: `print.outputAttach`: the three steps, the undo and the cleanup repair | `git log --oneline --grep '^T10AS07'`: 06b0950c, 836e6bff |
| T10A | T10AS08 | independent review (section 12) done on Opus at high; Fable second look owed: `renderEmailTemplate` and `print.emailPreview`: the recipient's access, hidden fields blank in subject, HTML and text | `git log --oneline --grep '^T10AS08'`: 4d417b2e, 552d7ef0 |
| T10A | T10AS11 | independent review (section 12) done on Opus at high; Fable second look owed: the permission matrix of part 10A (`part-10a.test.ts`, both storages) | `git log --oneline --grep '^T10AS11'`: 0489989e, 15966b73 |
| T10A | T10AS12 | independent review (section 12) done on Opus at high; Fable second look owed: the hardening: K1 cases over every print procedure, the permissions-version record of the job, the `print_preview` refusal and the `copyAllowed` re-check | `git log --oneline --grep '^T10AS12'`: 15096a76, 9a983e50 |
