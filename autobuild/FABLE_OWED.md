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
| T02B | T02BS03 | Independent review (isolation: the store seam decides which tenant table a statement reaches; also touches permissions/src/server/org.ts) (done on Opus at high) | commits 929f09d..030fff2 |
| T02B | T02BS04 | Independent review (isolation tests converted to split; frozen tenancy.md and contract support.ts changed) (done on Opus at high) | commits b09dbe9..87cb040 |
| T02B | T02BS07 | Independent review (isolation: the migrator copies tenant data between tables; frozen tenancy.md §8) (done on Opus at high) | commits 37ab4cb..0b80cdb |
| T02B | T02BS08 | Independent review (isolation: revert copies one tenant back under the exclusive lock) (done on Opus at high) | commits 6e6f2ad..53a3779 |
| T02B | T02BS17 | Independent review (permissions: new staff path into one tenant data, tenants.read) (done on Opus at high) | commits 32b7f6e..0a6e52b |
| T02B | T02BS18a | Independent review (isolation: the migrator copy-batch statements of the split engine) (done on Opus at high) | commits 8f8c8d0..2a40774 |
| T02B | T02BS20 | Independent review (isolation hardening of the whole track: attack cases, K1 self-test, tool env isolation) (done on Opus at high) | commits 28fa363..abfea3c |
| T07C | T07CS01 | independent review (section 12, tenant isolation) of `tenant.comments` and `tenant.activity` (`0720`, `0721`): protection, the append-only grants of `tenant.activity`, the extras lines, no foreign key or trigger; done on Opus at high, Fable second look owed | commits: 35550cfc, 64d8ad5c |
| T07C | T07CS03 | independent review (section 12, permissions and isolation) of `comments.list`, `create`, `edit`, `remove`: nothing without the store's `get`, order of refusals, author and `customize` rules, support sessions write nothing, attack cases 1, 2, 3, 5, 7; done on Opus at high, Fable second look owed | commits: 51204985, bae34699 |
| T07C | T07CS04 | independent review (section 12, permissions) of `commentRecipients` and the job `comments.notify`: each candidate through their own store (`recipientAccess`), the owner read without `systemPolicy`, no comment text in a notification, attack cases 4 and 6; done on Opus at high, Fable second look owed | commits: 684ce5b3, 6c6f966b |
| T07C | T07CS06 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07c.test.ts` through the real store and policy, the seven attack cases and the job case, the review list of design 5 (T07C) over the whole track; done on Opus at high, Fable second look owed | commits: f3d0f609, 4ee776d8 |
| T07D | T07DS03 | independent review (section 12, permissions) of `effectivePolicy` (hidden inherited by computed fields, all computed fields read-only), applied in `createRecordStore`, the request context and the workflow publish check; permissions.md §3, records.md §3.5; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS07 | independent review (section 12, permissions) of `checkRules` reading as the system through `systemReader`, `computed.ts` on `system-importers.allow.json` and in the frozen `system-importers.test.ts`, the refusal carrying only the rule id; permissions.md §6; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS08 | independent review (section 12, tenant isolation) of `formula.reconcile`, `formula.recalc` and `writeComputed` writing records as the system; records.md §6.15; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS09 | independent review (section 12, permissions and isolation) of `RecordStore.computed` and `records.computed` reading under the reader's permissions with `partial`; records.md §1; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10a | independent review (section 12, tenant isolation) of `tenant.formula_links`, `computeJobValues` and `RecordStore.recompute` computing and writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10b | independent review (section 12, tenant isolation) of `formula.recompute` (record events and `formula.values.changed`, targets through `formula_links` and `record_links`) writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS12 | independent review (section 12, permissions) of `formulas.*`: plans sent to browsers only when every input is visible, the grant `config.edit.data`, checks against the caller's draft; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS15 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07d.test.ts`, the eight attack cases and three job cases, the review list of design 5 (T07D); done on Opus at high, Fable second look owed | commits: (filled at build) |
