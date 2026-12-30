# Fable reviews owed (one list for the whole build)

Until 22 December 2026: The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

**Changed on 22 December 2026** (the owner: "Fable should be used when it is required"): the reviews no longer wait for the end. `autobuild/COORDINATION.md` section 13 names the four kinds of review that are required on Fable; a line below of one of those kinds is still owed and is done now, as each account's Fable usage allows; every other line is closed as done on Opus. The keeper of main sorts the list once.

Done on 30 December 2026 and taken off the list: the nineteen rows of track TADY, by one review of its whole money code on the merged head (`autobuild/archive/TADY/reports/MERGE29.review.md`; its repairs, reviewed as usual, in `MERGE29R.review.md`).

Done on Fable on 29 December 2026 and taken off the list: the two rows of track TSI1, S11 with the two merges of main (`autobuild/archive/TSI1/reports/TSI1S11.fable.review.md`) and S12a (`autobuild/archive/TSI1/reports/TSI1S12a.fable.review.md`). No must finding; what they led to is in `autobuild/archive/TSI1/reports/TSI1.repairs2.md`.

Done on 25 December 2026 and taken off the list: the five rows of track TS9C (its reports `autobuild/archive/TS9C/reports/*.fable.review.md`, no must finding).

Done on 23 December 2026 and taken off the list: the design review of part 45 (`docs/design/part-45-review.md`, "Second review").

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T10P | T10PS03 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| TINB | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TINB/PLAN_REVIEW.md` |
| T10P | T10PS09 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S17 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T15V | T15VS01 | review of the shared vendor request (network boundary carrying the access point's key), done on Opus at high | commits `2658350058d1`, `d636cf7e` |
| T15V | T15VS01 (review repair) | independent review of the `closureMove` delete rewrite in `packages/permissions/src/server/org.ts` (permissions area), done on Opus at high: approve | `d636cf7e`; `autobuild/reviews/T15VS01-org-closure.independent-review.md` |
| T15V | T15VS04 | review of the Storecove access-point adapter (handles the API key), done on Opus at high | commits `16b2d0ed52a3`, review commit of T15VS04 |
| T15V | T15VS05 | review of the access-point stand-in tests and the key-leak proof, done on Opus at high | commits `029705199ead`, review commit of T15VS05 |
| T15V | T15VS07 | review of the harden step of both adapters (network boundary carrying the key), done on Opus at high | commits `6f5bce906b90`, review commit of T15VS07 |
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
| T12C | T12CS13 | independent review (section 12, permissions: the step may repair permission code; it repaired none) done on Opus at high under the owner rule of 9 December; Fable second look owed | `autobuild/archive/T12C/` (reports T12CS13.md, T12CS13.review.md) |
| T12C | T12CS14a | independent review (section 12, `@erp/permissions/contract` sub-path export) done on Opus at high; Fable second look owed | `autobuild/archive/T12C/FABLE_OWED.md` |
| T07C | T07CS01 | independent review (section 12, tenant isolation) of `tenant.comments` and `tenant.activity` (`0720`, `0721`): protection, the append-only grants of `tenant.activity`, the extras lines, no foreign key or trigger; done on Opus at high, Fable second look owed | commits: 35550cfc, 64d8ad5c |
| T07C | T07CS03 | independent review (section 12, permissions and isolation) of `comments.list`, `create`, `edit`, `remove`: nothing without the store's `get`, order of refusals, author and `customize` rules, support sessions write nothing, attack cases 1, 2, 3, 5, 7; done on Opus at high, Fable second look owed | commits: 51204985, bae34699 |
| T07C | T07CS04 | independent review (section 12, permissions) of `commentRecipients` and the job `comments.notify`: each candidate through their own store (`recipientAccess`), the owner read without `systemPolicy`, no comment text in a notification, attack cases 4 and 6; done on Opus at high, Fable second look owed | commits: 684ce5b3, 6c6f966b |
| T07C | T07CS06 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07c.test.ts` through the real store and policy, the seven attack cases and the job case, the review list of design 5 (T07C) over the whole track; done on Opus at high, Fable second look owed | commits: f3d0f609, 4ee776d8 |
| T12C | merge of main | independent review of `condition.ts` link-rule branches over main's split tables, done on Opus at high; Fable second look owed | `autobuild/archive/T12C/FABLE_OWED.md` |
| T10A | T10AS01 | independent review (section 12) done on Opus at high; Fable second look owed: the migration `1000_print_outputs` and the isolation of `tenant.print_outputs` (primary key, `tenant_fn.protect`, no record data in the row) | `git log --oneline --grep '^T10AS01'`: e83e8e14, b49fb87d |
| T10A | T10AS04 | independent review (section 12) done on Opus at high; Fable second look owed: `printAccess` over `recipientAccess` and `loadImage` (the checks of a download, no `systemPolicy`) | `git log --oneline --grep '^T10AS04'`: 536bdee3, 6316b6dd |
| T10A | T10AS16 | independent review (section 12) done on Opus at high; Fable second look owed: `loadPrintCtx` and `buildPrint`: every read through the person's store, hidden fields blank, `strict` | `git log --oneline --grep '^T10AS16'`: 2691c446, 41249ca4 |
| T10A | T10AS05 | independent review (section 12) done on Opus at high; Fable second look owed: the job `print.render` and `print.outputs.cleanup`: the job acts as the person, one tenant per statement, nothing removed that is attached | `git log --oneline --grep '^T10AS05'`: 98892bc8, 11687f37 |
| T10A | T10AS06 | independent review (section 12) done on Opus at high; Fable second look owed: the six `print.*` procedures and the copy rule of permissions.md section 5.2 (`outputForDownload`) | `git log --oneline --grep '^T10AS06'`: 1ae2c11d, 5fcd8cd0 |
| T10A | T10AS07 | independent review (section 12) done on Opus at high; Fable second look owed: `print.outputAttach`: the three steps, the undo and the cleanup repair | `git log --oneline --grep '^T10AS07'`: 06b0950c, 836e6bff |
| T10A | T10AS08 | independent review (section 12) done on Opus at high; Fable second look owed: `renderEmailTemplate` and `print.emailPreview`: the recipient's access, hidden fields blank in subject, HTML and text | `git log --oneline --grep '^T10AS08'`: 4d417b2e, 552d7ef0 |
| T10A | T10AS11 | independent review (section 12) done on Opus at high; Fable second look owed: the permission matrix of part 10A (`part-10a.test.ts`, both storages) | `git log --oneline --grep '^T10AS11'`: 0489989e, 15966b73 |
| T10A | T10AS12 | independent review (section 12) done on Opus at high; Fable second look owed: the hardening: K1 cases over every print procedure, the permissions-version record of the job, the `print_preview` refusal and the `copyAllowed` re-check | `git log --oneline --grep '^T10AS12'`: 15096a76, 9a983e50 |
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
| TDEP | TDEPS03 (review) | Independent review (sign-in host rules: the test hosting mode, the platform hosts, self-signup off) (done on Opus at high) | commits b163b873..4bedf017 |
| TDEP | TDEPS04 | Independent review, section 12 (sign-in and tenant isolation of the test hosting mode; one gap found and fixed: APP_ENV spelled as production) (done on Opus at high) | commit 59d6341d |
| TDEP | TDEPS04 (review) | Review of the TDEPS04 fix and its tests (done on Opus at high) | commit 2a9fe880 |
| TDEP | plan (completeness critic) | Completeness critic of the track's plan (run on Opus, 10 December 2026) | `autobuild/archive/TDEP/SPEC.md`, `autobuild/archive/TDEP/steps/` |
| T10B | T10BS01 | independent review (section 12, permissions; frozen `docs/contracts/records.md` §6.7) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: `thenBy` of `store.totals` through the same policy and `fieldSql` path as `groupBy`, the unchanged SQL of queries without it, the record line | commits: 0581526a, a829d1af |
| T10B | T10BS13 | independent review (section 12, tenant isolation and permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the loader's report flag: exact counts, hidden measures as null, key labels and names, the deadline, every read through the person's store | commits: 2fcf7968, f11d357c |
| T10B | T10BS04 | independent review (section 12, tenant isolation) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: `buildPrint`'s report root, `exportReport` and the jobs `reports.export.pdf` and `.xlsx`: built only through the person's store, the notification only to the person who asked, report files cleaned up and not attachable | commits: 1042250f, a62b4f54 (plus "autobuild: taken over" commits 92ddae33, b193d0dd) |
| T10B | T10BS05 | independent review (section 12, permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the procedure `reports.export` (both feature keys, the page from the caller's configuration, `vars` checks, the shared locked limit) and the audit of `records.exportCsv` | commits: edb1a214, f0d684fb |
| T10B | T10BS08 | independent review (section 12, permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the permission matrix of part 10B (`part-10b.test.ts`, both storages, the API path and the file path, oracle independent of the code) | commits: 1123e6ff, a68191e3 |
| T10B | T10BS09 | independent review (section 12, isolation and permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the hardening pass over the track (the review list of design 5, attack case 3, spreadsheet cells, the threat-model row, any KPI tuning) | commits: 2ac2b555, a4c26cbb |
| T12C | CI repair 575dc639 | independent review of `compileExpr` `in` lists (every read and write condition), done on Opus at high; Fable second look owed | `autobuild/archive/T12C/FABLE_OWED.md` |
| T12C | T12CS01–T12CS09, T12CS12 | reviews **done on Fable 10 December 2026** (against the owner rule of 9 December; counted as done by the owner's conversation, 11 December): the end pass does not repeat them | `autobuild/archive/T12C/` |
| TINB | TINBS01 | independent review of the inbox tables and platform_api.inbox_route_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS02 | independent review of permissions.md §6.1 (inbox/records.ts as system importer) and the binding, done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS04 | independent review of resolveSocketTarget and mail-socket.ts (outgoing-call gate) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS07 | independent review of the ingest and lead resolution (system store writes, isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS09 | independent review of queueOutbound (member rights, ids first) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS18 | independent review of the inbox.send job (exactly-once parts, suppression, secrets) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS10 | independent review of the webhook route (mapping to the tenant, signature before write) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS11 | independent review of inbox.settings.*, inbox.channels.*, inbox.test.receive (permissions, route claim, secrets) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS17 | independent review of inbox.conversations.*, inbox.messages.*, inbox.leads.* (permissions, ids re-checked) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS12 | independent review of the sweeper, the route reconcile and the received notification (isolation, routes) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
| TINB | TINBS14 | independent whole-track isolation review (design 6 and 13 L7) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |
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
| TRST1 | TRST1S01 | second look at the independent isolation review of the owner functions restore_stage_put, restore_stage_clear, restore_swap and the tenancy §1.4, §1.7, §2.5 change (done on Opus at high) | 4bae752, 0196847 |
| TRST1 | TRST1S03 | second look at the independent review of the snapshot reads (admin credential, host rule) and the fake source's superuser copies (done on Opus at high) | 57acd0c, be96692 |
| TRST1 | TRST1S04 | second look at the independent review of the Neon source (platform key, outside calls, branch clean-up) (done on Opus at high) | b204f4f, 8404356 |
| TRST1 | TRST1S05a | second look at the read grant on meta.schema_migrations and meta.online_steps for erp_admin added in packages/db/src/migrate.ts (outside the brief; reviewed on Opus at high) | be3c32d, 290b914 |
| TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, applied-row check, config republish, outbox set-aside, replay hooks, pointers) (done on Opus at high) | e3544fe, b911bd7 |
| TRST1 | TRST1S07 | second look at the independent sign-in review of auth/tenant-restore.ts (memberships narrowed, sessions ended, B untouched) (done on Opus at high) | bda93cf, e6c008b |
| TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | 4ebbf41, 2903702 |
| TRST1 | TRST1S09 | second look at the independent permissions review of pnpm tenant:restore (staff, permission and feature on preview, start, resume, cancel) (done on Opus at high) | dd9ec34, 0e2a5fb |
| TRST1 | TRST1S10 | second look at the independent isolation review of the restore's K1 cases and their fixes (done on Opus at high) | 62bb035, a0711f7 |
| TRST1 | TRST1S12 | second look at the independent review of the whole track (isolation, sign-in, permissions; design section 5) and its fixes (request audit, access review at start, command feature check) (done on Opus at high) | 2eaca53, 8502161 |
| TRST1 | merge review | second look at the independent review of the merge of main (tenancy §1.4/§1.7, TENANT_TABLES kinds of main's tables, snapshot storage) and its fixes (records_copying guard, swap recheck of the layout, split counts) (done on Opus at high) | 656537cf..cbb05d80 |
| TRST1 | merge-fix review | second look at the independent review of the merge review's fixes (record-layout guard and swap recheck, per-page layout recheck in the count) (done on Opus at high) | cbb05d80, 67a4ca9f |
| TPERF | TPERFS03 | second look at the independent review (`docs/REQUIREMENTS.md` section 12) of the scoped-read change: `orgUnit` reads served through the record index (done on Opus at high; Fable second look owed) | `7f29831d`, `9eeefb1f` |
| TPERF | TPERFS06a (review) | second look at the review of the change to the isolation test CF-9 (`packages/server/test/isolation/client-functions.test.ts`; reviewed on Opus at high) | `6f962166`, `6fc8ca9b` |
| T19A | T19AS02 | independent review of the script runtime `core.mjs` (the `fetch` guard to the origin of `apiBase`, the call count, log and output limits, no environment read; design part 19 section 5) done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS06 | independent review of the local stand-in (child process, permission flags, empty environment, wall-clock kill, output cap), and its production refusal (design part 19 section 5) done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS08 | independent review of the Cloudflare dispatch Worker's signature check (300 s window, constant time) and the outbound Worker's host rule (design part 19 section 5) done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS10 | independent review of `platform_api.script_run_target` and `scripts_of_tenant` (trust of the tenant id, no code returned, grants) and the frozen change to `docs/contracts/tenancy.md` §3 done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS07 | independent review of the Cloudflare adapter (signing of `x-erp-dispatch`, secrets never in messages, redirects refused, logging off in the upload metadata, failure mapping; design part 19 section 5) done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS09 | independent review of the script tables (`tenant.script_invocations` protected with `tenant_id` first, no client reach to `platform.script*`, restore kinds; tenant isolation) done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS11 | independent review of the integration repairs in `packages/script-sdk/runtime/worker.mjs` (run serialisation per isolate) and `packages/script-sdk/runtime/core.mjs` (restore of fetch and console only while they are the run's own, a review fix) done on Opus at high; Fable second look owed | commits: see step |
| TOAU | plan review | completeness and architecture critic of the plan (run on Opus at high; Fable reviews wait for the owner) | `autobuild/archive/TOAU/PLAN_REVIEW.md` |
| TINB2 | plan review | completeness and architecture critic of the plan (run on Opus at high) | autobuild/archive/TINB2/PLAN_REVIEW.md |
| TVSP | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TVSP/PLAN_REVIEW.md` |
| TVSP | TVSPS04 | review of the shared test setup (`packages/db/src/testing.ts`, `tools/db/global-setup.mjs`, `tools/db/lib.mjs`, `vitest.config.ts`): no review passed its gate (the split test run timed out), so the step is "not reviewed"; a first review is owed, then the Fable look | `git log --oneline --grep '^TVSPS04'`: 7fa01cb1, 09e06ec4 |
| TVSP | TVSPS05a | second look at the review of the changed isolation and permission test helpers (`packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`, `packages/server/test/email/tenant-support.ts`; no product code; reviewed on Opus at high, K1 and K2 pass) | 8288033f, f95aecb4 |
| TOAU | TOAUS01 | independent review of integration_oauth and platform_api.oauth_state_put/peek/take (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS02 | independent review of ConnectorDef.oauth and the OAuth flow code (client secrets, tokens) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS03 | independent review of the OAuth token store (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS04 | independent review of connections.oauth.start and .status (permissions, sign-in-like start) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS05 | independent review of the OAuth callback and finish (sign-in-like routes) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS06 | independent review of the refresh in callConnector and client credentials (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS07 | independent review of the schedule connections.oauth.refresh and the notification connections.oauth.failed (tenant jobs) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS08 | independent review of revoke on remove (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| TOAU | TOAUS10 | independent whole-track review (state, PKCE, redirect, token handling, refresh races) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |
| T21B | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T21B/PLAN_REVIEW.md` |
| T21B | T21BS01 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `653a6fdc`, `5fb1c815` |
| T21B | T21BS02 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `a184fbc8`, `d9833fcf` |
| T21B | T21BS03 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `41b83510`, `acafbe46` |
| T21B | T21BS04 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `cc87e3c4`, `8dd8ea6b` |
| T21B | T21BS05 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `1f697cd9`, `8b449e62` |
| TVSP | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TVSP/PLAN_REVIEW.md` |
| TVSP | TVSPS04 | review of the shared test setup (`packages/db/src/testing.ts`, `tools/db/global-setup.mjs`, `tools/db/lib.mjs`, `vitest.config.ts`): no review passed its gate (the split test run timed out), so the step is "not reviewed"; a first review is owed, then the Fable look | `git log --oneline --grep '^TVSPS04'`: 7fa01cb1, 09e06ec4 |
| TVSP | TVSPS05a | second look at the review of the changed isolation and permission test helpers (`packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`, `packages/server/test/email/tenant-support.ts`; no product code; reviewed on Opus at high, K1 and K2 pass) | 8288033f, f95aecb4 |
| TINB3 | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TINB3/PLAN_REVIEW.md` |
| TINB3 | TINB3S01 (attempt 3) | build retry the script sent to fable, run on Opus at high instead | step commits of TINB3S01 |
| TINB3 | TINB3S01 | independent review of tables 3620 and 3621 and the AI settings schema (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TINB3 | TINB3S02 (attempt 3) | build retry the script sent to fable, run on Opus at high instead | step commits of TINB3S02 |
| TINB3 | TINB3S06 | independent review of the reply job and queueOutbound's within (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TINB3 | TINB3S07 | independent review of takeover, signals, opt-out, the send-time withhold and inbox.handoff recipients (permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TINB3 | TINB3S08 | independent review of the inbox AI procedures and draft rights (permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TINB3 | TINB3S09 | independent review of the hardening repairs and the ai_state matrix rows (tenant isolation, permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TINB3 | TINB3S10 | independent whole-track review (AI reach, customer text as data, takeover order, limit, drafts) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |
| TS9M | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TS9M/PLAN_REVIEW.md` |
| TS9M | TS9MS08 | second look at the exact reduction (`toConstraints`, `intersect`, `holds`, TS9MS01) and its generated proof (TS9MS08); section-12 review done on Opus at high (commits 76c0926d, 7a0dc991, e5f8baee) | `autobuild/archive/TS9M/FABLE_OWED.md` |
| TS9M | TS9MS02 | second look at `matchRollup` (who gets an answer from stored totals) and `defHash`; section-12 review done on Opus at high (commits e186181d, bd83f6da) | `autobuild/archive/TS9M/FABLE_OWED.md` |
| TS9M | TS9MS02 | build attempt 3, which the retry ladder sent to Fable, ran on Opus at high | `autobuild/archive/TS9M/FABLE_OWED.md` |
| T09B | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/T09B/PLAN_REVIEW.md` |
| T09B | T09BS02 | second look at the keep rule of views in `resolveConfig` and the `views.core` feature rule of `draftApply` (review done on Opus at high) | `autobuild/archive/T09B/FABLE_OWED.md` |
| T09B | T09BS04 | second look at every path by which a view reaches a user or a draft, and the view expansion (review done on Opus at high) | `autobuild/archive/T09B/FABLE_OWED.md` |
| T19W | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T19W/PLAN_REVIEW.md` |
| T19W | T19WS01 | second look at the independent review of the host alias (`createApp` option `workspace`, only its host, only a tenant with `staff`), done on Opus at high | `autobuild/archive/T19W/FABLE_OWED.md` |
| T19W | T19WS02 | second look at the independent review of sessions on the workspace host (foreign sessions and hand-offs refused), done on Opus at high | `autobuild/archive/T19W/FABLE_OWED.md` |
| T19W | T19WS03 | whole-track second look (host alias, sessions, K1 case 11, the `workspace-host` self-test fault), done on Opus at high | `autobuild/archive/T19W/FABLE_OWED.md` |
| TS7D | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TS7D/PLAN_REVIEW.md` |
| TS7D | TS7DS01 | independent review of design part 31, 5.2 (signed bytes, header parsing, constant-time checks, key loading) of `@erp/regions`, done on Opus at high; Fable second look owed | `git log --oneline --grep '^TS7DS01'`: 10e3f71e, 11a2745b |
| TOBX | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TOBX/PLAN_REVIEW.md` |
| TOBX | TOBXS01 | second look at the review of the scrub patterns (done on Opus at high) | `9467e8e`, `826b93a` |
| TOBX | TOBXS02 | second look at the independent review (section 12) of the route limiter and `clientIp`, the track session's extra review of the review commit, and the closing repair (done on Opus at high) | `autobuild/archive/TOBX/FABLE_OWED.md` |
| TOBX | TOBXS04 | second look at the independent review (section 12) of `GET /api/health/ready` (done on Opus at high) | `1df521a`, `5e72599` |
| TS7A | plan review | completeness and architecture critic of the plan (run on Opus at high); done on Opus, sufficient by the owner's rule of 22 December 2026 | `autobuild/archive/TS7A/PLAN_REVIEW.md` |
| TS7A | TS7AS03 | independent review of roles and `standby:init` (role attributes, publication; spec named Fable; done on Opus at high); done on Fable at high on 22 December 2026 in the review of TS7AS11b (`autobuild/archive/TS7A/reports/TS7AS11b.review.md`) | commits of TS7AS03 on `claude/final-build-ts7a` |
| TS7A | TS7AS06 | independent review of the switch-over database stages (fence, open; spec named Fable; done on Opus at high); done on Fable at high on 22 December 2026 in the review of TS7AS11b (`autobuild/archive/TS7A/reports/TS7AS11b.review.md`) | commits of TS7AS06 on `claude/final-build-ts7a` |
| TS7A | TS7AS11 | end-to-end security review of the standby (roles, publication list, fence, switch order, secrets; spec named Fable; done on Opus at high); done on Fable at high on 22 December 2026 in the review of TS7AS11b (`autobuild/archive/TS7A/reports/TS7AS11b.review.md`) | commits of TS7AS11 on `claude/final-build-ts7a` |
| T11D | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T11D/PLAN_REVIEW.md` |
| T11D | T11DS04 | independent permissions review (section 12) of the six fleet and alert staff procedures, `fleet.read`, `alerts.manage`, and the role migration (spec: Fable at high; run on Opus at high) | `git log --oneline --grep '^T11DS04'` |
| T11D | T11DS02 | independent isolation review (section 12) of the health pass's admin reads of every tenant database and the grouped open-failure count over `erp_dispatch` (run on Opus at high) | `git log --oneline --grep '^T11DS02'` |
| T11D | T11DS03b | independent isolation review (section 12) of the hourly isolation check and the five alert rules (run on Opus at high) | `git log --oneline --grep '^T11DS03b'` |
| T11D | T11DS05 | independent isolation review (section 12) of the T11D K1 cases and their fixes (run on Opus at high) | `git log --oneline --grep '^T11DS05'` |
| T11D | T11DS04b | independent permissions review (section 12) of the `tenants.list` health input and summary field (run on Opus at high) | `git log --oneline --grep '^T11DS04b'` |
| TSET | plan review | completeness and architecture critic of the plan ran on Opus at high instead of Fable | `autobuild/archive/TSET/PLAN_REVIEW.md` |
| TSET | TSETS03 | independent review of tenant.module_settings, platform.module_setting_presets and platform_api.module_setting_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS04 | independent review of the settings store and per-request resolver (tenant data path) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS05 | independent review of settings.module.get/set/reset (permissions, grant customize) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS06 | independent review of staff.settingPresets.* (staff permissions, preset writes) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS08 | hardening pass (13 attack cases, repairs) reviewed inside the independent whole-track review TSETS09 on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS09 | independent whole-track review (isolation and permissions of the settings registry) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| T08D | plan review | completeness and architecture critic of the plan (run on opus at high, chain B) | `autobuild/archive/T08D/PLAN_REVIEW.md` |
| TOAU | closing S1/S2 fix (6b0bd4f7) | independent security review of the refresh-lease and connectors.core repair (run on Opus at high; Fable reviews wait for the owner) | `autobuild/merge-checks/TOAU-S1S2.review.md` |
| T07D | T07DS03 | independent review (section 12, permissions) of `effectivePolicy` (hidden inherited by computed fields, all computed fields read-only), applied in `createRecordStore`, the request context and the workflow publish check; permissions.md §3, records.md §3.5; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS07 | independent review (section 12, permissions) of `checkRules` reading as the system through `systemReader`, `computed.ts` on `system-importers.allow.json` and in the frozen `system-importers.test.ts`, the refusal carrying only the rule id; permissions.md §6; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS08 | independent review (section 12, tenant isolation) of `formula.reconcile`, `formula.recalc` and `writeComputed` writing records as the system; records.md §6.15; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS09 | independent review (section 12, permissions and isolation) of `RecordStore.computed` and `records.computed` reading under the reader's permissions with `partial`; records.md §1; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10a | independent review (section 12, tenant isolation) of `tenant.formula_links`, `computeJobValues` and `RecordStore.recompute` computing and writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10b | independent review (section 12, tenant isolation) of `formula.recompute` (record events and `formula.values.changed`, targets through `formula_links` and `record_links`) writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS12 | independent review (section 12, permissions) of `formulas.*`: plans sent to browsers only when every input is visible, the grant `config.edit.data`, checks against the caller's draft; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS15 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07d.test.ts`, the eight attack cases and three job cases, the review list of design 5 (T07D); extra scope added at the milestone refresh: `config.resolved` (`resolveConfig` applies `effectivePolicy`, no computed field or formula text over a hidden input, computed fields `readonly: true`; configuration.md §5.5, §5.8); done on Opus at high, Fable second look owed | commits: (filled at build) |
| T10D | T10DS01 | second look at the role rules on quote, quote_line and interaction (permissions review done on Opus at high) | `autobuild/archive/T10D/FABLE_OWED.md`: 31b84223, 58af0e82 |
| T10D | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/T10D/PLAN_REVIEW.md` |
| TSCH | TSCHS03a | independent review of the schedule tenant tables (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS03b | independent review of platform.schedule_hook_routes and platform_api.schedule_route_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS04a | independent review of permissions.md §6.1/§6.2 (schedule/records.ts as system importer) and the shared binding, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS07a | independent review of the Calendly connect flow (route claim, sealed key, subscription) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS07b | independent review of the Calendly webhook route (signature first, route to one tenant) and the events, done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS09 | independent review of the schedule procedures (grants, features, store rights) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TSCH | TSCHS12 | independent whole-track review (route, signature, system store, slot race) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |
| TDSN | TDSNS10 | Independent review, section 12 (design selection: settings, permission design.manage, feature key design.packs, the tenant table, the definer function and the public pack routes) done on Opus at high; Fable second look owed | `9cc76a7b` |
| TDSN | TDSNS10 (review) | Review of the TDSNS10 repairs (done on Opus at high) | `650cc980` |
| TDSN | plan (completeness critic) | completeness and architecture critic of the plan (run on Opus) | `autobuild/PLAN_REVIEW.md` |
| T11E | plan (completeness critic) | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T11E/PLAN_REVIEW.md` |
| T11E | T11ES04 | independent review (section 12, permissions) of the fourteen rollouts/changeSets procedures and their K2 rows, done on Opus at high; Fable second look owed | `git log --oneline --grep '^T11ES04'`: 18864614, 2a298d89 |
| T11E | T11ES05 | independent review (section 12, tenant isolation) of the rollout and change-set isolation cases, done on Opus at high; Fable second look owed | `git log --oneline --grep '^T11ES05'`: fe64bb05, 8da97b37 |
| T11E | closing (test repair) | independent review (section 12, sign-in: a sign-in test, test code only) of the clock-race repair in `packages/server/test/auth/signin-social.test.ts`, done on Opus at high; Fable second look owed | `git log --oneline --grep '^T11E: signin-social'`; `autobuild/archive/T11E/reports/T11Esigninsocial.review.md` |
| TKNW | TKNWS03 | independent review of the knowledge tables 3700–3702 (tenant isolation) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS03.review.md |
| TKNW | TKNWS05 | independent review of the crawl's use of the gate (site policy, redirects, robots, private addresses) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS05.review.md |
| TKNW | TKNWS09 | independent review of the knowledge procedures (grants, effects, isolation inputs, crawl cap) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS09.review.md |
| TKNW | TKNWS11 | independent whole-track review (gate policy, redirects, robots, quote checks, prompt as data, AI allowance, tenant scoping) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.md |
| TKNW | TKNWS11 (review) | independent review of the whole-track review's repairs done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.review.md |
| T06B | T06BS02a | independent review (section 12, permissions: `platform_api.billing_state` decides what a tenant may do; migration 0641, tenancy §3 and `platform-api.test.ts` changed) done on Opus at high; Fable second look owed | 1a63e1c4, 5f9ec280 |
| T06B | T06BS02b | independent review (section 12, permissions and isolation: `billing_advance` and `billing_notices_claim` act across tenants; migration 0644, the `ACROSS_TENANTS` K1 exception, tenancy §3) done on Opus at high; Fable second look owed | 3db61dc1, c1b1a2f3 |
| T06B | T06BS03 | independent review (section 12, permissions: the request gate in `packages/server/src/middleware/tenant-state.ts`, trial features and limits, read-only features) done on Opus at high; Fable second look owed | d1ccfbe2, bc9f7052 |
| T06B | T06BS04a | independent review (section 12, permissions: staff procedures `plans.*`, `billingPolicies.*`) done on Opus at high; Fable second look owed | 6dbcd282, f7efc5e9 |
| T06B | T06BS04b | independent review (section 12, permissions: staff procedures `overrides.setStage`, `trials.*`) done on Opus at high; Fable second look owed | 1c1e8e7c, 7d68f0d3 |
| T06B | T06BS07a | independent review (section 12, sign-in: `signup_mark_trial`, `provision_tenant` for a trial without payment, migration 0643, tenancy §3 and `platform-api.test.ts`) done on Opus at high; Fable second look owed | 49aada79, f48b492d |
| T06B | T06BS07b | independent review (section 12, sign-in: the signup code, `signup.verify` and the path from a proven address to a session in a tenant without payment) done on Opus at high; Fable second look owed | daee03f2, cf65299b |
| T06B | T06BS08a | independent review (section 12, permissions: `billing.plans`, `billing.preview`, `billing.change` of the billing user, the plan following the subscription) done on Opus at high; Fable second look owed | 879e52ea, 8c54eebc |
| T06B | T06BS08b | independent review (section 12, permissions: `billing.checkout` and the attach of a Checkout session to an existing tenant) done on Opus at high; Fable second look owed | 88dd565f, 4da59138 |
| T06B | T06BS09b | independent review (section 12, isolation and permissions: `billing_state` made STABLE so `billing_advance` survives concurrent deletes; `billing_subscription_attach`, one Checkout attach per tenant; migration 0645) done on Opus at high; Fable second look owed | dd6d36ec, dbd8137d |
| T06B | merge of main (T20A) | independent review of the merged shared tenant-state reader (request gate of the member API and the portal; the portal now applies the trial and read-only allowance) done on Opus at high; Fable second look owed | 1ffe8dbb, 2ee5996c |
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
| T20A | plan review | completeness and architecture critic of the plan (run on Opus at high; chain B runs without Fable) | `autobuild/archive/T20A/PLAN_REVIEW.md` |
| T20A | T20AS02 | second look at the independent isolation review of the portal host mapping (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS02.review.md` |
| T20A | T20AS08 | second look at the independent sign-in review of the portal code start (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS08.review.md` |
| T20A | T20AS09 | second look at the independent sign-in review of code verify and portal sessions (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS09.review.md` |
| T20A | T20AS10 | second look at the independent review of the portal session access, the containment cases and tenancy §6.4, §7.4, §9 (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS10.review.md` |
| T20A | T20AS11 | second look at the independent review of the portal settings procedures (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS11.review.md` |
| T20A | T20AS12 | second look at the independent review of the portal user procedures (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS12.review.md` |
| T20A | T20AS14 | second look at the independent isolation review of the portal suite and K1 coverage (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS14.review.md` |
| T20A | T20AS15 | the end-to-end Fable review of the portal sign-in and session flow (done on Opus at high) | `autobuild/archive/T20A/reports/T20AS15.review.md` |
| TS9A | TS9AS01 | independent review of the reporting option of `getTenantDb` (a second pool into tenant data, the role rule, the one prologue, the read-only refusal, tenancy.md §4.1), which the spec gave to Fable at high; done on Opus at high by an agent that did not see the work; Fable second look owed | commits: `103a12062`, `75c5cc388` (review); done on Fable at high after the merge, 23 December 2026: autobuild/archive/TS9A/reports/TS9AMERGE.review.md |
| TS9A | TS9AS02 | independent review (section 12, the read path into tenant data: the fallback, the recovery-conflict and connection reruns) done on Opus at high; Fable second look owed | commits: `f38868bfe`, `ff3eca600` (review); done on Fable at high after the merge, 23 December 2026: autobuild/archive/TS9A/reports/TS9AMERGE.review.md |
| TS9A | TS9AS03 | independent review (section 12, records read on the reporting copy under the caller's policy: the CSV export) done on Opus at high; Fable second look owed | commits: `5e04a7e63`, `1a7f224e6` (review), built as TS9AS03a; done on Fable at high after the merge, 23 December 2026: autobuild/archive/TS9A/reports/TS9AMERGE.review.md |
| TS9A | TS9AS05 | independent review (section 12, tenant isolation: the K1 cases of the reporting copy and any repair) done on Opus at high; Fable second look owed | commits: `9bbbbf464`, `d4f955134` (review); done on Fable at high after the merge, 23 December 2026: autobuild/archive/TS9A/reports/TS9AMERGE.review.md |
| TS9A | TS9AS07 | whole-track second look (section 12, tenant isolation of the reporting copy, the combined diff), done on Opus at high | commits: `88fb9ed19`, `184be0ea3` (review); done on Fable at high after the merge, 23 December 2026: autobuild/archive/TS9A/reports/TS9AMERGE.review.md |
| TS9A | plan review | completeness and architecture critic of the plan (run on Opus at high) | autobuild/archive/TS9A/PLAN_REVIEW.md; final on Opus (order 14) |

## Track T06A: live updates (the change feed)

Owner rule of 9 December 2026: no Fable agent until the owner says so. Each review below runs on
Opus at high by an agent that did not see the work (the independent review of
`docs/REQUIREMENTS.md` section 12 and of every frozen-contract change); a Fable second look is
owed. The commits are filled in at closing. Open: 7, and up to 2 more (T06AS09 and T06AS10b owe a
line only when their reports carry `Fable owed:`, that is when they changed isolation or permission
code).

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
| T06A | T06AS01 | independent isolation review of migration `0600_change_feed.sql`: `feed.ticks` with its guard policies (forced row-level security, select for every app role, insert only for the tenant set with the transaction's own number) and its grants, the grants of `tenant.change_log` and `tenant.change_feed_epoch`, the `security definer` function `feed.expire()`, and the `docs/contracts/tenancy.md` §1.9 change (done on Opus at high) | (filled at closing) |
| T06A | T06AS02 | independent isolation review of the write path: `writeFeed` in `commitChange` (a change-log row holds no field value, one tick per transaction, nothing on a throw) and the tenancy §5.1 change with its contract test (done on Opus at high) | (filled at closing) |
| T06A | T06AS03 | independent isolation review of the reader across tenants (`readFeedHeads` over `feed.ticks`), `bumpFeedEpoch` as the migrator through `commitChange`, and the expiry job (done on Opus at high) | (filled at closing) |
| T06A | T06AS04 | independent permissions review of `changes.since`: types only with `read`, ids only through `getMany` of the caller's store, subjects per user, the reset rules, and the `docs/contracts/permissions.md` §5.2 change (done on Opus at high) | (filled at closing) |
| T06A | T06AS05 | independent permissions review of the lazy access path of `rpc.ts` (`access: 'lazy'`) for `changes.since`, the versions remembered per tenant and user, and the memory answer (done on Opus at high) | (filled at closing) |
| T06A | T06AS06 | independent permissions review of the totals memory: its key (tenant, type, configuration version, everything `totalsParts` builds with every parameter, the cap, sorted hidden fields), no memory for a preview, sharing only between equal keys, `fresh` (done on Opus at high) | (filled at closing) |
| T06A | T06AS09 | only if its `Repairs:` is not "none": independent isolation review of the hardening repairs (done on Opus at high) | not owed: T06AS09 made no repair (Repairs: none, tests and THREAT_MODEL only) |
| T06A | T06AS10b | only if it changed product code: independent review of the optimize changes to the feed's isolation and permission code (done on Opus at high) | not owed: T06AS10b changed no product code (all KFD readings met on the first run) |
| T06A | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/PLAN_REVIEW.md` |
| T09D | plan review | completeness and architecture critic of the plan (run on Opus at high; no Fable in chain B) | `autobuild/archive/T09D/PLAN_REVIEW.md` |
| T21A | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/PLAN_REVIEW.md` (archived to `autobuild/archive/T21A/`) |
| T11A | merge of main (T06A) | independent review of the merged write path and tenancy contract (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT06A.review.md` |
| T20A | merge of main (5) | second look at the independent frozen-contract review of the merged `docs/contracts/tenancy.md` and its rewritten record line (done on Opus at high) | `autobuild/archive/T20A/reports/T20AM5.review.md` |
| T20E | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/T20E/PLAN_REVIEW.md` |
| T20E | T20ES01 | independent review of migration 2002, the six portal-domain functions, `domain_request` and the two frozen files (done on Opus at high) | `autobuild/archive/T20E/FABLE_OWED.md` |
| T20E | T20ES02 | independent review of the custom-host resolution, the host-bound portal session read and tenancy §6.4 (done on Opus at high) | `autobuild/archive/T20E/FABLE_OWED.md` |
| T20E | T20ES03a | independent review of `portalDomains.*`, the hosting project split and session removal on remove and activation (done on Opus at high) | `autobuild/archive/T20E/FABLE_OWED.md` |
| T20E | T20ES03b | independent review of the job's portal path, expiry and 48-hour deactivation with session removal (done on Opus at high) | `autobuild/archive/T20E/FABLE_OWED.md` |
| T20E | T20ES04 | independent security review of the track, migration 2003 (`provision_tenant` with the hostname lock) and tenancy §3 (done on Opus at high) | `autobuild/archive/T20E/FABLE_OWED.md` |
| T20E | T20EM1 | independent review of the merge of main: migration 2004 and the merged frozen files (done on Opus at high) | `autobuild/archive/T20E/reports/T20EM1.review.md` |
| T20E | T20EM3 | independent review of the third merge of main (T06C): the merged `docs/contracts/tenancy.md` and its record lines (done on Opus at high) | `autobuild/archive/T20E/reports/T20EM3.review.md` |
| T11A | merge of main (T20A) | independent review of portal-users outbox count and tenancy merge (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT20A.review.md` |
| T13C | plan review | completeness and architecture critic of the plan (run on Opus at high, owner rule) | `autobuild/archive/T13C/PLAN_REVIEW.md` |
| T13E | plan review | completeness and architecture critic of the plan (run on Opus at high; chain B, no Fable) | `autobuild/archive/T13E/PLAN_REVIEW.md` |
| T13E | T13ES02 | independent review of `proposeDraftOps` and its kind filter (spec: Fable; done on Opus at high by a fresh agent) | `git log --oneline --grep '^T13ES02'` |
| T13E | T13ES03 | independent isolation and permissions review of `aiBuilder.propose` (spec: Fable; done on Opus at high by a fresh agent) | `git log --oneline --grep '^T13ES03'` |
| T13E | T13ES07 | independent review of the hardening pass, kind filter and procedure end to end (spec: Fable; done on Opus at high by a fresh agent) | `git log --oneline --grep '^T13ES07'` |
| T13E | merge of main (453109cf9) | independent review of the merge on the builder help path (permissions, monthly AI quota added to `aiBuilder.propose`), done on Opus at high; Fable second look owed | `autobuild/archive/T13E/reports/T13EmergeMain.review.md` |
| T13D | plan review | completeness and architecture critic of the plan (run on Opus at high, chain B: no Fable) | `autobuild/archive/T13D/PLAN_REVIEW.md` |
| T12E | T12ES03 | independent review of migrations platform 1206 (1204 until the second merge of main)/tenant 1210, the four sign-in definer functions and the frozen allow-list and tenancy §1.3 change, done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/db/src/schema/tenant.ts`, `packages/db/test/signin-company.test.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES04 | independent review of the OIDC client secret sealing (reuse of the part-8 secret box) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/secrets/tenant-secret.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES05 | independent review of verified domains and the recheck schedule (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/domains.test.ts`, `packages/server/test/email/union.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-jobs/sso.ts`, `packages/api-contract/test/contract.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES06a | independent review of the connection procedures and the disable handler (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/connections.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation-jobs/sso.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES06b | independent review of sso as a first factor in the effective policy (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-methods.test.ts`, `packages/server/test/auth/signin-policy-sso.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES07a | independent review of the identity rules, membership, the SSO session and tenancy §6.1/§6.8 (sign-in, isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/identity.test.ts`, `packages/server/test/sso/session.test.ts`, `packages/server/test/auth/emails.test.ts`, `packages/server/test/email/union.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES07b | independent review of the OIDC flow and SSO routes (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-options.test.ts`, `packages/server/test/request-path/route-limiter.test.ts`, `packages/server/test/sso/oidc-flow.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES08 | independent review of the SAML flow (signature, audience, recipient, InResponseTo, validity, replay) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/saml-flow.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES09 | independent review of sso_required, break-glass and satisfies with the email domain (sign-in policy) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-policy.test.ts`, `packages/server/test/procedures/signin.test.ts`, `packages/server/test/sso/policy.test.ts`, `packages/server/test/isolation-jobs/sso.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES10 | independent review of the SSO takeover matrix (KS5) and its repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/sso-takeover.test.ts`, `packages/server/test/sso/oidc-flow.test.ts`, `packages/server/test/sso/saml-flow.test.ts`, `packages/server/test/sso/support.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES11 | independent review of SCIM token handling (sign-in credential) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/scim/tokens.test.ts`, `packages/api-contract/test/contract.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES12a | independent review of the SCIM protocol server and its token gate (isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/protocol.test.ts`, `packages/server/test/scim/protocol.slow.test.ts`, `packages/server/test/request-path/route-limiter.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES12b | independent review of the SCIM provisioning effects and the deprovisioning bound (isolation, sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/scim/deprovision.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES13 | independent review of SCIM groups, group mapping and the directory_managed refusals (permissions) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/directory-managed.test.ts`, `packages/server/test/scim/groups.test.ts`, `packages/server/test/scim/mapping.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES14 | independent review of the T12E isolation cases and their repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/isolation/sso.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES16 | independent whole-track review of company sign-on and SCIM (design 5.4) and the harden repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/harden.test.ts`, `packages/server/test/scim/protocol.test.ts`, `packages/server/test/sso/harden.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | T12ES17 | independent review of the integration repairs (sign-in, isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/integration.test.ts`, `packages/server/test/adapters/fake-inbox.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md |
| T12E | merge of main, 22 December 2026 | independent review of the merge (frozen contracts, sign-in path) done on Opus at high in place of Fable; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except the merge commit `5dfd6c665` itself (the frozen files and the sign-in path it left were read in the diff against main `b97228fce`), still open | 5dfd6c665 |

## Track T21C: offline use in the app

Owner rule of 9 December 2026 (chain B): no Fable agent until the owner says so. Each review below
runs on Opus at high by an agent that did not see the work; it is also the independent review of
`docs/REQUIREMENTS.md` section 12 (tenant isolation, sign-in, permissions) and, for T21CS09f, of the
frozen-contract change. **Done on Fable at high on 23 December 2026, all 8, open: 0** (`autobuild/archive/T21C/reports/T21CSECURITY.review.md`: one medium finding, repaired). Before that, a Fable second look was owed for each (T21CS09 of the spec was split into T21CS09a, b and c by plan review round 1). Ids as re-planned on 21 December 2026.

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
| T21C | T21CS01 | independent review (tenant isolation and permissions) of `offline.check`, `checkItems` shared with `device.open`, the device conditions of `offlineEligibility` and the feed subject of an admin revocation (done on Opus at high) | see `git log --grep '^T21CS01'` |
| T21C | T21CS02b | independent review (sign-in and permissions: the key that opens a copy without the server) of `erp-device` version 2, the non-extractable offline key, `wrap`, the stamp and `windowOpen` with the clock guard (done on Opus at high) | see `git log --grep '^T21CS02b'` |
| T21C | T21CS06c | independent review (who sends what, design 2.17; isolation of the queue) of `binding.ts`: one replaying tab per profile, the profile check before every send, the senders and `submit` (done on Opus at high) | see `git log --grep '^T21CS06c'` |
| T21C | T21CS09d | independent review (sign-in: a start without the server) of `bootOffline` and the `offline` option of `bootDevice`: window, clock guard, only this profile's stores (done on Opus at high) | see `git log --grep '^T21CS09d'` |
| T21C | T21CS09e | independent review (sign-in: the start and the session without the server) of the app's offline start, the one connection, the policy read and the lazily loaded binding (done on Opus at high) | see `git log --grep '^T21CS09e'` |
| T21C | T21CS09f | independent review of the frozen clause `docs/contracts/permissions.md` §5.6 against the code it describes (done on Opus at high) | see `git log --grep '^T21CS09f'` |
| T21C | T21CS10a | independent review (sign-in, sign-out, isolation on a shared browser) of the wipe rules of design 2.16 and the sign-out order (done on Opus at high) | see `git log --grep '^T21CS10a'` |
| T21C | T21CS13a | independent review of the hardening pass over the whole offline flow against design 5.4 and of its repairs (done on Opus at high) | see `git log --grep '^T21CS13a'` |
## T05

- T05 T05S02: independent review of the sign-in tables, the `auth_*` and `signin_*` definer functions, the `client-role.allow.json` and tenancy §1.3 change (design 5.5) — commits: 1309dd4a, c08ddff1
- T05 T05S03a: independent review of `effectivePolicy` against design 2.5 (fallbacks), `deployedMethods` and the start-up refusal of the local-only provider settings — commits: eebca04c, 2842a528
- T05 T05S03b: independent review of the allow-list by host and switch, the three router conditions, `auth-routes.test.ts` and tenancy §7/§7.1 — commits: 5fa17a3e, dbf5b78e
- T05 T05S04: independent review of the session rule (no request input reaches the session columns, renewal off, `signin_session_touch`, old sessions, per-request cost, R-A second layer, tenancy §6.1/§6.4/§6.6) — commits: 2bf3ddbe, af7ddc84
- T05 T05S05: independent review of the hand-off carrying the sign-in (acceptance rule and clock, invited people, `host`, `next`, support hand-offs, tenancy §6.3/§3) — commits: 15a4c075, d71148d3
- T05 T05S06: independent review of the tenant policy (grant and step-up, `own_session`, the race with a sign-in, looser policy lengthens nothing, `signin.sessionsEnd`, tenancy §6.5) — commits: e671378e, 6ec32dd6
- T05 T05S07a: independent review of password sign-in (no password without the emailed code, equal answers, limits, nothing logged) and of the 11 rewritten dormancy assertions (one in the frozen `auth-routes.test.ts`) — commits: 45f20766, fe8114d6
- T05 T05S08a: independent review of the authenticator challenge, the step cookie, enrolment and backup codes, the end of weak sessions — commits: 9de25a26, 9194839d
- T05 T05S08b: independent review of enrolment-only sessions, `gateSession`, R-A/R-B at the hand-off and the totp-removal rule — commits: 5dad8bbd, 626bcb60
- T05 T05S09: independent review of passkeys (origin and rpID, user verification, our freshness gate, `signin_session_add_passkey`) — commits: a7fd9e7a, 35e91aed
- T05 T05S10: independent review of staff passkeys and `signin.authenticatorRemove` (router gate before the library, the mark, who may remove, what is written and sent) — commits: 64b52a90, a1d8bf30
- T05 T05S11: independent review of account and devices (a person reaches only their own sessions and credentials, no token leaves the server) — commits: 4381ac51, 297e61ee
- T05 T05S13: independent review of Google and Microsoft sign-in (the six rules of design 2.13, verified address and Microsoft claims, local-only settings, no token stored) — commits: a241f3f3, 2fef9da1
- T05 T05S14a: threat-model pass over the finished flows (design 5.5 "The whole"): findings and the `docs/THREAT_MODEL.md` sign-in section, run on Opus at high — commits: 1eaf4b2e
- T05 T05S14b: independent review of the repairs of T05S14a's findings and the completed attack cases and takeover rows — commits: 37f04a9a, df4aa64c
- T05 plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: c124c07
- T12E plan review: completeness and architecture critic of the plan (was fable high, ran on opus high, chain B has no Fable) — autobuild/archive/T12E/PLAN_REVIEW.md

- T15P T15PS01a: review of the fail-safe provider choice rule (`taxProviderChoice`) and the input checks that must never echo an address, id or key — commits: 4ac70b035, 910066b4b
- T15P T15PS03: review of the Stripe driver's calculations: the secret key in the Authorization header, the Stripe-Account header, no key or address in logs, the error mapping — commits: c7ee2e712, db3a80ff2
- T15P T15PS04: review of transactions and reversals: the key on two more posts and a read, the idempotency keys that decide whether a tax transaction is recorded twice — commits: e0ea62838, 0301033a6
- T15P T15PS05: review of the start-up refusal without `STRIPE_TAX_API_KEY`, the fake refused in production, and the test seam — commits: 7aabbaccd, 6c6f9a3b7
- T15P T15PS06: the security pass and threat-model rows of the adapter, and their review — commits: 718e1dc01, 3a18c9203
- T15P plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: 74f440bb7

## Track T06C: tenant limits

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T06C | plan review | completeness and architecture critic of the plan (run on Opus at high, chain B has no Fable) | `autobuild/archive/T06C/PLAN_REVIEW.md`; commits aa71c55, 2f050b6, fede1b1 |
| T06C | T06CS03 (review) | independent review of the change to tenant isolation: the per-tenant database work cap (`packages/db/src/tenant-work.ts` in `inTenantTransaction`, the job runner); reviewed on Opus at high | 87b619c..4457bb10, review 734ed26e |
| T06C | T06CS06 (review) | independent review of a permissions change: the job `records.import` writes records for a user (rows once through `commandId`) and its sweep; reviewed on Opus at high | 17f3847..e36560af, review 931d6388 |
| T06C | T06CS08 (review) | independent review of a permissions change: the staff procedure `limits.report` over all tenants; reviewed on Opus at high | 61b0b83..78493485, review 9b3a3364 |
| T06C | T06CS11a (review) | independent review of the change to tenant isolation on the request path: host-to-tenant cache (2 s), front door per tenant, coalesced usage writes, URL readers in `packages/db/src/env.ts`; reviewed on Opus at high, which fixed the front-door share rule | 5b724118, review 564028b0 |
| T06C | merge of main (closing) | independent review of the merge resolution on the request path (host cache and front door beside main's workspace alias and staff gate), the CSV import paths and the merged frozen `docs/contracts/tenancy.md`; reviewed on Opus at high, approved | 593e1450, review b0cbc6a2 |
| T06C | merge of main (T09D, T06A) | independent review of the request-path merge (limits on lazy access, `changes.since`, `records.totals` fresh and the public procedures) and the merged frozen `docs/contracts/tenancy.md`; reviewed on Opus at high, approved | 3be393a7, review 44383c38 |
| T06C | merges of main (T19A, T20A) | independent review of the request-path merges (main's shared stages, the portal API under the database cap; fix: TENANT_BUSY answered on the portal API) and the merged frozen `docs/contracts/tenancy.md` with two record lines rewritten; reviewed on Opus at high, approved | 0f918cf7f, e49b539d4, review b3f5bb7cc |
| T06C | merge of main (T13C, T11A) | independent review of the merge in the database work cap (`tenant-db.ts` beside main's database key), the host cache and the merged frozen `docs/contracts/tenancy.md` with one record line rewritten; reviewed on Opus at high, approved | 0ade3736, review 85a49e279 |
| T06C | merge of main (T05) | independent review of the sign-in merge on the request path (switched-off session refused before any rate charge or `over.*` count; session lookup before the tenant bucket) and the merged frozen `docs/contracts/tenancy.md` with one record line rewritten; reviewed on Opus at high, approved | 3db103ab, review 9ccde0cff |
| T06C | merge of main (T06B) | independent review of the billing-stage merge in the portal API and the limits (trial offer limits applied; fix: `limits.measure` reads the billing-aware allowance) and the merged frozen `docs/contracts/tenancy.md` and `platform-api.test.ts` with one record line rewritten; reviewed on Opus at high, approved | 3f743bda, review 979a6c44d |
- T15J plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: af5f6f0bf
- T18P plan review: completeness and architecture critic, run on opus high instead of fable — no commits (plan)
- TIMPFB plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — no commits (plan)
- TADT TADTS03b: independent review of `accountOf`, which keeps one tenant away from another tenant's account, and of the credential placeholder (was fable high, ran on opus high) — commits: f7bc3a9b7, review commit of TADTS03b
- TADT TADTS06: independent review of campaign creation: stopped explicitly, a budget that cannot raise itself, one creation per request id, end days across clock changes (spending) (was fable high, ran on opus high) — commits: 4e2acffd, review commit of TADTS06
- TADT TADTS07: independent review of ad group creation: end day, bid, targeting that TikTok would silently ignore, restricted categories (spending) (was fable high, ran on opus high) — commits: 628ef282, review commit of TADTS07
- TADT TADTS09: independent review of the changes: a stop TikTok did not make must never read as success (was fable high, ran on opus high) — commits: 6b2faa22, review commit of TADTS09
- TIMPD1 TIMPD1S05: independent review of the matching and field decisions of part 40 (design D5 line by line; a person's value lost; two people as one), run on opus high instead of fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") — commits: 40c107625, 4ceb2acc5
- TIMPD1 plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: (none: plan only)
- TADK TADKS02: independent review of the spending rules in `CAPABILITIES` against the vendors' pages (was fable high, ran on opus high) — commits: 31f708d15, and the review commit (git log --grep '^TADKS02')
- TADK TADKS09: independent review of the cost cases (was fable high, ran on opus high) — commits: 85c067fa1, and the review commit (git log --grep '^TADKS09')
- TADK TADKS09B: independent review of the guard's and the watchdog's cases (was fable high, ran on opus high) — commits: 21db01ac7, and the review commit (git log --grep '^TADKS09B')
- T13F plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — no commits (plan); `autobuild/archive/T13F/FABLE_OWED.md`
- T13F T13FS02b: second look at the AI step's runner (rendering as the principal, model input, injection frame; independent review done on opus high) — commits: 59ac122cd, 47dad7dc1, 5614e5096, 30515c96d
| T14E | T14ES01 | independent review of the three tenant tables and the revoked DELETE (tenant isolation, frozen clause; done on Opus at high) | `git log --oneline --grep '^T14ES01'`: 22a1163ce, 84069bec5 |
| T14E | T14ES02 | independent review of the race-safe create around commitChange (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES02'`: 8086baf53, c9334c689 |
| T14E | T14ES03 | independent review of the per-tenant default-entity online step run as the migrator (design 5 item 7; done on Opus at high) | `git log --oneline --grep '^T14ES03'`: 719f8a30c, 7e3e97fdb |
| T14E | T14ES04 | independent review of the entity write actions (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES04'`: fc8b4b2a2, 983c5944d |
| T14E | T14ES05 | independent review of the `money.entities.*` procedures (permissions, design 5 item 6; done on Opus at high) | `git log --oneline --grep '^T14ES05'`: 6c23a5b92, d7a18c93f |
| T14E | T14ES06 | independent review of `money.currencies.*` and `money.rates.*` (isolation, design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES06'`: 1fed96384, 1e007991b |
| T14E | T14ES07a | independent review of the rate source `rateSourceFor(tenantId)` (tenant isolation of rate reads; done on Opus at high) | `git log --oneline --grep '^T14ES07a'`: 47d3dc79d, 010f00b91 |
| T14E | T14ES08 | independent review of the procedure `money.rates.table` (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14ES08'`: 06b6d5999, c9db08c8b |
| T14E | T14ES09 | independent review of the store option `moneyCounts` (record store, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14ES09'`: 65b98917a, a9e7b21e5 |
| T14E | T14ES10 | independent review of totals in one currency: `convert`, `convertedTotals`, K2 case 2 (permissions; done on Opus at high) | `git log --oneline --grep '^T14ES10'`: 3085942bf, 4a7507a03 |
| T14E | T14ES12 | independent review of the hardening of the whole money path, K1 cases 3 to 9, K2 cases 1 and 2, threat model (done on Opus at high) | `git log --oneline --grep '^T14ES12'`: 00d320eaa, 3e0eaceed |
| T14F | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline --grep '^T14F: plan'` |
| T14F | T14FS02 | independent review of the entity check and the default fill in the save (tenant isolation, permissions; done on Opus at high) | `git log --oneline --grep '^T14FS02'` |
| T14F | T14FS03 | independent review of the company names read for paper and workflow texts (tenant isolation, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14FS03'` |
| T14F | T14FS04 | independent review of the CSV import and export of company codes, K1 case 11 (tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS04'` |
| T14F | T14FS05 | independent review of the hardening of the entity field, K2 cases 3 to 5, threat model (permissions, tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS05'` |
| T14F | closing | independent review of the split of K1 case 11's job test (tenant isolation, test file only; done on Opus at high) | `git log --oneline --grep '^T14F: K1 case 11'` |
| T14F | merge of main b97228fc | independent review of the merge (imports by a match field, exports from the copy, hidden fields, tenant isolation; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain.review.md`) | `git log --oneline --grep '^T14F: merge main b97228fc'` |
| T14F | merge of main 7e4746361 | independent review of the merge with T14K (isolation and matrix tests of part 14; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain2.review.md`) | `git log --oneline --grep '^T14F: merge main 7e4746361'` |
| T12F | plan review | completeness and architecture critic of the plan (step 4 of `autobuild/CHAIN.md`), done on Opus at high | autobuild/archive/T12F/PLAN_REVIEW.md, 0524c3ff |
| T12F | T12FS02 | independent review of the address and range functions (trusted header, IPv6, mapped addresses), done on Opus at high | `git log --oneline --grep '^T12FS02'`: d9515c5f7, ecc2ae4d2 |
| T12F | T12FS03 | independent review of the check on requests (sign-in and tenant isolation), done on Opus at high | `git log --oneline --grep '^T12FS03'`: bbc41ac75, f75c19dc4 |
| T12F | T12FS04 | independent review of session creation, the hand-off and tenancy §6.2 (sign-in, frozen contract), done on Opus at high | `git log --oneline --grep '^T12FS04'`: a3c9fd471, 678bddfbd |
| T12F | T12FS05 | independent review of `signin.networkGet`, `signin.networkSet` and the K1 cases (permissions and isolation), done on Opus at high | `git log --oneline --grep '^T12FS05'`: f58dd42f7, a8c5d1b5c, 72e3ec6a (the PAUSE commit) |
| T12F | T12FS06 | independent review of the hardening (sign-in), done on Opus at high | `git log --oneline --grep '^T12FS06'`: 2d9cf7725, 3897a5017 |
| TIMPFB | TIMPFBS07 | independent review (section 12) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TIMPFBS07'`; `packages/server/src/kept-files/` |
- TADK TADKS10: independent review of the item cost and `itemAfter` (money): a day on which a platform that keeps its published rule could spend more than the function says (was fable high, ran on opus high) — commits: bc27465a0, and the review commit (git log --grep '^TADKS10')
- TADK TADKS11: independent review of `worstCase`, the funds needed and the conversion (money) (was fable high, ran on opus high) — commits: 05f7484ec, and the review commit (git log --grep '^TADKS11')
- TADK TADKS12: independent review of the guard (money): each rule's order, what counts while judging, and an attempt to get two changes allowed that together pass a limit (was fable high, ran on opus high) — commits: 2524d12a6, and the review commit (git log --grep '^TADKS12')
| TADL | TADLS04 | second look at the address helpers, the credential placeholder and `accountOf` (review done on Opus at high) | `git log --oneline --grep '^TADLS04'`: c104bd50c, 115e16ce4 |
| TADL | TADLS07 | second look at targeting (who is reached with a customer's money) (review done on Opus at high) | `git log --oneline --grep '^TADLS07'`: f224d03fe, 5faa9b052 |
| TADL | TADLS07b | second look at `createCampaign`, `createAdGroup` and the bids (money: budget, end, bid) (review done on Opus at high) | `git log --oneline --grep '^TADLS07b'`: 4634822d2, c6857122c |
| TADL | TADLS08 | second look at the upload address check (the token leaves only to LinkedIn) and `createAd` (review done on Opus at high) | `git log --oneline --grep '^TADLS08'`: 2fde5e17f, 506c73391 |
| TADL | TADLS09 | second look at `setStatus`, `setBudget`, `setBid` and `setEndDay` (money: a change that is lost or misread) (review done on Opus at high) | `git log --oneline --grep '^TADLS09'`: 8d87485e5, db188d53d |
| TADL | TADLS11 | second look at the signature check of `leadHook` and the reading of leads (secrets, personal data) (review done on Opus at high) | `git log --oneline --grep '^TADLS11'`: cd5f75754, 246eae389 |
| TADL | TADLS12 | second look at hashing and the proof that no plain personal data leaves (review done on Opus at high) | `git log --oneline --grep '^TADLS12'`: 9a713b765, 63e2e19aa |
| T14N | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline -- autobuild/archive/T14N/PLAN_REVIEW.md` |


## Track TADF: wire package for Meta

Run on Opus at high by an agent that did not see the work; the track's plan names no Fable at all.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TADF | TADFS04a (review) | independent review of requests and errors: credentials in a request, `accountOf` | 62fe14e1e, 17659bd26 |
| TADF | TADFS04b (review) | independent review of money and time | f7ade1d03, 6156676de |
| TADF | TADFS08 (review) | independent review of changes of money: units, rounding, and the 0 of the account cap | d6f5747c2, 9d8e6392a |
| TADF | TADFS10 (review) | independent review of lead forms, leads and the signature check of the lead notification | 3aa4410a7, 09d792146 |
| TADF | TADFS11 (review) | independent review of results: nothing plain of e-mail or phone leaves | 6953f99b2, 84d0d05eb |
| TADF | TADFS12 (review) | independent review of the manager operations: no permanent value from an input; the finished entry | 38da1269c, 8320cde0e |
| TADF | TADFS13 (review) | independent review of the harden step over the whole package | f978908f2, 2ab12899f |
| TVSP2 | TVSP2S04 | independent review (section 12): the client API entry loads the server after the role check (apps/client/server/index.ts), tenant isolation; `assertSafeDbRole('client')` runs before `@erp/server` is imported and the app built, the same refusal message and exit 1, the safe start unchanged; done on Opus at high, Fable second look owed; withdrawn 22 December 2026: the file is main's version again | commits: 3d1cd28b (TVSP2S03), the TVSP2S04 commit (filled at build) |
| TVSP2 | TVSP2S06c (review) | independent review of how `METAS` is filled in the request path of sign-in and permissions (done on opus at high) | `packages/server/src/middleware/rpc.ts`, `packages/server/test/request-path/procedure-metas.test.ts` |
| T14K | T14KS01 | independent review of `tenant.country_pack_entities` and its revoked DELETE (tenant isolation, frozen clause tenancy.md §1.4; done on Opus at high) | 62c499b6f, 1fb89b790 |
| T14K | T14KS02 | independent review of the server module `packages/server/src/packs/` (the gate, and appliers run in the caller's transaction; design P11; done on Opus at high) | da85b4382, 197b40d20 |
| T14K | T14KS03 | independent review of the `money.packs.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 06996ee2f, 1105b64f6 |
| T14K | T14KS04 | independent review of the entity rules and the K2 rows and refusal cases of `money.packs` (permissions; done on Opus at high) | 90b5a20cf, a9982cf78 |
| T14K | T14KS05 | second look at the harden step: applier contract, `publishedSchemaIn(tx)`, races, threat model TK-1 to TK-6 (isolation; done on Opus at high) | 08854a5c3, f5c46a1f0 |
- TADT TADTS11b: independent review of the signature check of TikTok's lead notification (the only thing between an open address and the CRM) (was fable high, ran on opus high) — commits: 07e27148, review commit of TADTS11b
- TADT TADTS12: independent review of personal data: no plain e-mail or phone number in a request, an error or a refusal; consent respected (was fable high, ran on opus high) — commits: e300313c, review commit of TADTS12
- TADT TADTS13: independent review of moving money: direction and amount, a lost answer never sent again, the right account credited (was fable high, ran on opus high) — commits: 927da9b5, review commit of TADTS13
| part 58 | design review | DONE, 23 December 2026: independent review of the design (`docs/design/part-58.md`, the specs `autobuild/specs/TPO*`, `autobuild/tracks/part-58.json`) by an agent that did not see the work, arranged by the coordinator: changes needed first, 25 findings, all taken (design section 18). Second look the same day: all seven points that had to be changed are settled; four last text repairs were made as the reviewer worded them; ready to be cut | branch `claude/part-58-design` |
| T12D | plan review | completeness and architecture critic of the plan (run on Opus) | `autobuild/PLAN_REVIEW.md` (archive: `autobuild/archive/T12D/PLAN_REVIEW.md`) |
| T12D | T12DS01 | independent review of the field tags, the computed-tag union and the configuration.md §2.3/§3.6 and records.md §3.1 change; done on Opus at high, Fable second look owed | the commits titled `T12DS01:` |
| T12D | T12DS02 | independent permissions review of expandTagRules, the fail-closed rule for unexpanded roles and the coverIssues change; done on Opus at high, Fable second look owed | the commits titled `T12DS02:` |
| T12D | T12DS02a | independent permissions review: every path from a stored role to a policy expands tags; the expansion cache never crosses tenants, versions or role sets; done on Opus at high, Fable second look owed | the commits titled `T12DS02a:` |
| T12D | T12DS03 | independent permissions review of named actions in the policy (export defaulting to read, union, read-only, intersection, service rewrite, actionPolicy); done on Opus at high, Fable second look owed | the commits titled `T12DS03:` |
| T12D | T12DS03a | independent review of the role shape check, the access.rules gate and roleVarsUsed for named actions; done on Opus at high, Fable second look owed | the commits titled `T12DS03a:` |
| T12D | T12DS03b | independent review of store.allows, the export listing, the CSV export and the server print paths with their related records; done on Opus at high, Fable second look owed | the commits titled `T12DS03b:` |
| T12D | T12DS03c | independent review that the resolved export answer never says more than the server would, and the configuration.md §5.8 change; done on Opus at high, Fable second look owed | the commits titled `T12DS03c:` |
| T12D | T12DS04 | independent review of covers on every rule shape (equal conditions only, tags, named actions, via, role variables); done on Opus at high, Fable second look owed | the commits titled `T12DS04:` |
| T12D | T12DS05 | independent review of the delegation and last-admin checks on members.setRoles, invite and remove (removal counts, concurrent demotion, support sessions); done on Opus at high, Fable second look owed | the commits titled `T12DS05:` |
| T12D | T12DS06 | independent review that no order of draft operations or tag change publishes a role wider than the publisher, and of last_admin on publish (rollback, support sessions, staff API); done on Opus at high, Fable second look owed | the commits titled `T12DS06:` |
| T12D | T12DS07a | independent review of the delegation matrix and its reference model; done on Opus at high, Fable second look owed | the commits titled `T12DS07a:` |
| T12D | T12DS07b | independent review of the tags and actions matrices and their reference models; done on Opus at high, Fable second look owed | the commits titled `T12DS07b:` |
| T12D | T12DS08 | independent isolation review of access.explain (another tenant's user and record, what the admin cannot see); done on Opus at high, Fable second look owed | the commits titled `T12DS08:` |
| T12D | T12DS10 | second look at any permission or isolation repair made while integrating; done on Opus at high, Fable second look owed | the commits titled `T12DS10:` |
| T12D | T12DS09 | independent review of the hardening pass (design 5.4 for T12D); done on Opus at high, Fable second look owed | the commits titled `T12DS09:` |
| T12D | merge of main (21 December 2026) | independent review of the merge: report exports under `export`, `print.outputAttach` needs `export`, permissions.md §3.11; done on Opus at high, Fable second look owed | `c4b798c4c` and the commit after it; `autobuild/reports/T12DmergeMain.review.md` (archive: `autobuild/archive/T12D/reports/`) |
| T12D | T12DS06 (second review) | independent review of the exception for a record type the publish itself creates (`newTypeIds`, `neverHeld`, `typesWrittenByOthers`); done on Opus at high, Fable second look owed | `autobuild/reports/T12DS06second.review.md` (archive: `autobuild/archive/T12D/reports/`) |
| T12D | T12DS06a | independent permissions review of the preview policy limited by the live roles (configuration.md §8.3, a security fix to the permission model); done on Opus at high, Fable second look owed | the commits titled `T12DS06a:` |
| T12D | preview repair for main (handed to chain B) | independent permissions review of previews answering with the published configuration (configuration.md §8.3); done on Opus at high, Fable second look owed | `autobuild/handoff/preview-main/previewmain.review.md` |
| T12D | second merge of main (22 December 2026) | independent review of the merge that puts main's preview repair in the place of T12DS06a's, with tag expansion and `export` fed in; done on Opus at high, Fable second look owed | `83ee01ae5` and the commit after it; `autobuild/reports/T12DmergeMain2.review.md` |
| T12D | T12DS09 (review) | the last changes of `packages/server/src/procedures/members.ts` (roles after a removal, a refused removal) were written by the step's reviewer and are judged by name in the closing merge review, on Opus at high; Fable second look owed | the commit titled `T12DS09: review` |
| T12D | third merge of main (22 December 2026) | independent review of the merge (builder help, moved edit rules) and, by name, of the last changes of `procedures/members.ts`; done on Opus at high, Fable second look owed | the merge commit; `autobuild/reports/T12DmergeMain3.review.md` |
| T12D | role writes beside a removal (third merge review) | independent review of `auth/left-roles.ts`, the invitation hook of `auth/instance.ts` and `procedures/members.ts`; done on Opus at high, Fable second look owed | the commit after the third merge; `autobuild/reports/T12Dleftroles.review.md` |
| T12D | role, unit and group clearing (last review) | the two repairs of units and groups after a removal were written by the last reviewer (Opus at high); Fable second look owed | the commit titled `T12D: units and groups follow the membership rule`; `autobuild/reports/T12Dleftroles2.review.md` |

## T09F

- T09FS01 (review): what a user is given of a data source, who may edit one, and the changed clauses of `docs/contracts/configuration.md` (permissions, frozen contract); run on opus at high. Commits: 51ba20336, fad90f271.
- T09FS03 (review): `dataSources.rows`: roles, the preview rule, the cache (permissions and isolation); run on opus at high. Commits: a83c4601b, e4ca1e581.
- T09FS06 (review): the match branch of the job `records.import`, which writes records for a person (permissions); run on opus at high. Commits: 1c0df51ff, 89c6063d0.
- T09FS08 (review): the firing that runs an import as its owner, exactly once (permissions); run on opus at high. Commits: b197c94e1, 1b96c4b48.
- T09FS09 (review; the spec's harden step T09FS10): the procedure, the cache, the firing and the match read end to end; run on opus at high. Commits: e483fca7c, 2f3786d55, 79f09567b.
- T09F plan review: the completeness and architecture critic of the plan; run on opus at high. Commits: f9e7b9bee (the plan as committed).
- T09F first merge of main (review): the preview rule of configuration.md §8.3 applied to data sources (permissions, frozen contract); run on opus at high. Commits: 51220d571, 22a820f0a.
| TINB2 | TINB2S01 | independent review of the widget-session and template tables and the connector-call source (tenant isolation) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S01:'`: 562503ac |
| TINB2 | TINB2S15a | independent review of the route functions (shut tenants, channel-checked release, command_id index) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S15a:'`: eb288bd1 |
| TINB2 | TINB2S15b | independent review of the uniform refusals of the inbox hooks and the poll's route_taken rule done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S15b:'`: 001fd76e |
| TINB2 | TINB2S16 | independent review of the mailbox ownership proof (route claim only after a verification message) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S16:'`: a66248d4 |
| TINB2 | TINB2S02 | review of the Meta signature, handshake and error classes (META_APP_SECRET) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S02:'`: 6c3ebed1 |
| TINB2 | TINB2S03 | independent review of the Meta connectors and the callConnector error detail and byte answers (outgoing-call gate, secrets) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S03:'`: 76ea2c55 |
| TINB2 | TINB2S04 | review of the WhatsApp adapter and the connector transport in the shared inbox.send job done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S04:'`: 9d8c257c |
| TINB2 | TINB2S06 | independent review of the Meta webhook route (signature before anything, per-entry tenant mapping, signals) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S06:'`: 617eccd7 |
| TINB2 | TINB2S08a | independent review of the records.md attachment clauses and the system-file writer done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S08a:'`: 4c12a68e |
| TINB2 | TINB2S09 | independent review of widget tokens, origins and sessions (visitor credential, tenant binding) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S09:'`: 2a7e741f |
| TINB2 | TINB2S18 | independent review of the widget routes (F-08 exemption, CORS, limits, signed uploads, token refusals) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S18:'`: 516bbf6c |
| TINB2 | TINB2S10 | independent review of the channel procedures (connections of the same tenant, account proof before the claim, templates, rotateKey) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S10:'`: 1fd66061 |
| TINB2 | TINB2S12 | independent whole-track isolation review (design 6, must-close items 1 to 3) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S12:'`: 5a202a54 |
| TINB2 | TINB2S12 review | review of the whole-track isolation review's repairs done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S12'`: 5a202a54 (and this review's commit, made by the orchestrator) |
| TINB2 | whole track | DONE on Fable at high, 22 December 2026: one independent review of the merge, its repairs and the isolation surface of every step above (two rounds, PASS); it is the second look owed in the TINB2 rows about tenant isolation and permissions | `autobuild/archive/TINB2/reports/TINB2.merge.review.md` |
| chain D repair | sql-isolation slices | second look at the frozen tenant isolation contract test cut into slices (`packages/db/test/contract/sql-isolation.test.ts`; independent review done on Opus at high); the chain session arranges it | `git log --oneline --grep '^sql-isolation slices:'`; `autobuild/reports/sqlisolationslices.review.md` |
| TIMPK | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPK/PLAN_REVIEW.md` |
| TUI05 | TUI05S23 (used by TUI05S24) | DONE on Fable, 25 December 2026 (`autobuild/archive/TUI05/reports/TUI05-fable-1.review.md`): rights of the reader of a proposed page (`resolveProposed` against configuration.md 8.3): three independent reviews done on Opus at high (`autobuild/archive/TUI05/reports/TUI05S23.review.md`). The second one read the repairs of the first on the newest main and found them right, repaired the call main had renamed and closed six more ways to see more than the server's preview shows. Two named gaps stay, neither with a value or the name of a hidden field: the published key of a hidden field the draft removed, or made again with another key, used again, and its id, given by the draft to another object. The third one read the repairs of the second and compared with the server's preview cut to the member's own access policy (`withinMember`): both right, only comments and tests changed. Then fitted to the customer portal (configuration.md 5.13) by the orchestrator and checked by the third reviewer, who repaired two things (an answer made as portal roles draws nothing; a published portal role opens no data source); no other reviewer saw these two. Fable second look owed, over these too | `git log --oneline --grep '^TUI05S23'` |
| TUI05 | TUI05S11b | DONE on Fable, 25 December 2026 (`autobuild/archive/TUI05/reports/TUI05-fable-1.review.md`): permission code: `formulas.check` knows a record type that is only in the draft (`draftPolicy` in `packages/server/src/procedures/formulas.ts`), for a holder of `config.edit.data` with the feature `builder`; two independent reviews on Opus at high, the second over the mend of the first (`autobuild/archive/TUI05/reports/TUI05S11b.review.md`), four conditions of chain D | `git log --oneline --grep '^TUI05S11b'` |
| TUI05 | TUI05S11c | DONE on Fable, 25 December 2026 (`autobuild/archive/TUI05/reports/TUI05-fable-1.review.md`): permission code: `workflows.check` judges the draft with `draftPolicy`, so a hidden field the draft moved or rewrote stays hidden; one independent review on Opus at high (`autobuild/archive/TUI05/reports/TUI05S11c.review.md`) | `git log --oneline --grep '^TUI05S11c'` |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| TIMPP | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPP/PLAN_REVIEW.md` |
| T11F | plan review | completeness and architecture critic of the plan: done on Opus, sufficient by the rule of 22 December 2026 | `autobuild/archive/T11F/PLAN_REVIEW.md` |
| T11F | T11FS01 (review) | independent isolation review of `purge_order`, `purge_tenant_batch` and tenancy §1.7 and §2.5: done on Opus at high; reviewed on Fable at high on 23 December 2026 at commit 41ba16ad3: no must-fix finding, three findings of the track repaired as C, D and E (`autobuild/archive/T11F/reports/T11F-second-look.md`) | 1cca86991, 22ff24dd4 |
| T11F | T11FS02 | build attempts 3 and 4, the ladder's Fable tier (the work landed as T11FS02a): done on Opus, sufficient by the rule of 22 December 2026 | b25da0c5d, aad646ecb |
| T11F | T11FS05 (review) | independent review of the deletion operation (which tenant's rows and files go): done on Opus at high; reviewed on Fable at high on 23 December 2026 at commit 41ba16ad3: no must-fix finding, three findings of the track repaired as C, D and E (`autobuild/archive/T11F/reports/T11F-second-look.md`) | dd5185acb, 04264cb23 |
| T11F | T11FS08 (review) | independent review of the export from a Neon branch (whose rows the archive reads): done on Opus at high; reviewed on Fable at high on 23 December 2026 at commit 41ba16ad3: no must-fix finding, three findings of the track repaired as C, D and E (`autobuild/archive/T11F/reports/T11F-second-look.md`) | fce4e81ba, 782543fe1 |
| T11F | T11FS09 (review) | independent review of the archive runs, the owner's drop and retained expiry (each tenant's log in its own files): done on Opus at high; reviewed on Fable at high on 23 December 2026 at commit 41ba16ad3: no must-fix finding, three findings of the track repaired as C, D and E (`autobuild/archive/T11F/reports/T11F-second-look.md`) | ef6349238, a9e798ace |
| T11F | T11FS10 (review) | independent review of the staff procedures and their permissions: done on Opus at high; reviewed on Fable at high on 23 December 2026 at commit 41ba16ad3: no must-fix finding, three findings of the track repaired as C, D and E (`autobuild/archive/T11F/reports/T11F-second-look.md`) | 4fc5ace9d, 829c7046f |
| T11F | T11FS14a (review) | independent review of the archive drop's new lock order: done on Opus, sufficient by the rule of 22 December 2026 | 20cb8bd3f, 62abd3b87 |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| TUI18 | TUI18S07 | independent review of the field origin of inbox.settings.get (own tenant only, customize only) and the snippet done on Opus at high; second look on Fable done on 25 December 2026, verdict sufficient, nothing owed | commits: 6870d4372, f2240baa7 (`git log --oneline --grep '^TUI18S07:'`) |
| TUI18 | TUI18S19 | independent review of the served script /widget/v1/chat.js done on Opus at high; second look on Fable done on 25 December 2026, verdict sufficient, nothing owed | commits: a061bd48c, 46e9ab952 (`git log --oneline --grep '^TUI18S19:'`) |
| TUI18 | TUI18S20 | independent review of the isolation test of the chat script ran on Fable at high in the step itself, nothing owed | commits: ed0235dea, 875a7c82e (`git log --oneline --grep '^TUI18S20:'`) |
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| TUI08 | TUI08S01 | contracts: what the customer's and the staff's plan and trial procedures give away (independent review done on Opus at high) | `git log --oneline --grep '^TUI08S01'` |
| TUI08 | TUI08S12 | money: `billing.status` (`portal`, `subscribed`), the first payment and the state after paying (independent review done on Opus at high) | `packages/server/src/procedures/billing.ts`, `apps/client/src/views/billing` |
| TUI08 | TUI08S12a | money: one payment page per workspace, a paid signup is finished once (migrations 5980, 5981) (independent review done on Opus at high) | `packages/server/src/billing/{checkout,open-checkout}.ts` |
| TUI08 | TUI08S12c | money: events that come late or twice; the overdue clock stops only when nothing is owed (`nothingOwed`); a bank debit on its way is no ended subscription (independent review done on Opus at high) | `packages/server/src/billing/events.ts` |
| TUI08 | TUI08S12d | money: the alert of a signup paid twice and closing an alert (migration 5982) (independent review done on Opus at high) | `packages/server-admin/src/fleet` |
| TUI08 | TUI08S13 | money: preview and confirm of a change; nothing is sent later or for another user (independent review done on Opus at high) | `apps/client/src/views/billing/change-plan.tsx` |
| TUI08 | TUI08S13a | money: what a change costs, the shared table of Stripe's decimals, another currency refused (independent review done on Opus at high) | `packages/server/src/billing/change.ts`, `packages/server/src/adapters/stripe-decimals.ts` |
| TUI08 | TUI08S13b | money: the order of events (migration 5983) (independent review done on Opus at high) | `packages/server/src/billing/events.ts` |
| TUI08 | TUI08S13c | money: two changes at once (independent review done on Opus at high) | `packages/server/src/billing/change.ts` |
| TUI08 | TUI08S14 (page) | sign-up: the page of an offer and the code step; what sign-out and a refused session drop (independent review done on Opus at high) | `apps/client/src/views/signup` (with `account-form.tsx`, the sign-in on the page itself), `apps/client/src/views/root.tsx`, `apps/client/src/api.ts` |
| TUI08 | trial limits | money: limits of a trial stored readably, migration 5984 and `pnpm db:repair-5984` (independent review done on Opus at high) | `packages/server-admin/src/procedures/{trials,plans}.ts`, `packages/db/src/repair-5984.ts` |
| TUI08 | fixed dates | access after non-payment: fixed dates end with the debt (migration 5985) (independent review done on Opus at high) | `packages/db/migrations/platform/5985_billing_fixed_dates_settled.sql` |
| TUI08 | TUI08S14 (server) | money and sign-up: independent look at which plan a signup may take (`judgeSale`), the plan an offer opens (migration 5986, client role) and the price of a payment page | `packages/server/src/billing/sale.ts`, `packages/server/src/procedures/signup.ts`, `packages/db/migrations/platform/5986_billing_plan_by_offer.sql` |
| TUI08 | second reading, payments | money: a paid page makes only the workspace it was made for; the debt of every current subscription counts (migration 5987) (independent review done on Opus at high) | `packages/server/src/billing/events.ts`, `packages/db/migrations/platform/5987_billing_unmatched.sql` |
| TUI08 | second reading, plans | money and isolation: a workspace may pay for and change its own private plan (migration 5988, client role); limit of offer codes by address (independent review done on Opus at high) | `packages/server/src/billing/sale.ts`, `packages/server/src/procedures/{signup,billing}.ts`, `packages/server/src/auth/signup-code.ts` |
| TUI08 | sign-in at signup | sign-in: `/signup` and `/signup/done` ask for the second step and the terms like `/login`, clear what another person fetched, show whose session it is, follow only https addresses; the client's address behind a proxy (`proxiedClientIp`), the strict signup id (independent review done on Opus at high) | `apps/client/src/{outgoing.ts,views/signup}`, `packages/server/src/{middleware/client-ip.ts,auth/signup-code.ts,procedures/signup.ts}` |
| TUI08 | closed workspace | access and data loss: staff open a closed workspace again beside a deletion (`tenants.reopen`, migration 5989 `closed_tenants_of`, client role), fitted to main's lifecycle (independent review done on Opus at high, twice) | `packages/server-admin/src/procedures/reopen.ts`, `packages/db/migrations/platform/5989_closed_workspace.sql` |
| TUI08 | merge with main, payments | money: a subscription belongs to the buyer it names or to nobody; a workspace deleted while Stripe is asked alerts staff (found and repaired by the independent review itself, on Opus at high) | `packages/server/src/billing/events.ts` |
| TUI08 | merge with main, reviews of 29 December | money: what a subscription left behind still owes, and the record of an event with its note and its claim in one step (5981 and 5985 changed in place); permissions: opening a closed workspace with a trial end needs `billing.override` (independent reviews done on Opus) | 5283e669c8 00823a1270 (money), e87bde4a4f (permissions) |
| TUI08 | label at signup | sign-up: with an offer in the form the button says "Continue" (one line, read by the chain session) | e86ddb5416 |
| T15D | T15DS11 | second look at the whole track, whose reviews were done on Opus at high: the guards (T15DS01, migrations 1510 and 1515), the tables (T15DS02) with the restore change under `packages/server-admin/src/restore`, the registry and schema rule (T15DS04), the store writes (T15DS06, T15DS07), the system writes (T15DS08, T15DS08b), the isolation and permission cases (T15DS10), the dry run and the number rules of T15DS11 | 64456f2ec d6726c82e (S01), cfb0813d3 3b1fec3e1 (S02), ffc633ffa a5e93cce4 (S04), 89ce83e24 bdbe4e508 (S06), cccd4231d 406b51fac 49ef60310 (S07), ccdf08c2b add2dcb3b (S08), a300ef2d5 62a61e0a1 6694df5e0 (S08b), 66a44082b 81414c9e8 (S10), with the commits of T15DS11 |

## Track TS9B: stored totals in the record store

Planned on Opus at high; the commits are filled in at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TS9B | plan review | completeness and architecture critic of the plan (run on Opus at high) | see archive |
| TS9B | TS9BS01 (review) | independent review of the three tenant tables, the hashed key and the four SQL functions (tenant isolation; the spec's review of its TS9BS01) | see archive |
| TS9B | TS9BS06 (review) | independent review of who gets an answer from stored totals, and of the wording of permissions.md §3.2, §5.2 and §6 and records.md §6.7 (permissions; the spec's review of its TS9BS07) | see archive |
| TS9B | TS9BS16, whole track | DONE on Fable at high, 23 and 24 December 2026: independent review of the whole track diff for tenant isolation and permissions by an agent that did not see the work (no MUST; four SHOULD repaired). It is the second look owed in the TS9B rows above about the tables and who gets an answer. Its repairs were reviewed on Opus at high | `autobuild/archive/TS9B/reports/TS9BS16.md`, `TS9BS16.review.md` |

## Track TIMPV1: the source interface, its test kit, Pipedrive

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPV1 | plan review | completeness and architecture critic of the plan and the nine briefs (runs on Opus at high) | daf554283, 7695e3788; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S04 (review) | independent review of the runner `packages/server/src/intake/sources/run.ts` and the word `import` in `ConnectorCallSource`: which connection, tenant and operation a source can reach, the V lines of the design review (runs on Opus at high) | 1cca0c6ee, 58f89f525 |
| TIMPV1 | TIMPV1S05a (review) | review of the Pipedrive connector: a token with write rights, only GET, only the fixed host (runs on Opus at high) | 30e93cac4, 051083250; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S08 (review) | independent review of the hardening of the runner, the kit and Pipedrive, by an agent that saw neither the build nor the step (runs on Opus at high) | af18fa096, 73f6cced3 |
| TIMPVJ | TIMPVJS08 (review) | independent review of the sign-in entry of jobber (review runs on Opus at high) | passed on 25 December 2026: no fault found in the sign-in entry, the connector or the source; two tests added, 60 planted faults each turn a test red; P1 of the shared code stays open at high; commits: 3583631c6, 3550d6f78 |

## TIMPA

| TIMPA | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPA/PLAN_REVIEW.md` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
| TIMPS1 | TIMPS1S02 | the independent isolation review of the nine tables (migrations 4000 to 4003), done on Opus at high | `git log --oneline --grep '^TIMPS1S02'`: 8fa2cec9d, 100c3010f |
| TIMPS1 | TIMPS1S04 | the independent permissions review of whose project it is (projects, runs, procedures), done on Opus at high | `git log --oneline --grep '^TIMPS1S04'`: ae248e887, b02a93b00 |
| TIMPS1 | TIMPS1S05 | the independent isolation review of the file kind of a source and its uploads, done on Opus at high | `git log --oneline --grep '^TIMPS1S05'`: 77fa5f813, 6d4bc2c31 |
| TIMPS1 | TIMPS1S06d | the independent review of reading a scanned file into staging and showing staging, done on Opus at high | `git log --oneline --grep '^TIMPS1S06d'`: f9a83d1c9, 3268dbc5e |
| TIMPS1 | TIMPS1S07 | the independent permissions review of the targets of a plan and of saving it, done on Opus at high | `git log --oneline --grep '^TIMPS1S07'`: ac11258ba, e6b2a7131 |
| TIMPS1 | TIMPS1S09a | the independent review of the mark: who can write it, what it makes quiet, done on Opus at high | `git log --oneline --grep '^TIMPS1S09a'`: a972a268b, bbedf38c5 |
| TIMPS1 | TIMPS1S09b | the independent review of settling the ledger of a run, done on Opus at high | `git log --oneline --grep '^TIMPS1S09b'`: c85cb389f, 01511729d |
| TIMPS1 | TIMPS1S10b | the independent isolation review of what a restore does with imports, done on Opus at high | `git log --oneline --grep '^TIMPS1S10b'`: 9e7b09ed9, 07dd6a17a |
| TIMPS1 | TIMPS1S11 | the independent review of the whole track (isolation, permissions, the mark) and its repairs, done on Opus at high | `git log --oneline --grep '^TIMPS1S11'`: c238cb8e3 and its review |
| TIMPS1 | all of the above | **Done on Fable on 25 December 2026** by an agent that did not see the work: the whole track at 556afb7fa and the repairs at 27e80fea0, no MUST. It did not read `propose.ts`, the second half of `plan.ts`, nor most isolation cases; those stand on the Opus reviews | `autobuild/archive/TIMPS1/reports/TIMPS1-isolation.review.md` |
- TLFC (part 39, the catalogue of businesses): combined independent review of isolation and permissions, steps TLFCS05, 06, 07 and 15 and the import's store (was fable high, ran on opus high, verdict pass: `autobuild/reviews/TLFC-isolation-permissions.md`) — commits: 1d96aa28, d3c9f381, 0199d42b, 90cd0a9e, their review commits c3e49fcc, 52b2f64b, e7fd25e5, 3713892a, and the commit `TLFC: independent review of isolation and permissions`
- TLFC repair (part 39): the database role `erp_finder_import`, the removal list and its staff procedures (TLFCS21), and the check of the import's bucket key (TLFCS22) (was fable high, ran on opus high, verdict pass: `autobuild/archive/TLFC/reports/TLFCS21.review.md`, `TLFCS22.review.md`) — commit: `TLFCS21, TLFCS22: the import with little power, a checked index, removals`
- TLFC second repair (part 39): TLFCS23, bounds and grants of migration 3902, clause 1.10 of `docs/contracts/tenancy.md`, the seven questions about the import's bucket key (was fable high, ran on opus high, verdict pass: `autobuild/archive/TLFC/reports/TLFCS23.review.md`) — commits: `TLFCS23: built, not yet reviewed` and `TLFCS23: the independent review and its repairs`


- TADH TADHS03: independent review of the sign-in dialects (state, session, the code's name) (was owed to Fable, ran on opus high) — commits: 9fbb2ea92, 9cd35587f
- TADH TADHS04: independent review of TikTok's token exchange (sign-in, credentials) (was owed to Fable, ran on opus high) — commits: e89d3b571, 8e3d4b389
- TADH TADHS05: independent review of the five connectors, keys and variables (was owed to Fable, ran on opus high) — commits: 04956ec47, a4a832914
- TADH TADHS06: independent review of the pacing and alarm tables and their definer functions (was owed to Fable, ran on opus high) — commits: f394eb283, 4c76ef7e8
- TADH TADHS07: independent review of the manager table and its functions (credentials) (was owed to Fable, ran on opus high) — commits: 34c06bbf2, d958c447f
- TADH TADHS08: independent review of the staff procedures (permissions, credentials) (was owed to Fable, ran on opus high) — commits: 554c34203, d6bb21bed
- TADH TADHS09: independent review of opening, sealing and refreshing manager credentials (was owed to Fable, ran on opus high) — commits: 1bb0e5257, 1653cb948
- TADH TADHS10: independent review of the manager sign-in tool (credentials) (was owed to Fable, ran on opus high) — commits: 0b6710d36, 45b597e16
- TADH TADHS11: independent review of the larger request body in the egress gate (was owed to Fable, ran on opus high) — commits: 9b887f585, 705ca06e1
- TADH TADHS12: independent review of the request, account and secret checks (tenant isolation) (was owed to Fable, ran on opus high) — commits: 559ae53a7, 64b526865
- TADH TADHS14a: independent review of `sendWire` for connected accounts (isolation, credentials) (was owed to Fable, ran on opus high) — commits: fa2d58c17, f5ad3582d
- TADH TADHS14b: independent review of discovery, signed-in accounts and the fake (was owed to Fable, ran on opus high) — commits: 698850498, 903ff0578
- TADH TADHS15: independent review of the managed door, `sendManager` and Page tokens (isolation) (was owed to Fable, ran on opus high) — commits: 576191d80, 783d0a829
- TADH TADHS16: independent review of the whole door after the attack step (was owed to Fable, ran on opus high) — commits: 58fba5bf0, e0aa2c335
- TADH TADHS16b: second look at what the last reviewer changed (was owed to Fable, ran on opus high) — commits: 2c31d414e
- TADH TADHS16c: independent review of the results' pace key, the pause reserve and LinkedIn's `DELETE` (was owed to Fable, ran on opus high) — commits: 25ffe5a91, fc46d3470
- TADH TADHS16d: independent review of what a managed account may ask besides (isolation) (was owed to Fable, ran on opus high) — commits: 05f0172f7, 21376540a
- TADH TADHS16e: independent review of pauses leaving at every billing stage (was owed to Fable, ran on opus high) — commits: 70bcd2be9, c34602a22
- TADH TADH-merge-main: review of the merge of `main`, with the repair of migration 4100's scan (was owed to Fable, ran on opus high) — commits: 2d45ccf3b
- TADH TADH-merge-main-2: independent review of the merge of `main` 21abb65dc, with the repair of the first hop of a sign-in (`routes/oauth-callback.ts`: 503 or 429 while the tenant's database refuses) and the second look at that repair (was owed to Fable, ran on opus high) — commits: f5c4e8d62 and the commit "TADH: review of the second merge of main"
- TADH TADH-merge-main-3: independent review of the second merge of `main` 0f71ee659 (was owed to Fable, ran on opus high) — commits: b57175db7
| TUI17 | TUI17S01 | independent review of inbox.conversations.replyOptions and its rights done on Opus at high; Fable second look owed | 5c13fe7ae, a92529d4f, 50d358352 |
- TADW TADWS10b review: independent review of the AI task ads.text, website text and CRM data as untrusted input, no tool that writes (design part 41, 10.1); was fable high, ran on opus high (autobuild/CHAIN_C.md difference 4) — commits: b48bb269e, 6c9f2dca6

## Track TADB: Microsoft wire

Each ran on Opus at high. Open: 0. The four reviews on Fable of 25 December 2026 have 11 low findings in all
and planted 176 faults, of which 166 turned a test red; the findings are repaired
(`autobuild/archive/TADB/reports/TADB-followup.md`). The two other lines are closed by `autobuild/COORDINATION.md`, section 13.

- TADB plan review: completeness and architecture critic of the plan; commits 1bd5b6f16 (the plan); done on Opus, sufficient by the rule of 22 December 2026.
- TADB TADBS04: independent review of requests: credentials in a request, the account check; commits 6fb0e69e9, cfeb773fb; reviewed on Fable at high on 25 December 2026 at commit b335ddd8a: sound with findings, no high, no medium.
- TADB TADBS06b: independent review of creating, money; commits 4b0a6c152, 05bc1e520; reviewed on Fable at high on 25 December 2026 at commit b335ddd8a: sound with findings, no high, no medium.
- TADB TADBS07b: independent review of keywords and changes, money; commits c77d4c221, 7269a42a3; reviewed on Fable at high on 25 December 2026 at commit b335ddd8a: sound with findings, no high, no medium.
- TADB TADBS08: independent review of places and phone, money and places; commits 6eebe2cb5, 5c06ad178; reviewed on Fable at high on 25 December 2026 at commit b335ddd8a: sound with findings, no high, no medium.
- TADB TADBS11: independent review of goals, results and hashing, personal data; commits e36168e61, f671faa84; done on Opus, sufficient by the rule of 22 December 2026.
- TADB follow-up: independent review of the money parts of the follow-up (currency, outcomes, places); reviewed on Fable at high on 25 December 2026 before the last commit of the follow-up: sound with findings, no high, no medium, seven low, 62 planted faults; repaired in that last commit.

## Track TADG: Google Ads wire

Written with the plan (22 December 2026): builders may not write here. Each review runs on Opus at high by
an agent that did not see the work (`autobuild/CHAIN_C.md` difference 4); a Fable second look is owed.
The reports are `autobuild/archive/TADG/reports/<step>.review.md` after closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TADG | plan review | completeness and architecture critic of the plan (to run on Opus at high) | `autobuild/archive/TADG/PLAN_REVIEW.md` after closing; done on Opus, sufficient by the rule of 22 December 2026 |
| TADG | TADGS04a | second look at the independent review of ids, query text and amounts (what may stand in an address, a resource name or a query) | `git log --oneline --grep '^TADGS04a'`; done on Fable at high on 24 December 2026: `autobuild/archive/TADG/reports/fable-isolation.review.md` |
| TADG | TADGS04b | second look at the independent review of the request frame and `accountOf` (credentials in a request, isolation between accounts) | `git log --oneline --grep '^TADGS04b'`; done on Fable at high on 24 December 2026: `autobuild/archive/TADG/reports/fable-isolation.review.md` |
| TADG | TADGS07 | second look at the independent review of `createCampaign` (money) | `git log --oneline --grep '^TADGS07'`; done on Fable at high on 24 December 2026: `autobuild/archive/TADG/reports/fable-money.review.md` |
| TADG | TADGS10 | second look at the independent review of budget, status, bid and keyword changes (money) | `git log --oneline --grep '^TADGS10'`; done on Fable at high on 24 December 2026: `autobuild/archive/TADG/reports/fable-money.review.md` |
| TADG | TADGS12b | second look at the independent review of lead forms, leads and the key of a notification | `git log --oneline --grep '^TADGS12b'`; done on Opus, sufficient by the rule of 22 December 2026 |
| TADG | TADGS13 | second look at the independent review of results and hashing (personal data) | `git log --oneline --grep '^TADGS13'`; done on Opus, sufficient by the rule of 22 December 2026 |
| TADG | TADGS14 | second look at the independent review of the manager account and the account cap (money) | `git log --oneline --grep '^TADGS14'`; done on Fable at high on 24 December 2026: `autobuild/archive/TADG/reports/fable-money.review.md` |
- TADK TADKS13: independent review of the watchdog (money): what can be spent between two looks and until a pause works, at each platform, over midnight and over the end of a month (was fable high, ran on opus high) — commits: c9a576529, and the review commit (git log --grep '^TADKS13')
- TADK TADKS13A: independent review of the totals (money): can any month of any set of zones still end over the total by a change the guard allowed, and can the watchdog miss one; three results at a month end by hand (was fable high, ran on opus high) — commits: 9d207b816, and the review commit (git log --grep '^TADKS13A')
- TADK TADKS13B: independent review that no answer and no test changed (money): own inputs, the code before the step against the code after it (was fable high, ran on opus high) — commits: 74ff0ae72, and the review commit (git log --grep '^TADKS13B')
- TADK TADKS13C: independent review of the three rules (money): is any later month still dearer than what was judged, is a raise refused that a healthy tenant needs, and is there one more place where "not read" counts as "nothing"; the review also made every change raising that costs more in the real next month (was fable high, ran on opus high) — commits: 3e23d2be6, and the review commit (git log --grep '^TADKS13C')
- TADK TADKS14: independent review of the four functions (money), above all the search in `largestBudget` (was fable high, ran on opus high) — commits: 9a02b522f, and the review commit (git log --grep '^TADKS14')
- TADK TADKS15: independent review of the simulated platform against the vendors' pages: does it spend all that each page allows, as early as it allows (Meta's page could not be read) (was fable high, ran on opus high) — commits: 9f6a7b32d, and the review commit (git log --grep '^TADKS15')
- TADK TADKS15B: independent review of the three rules (money): can a platform still spend more than the worst case on the day of any change, is there a change that lowers it wrongly, and does the test see both (was fable high, ran on opus high) — commits: 40b2bfffa, and the review commit (git log --grep '^TADKS15B')
- TADK TADKS15C: independent review of the four rules (money): can a change that arrives at any minute up to 60 after its verdict cost more than was judged, at any week or month end, is anything lower than before, and does the test see both the old `w` and the old look of the guard (was fable high, ran on opus high) — commits: cdf725330, and the review commit (git log --grep '^TADKS15C')
- TADK TADKS16: independent review of the generator and the stand-in: does the stand-in help the guard anywhere (reads the truth, repairs, waits), and which dangerous story can the generator not make (was fable high, ran on opus high) — commits: cc64d1b5c, and the review commit (git log --grep '^TADKS16')
- TADK TADKS16B: independent review of the watchdog's proof (money): can the stories reach the worst moment between two looks at every platform, and does the test see a watchdog that is too slow (was fable high, ran on opus high) — commits: 09468bc20, and the review commit (git log --grep '^TADKS16B')
- TADK TADKS17: independent review of the checks and of every mended function (money): do the checks compare with the truth, and could a violation go unseen (was fable high, ran on opus high) — commits: 69fdb019a, and the review commit (git log --grep '^TADKS17')
- TADK TADKS17B: independent review of the measurement and of every mended function (money): can the command say "0" when something was not run (was fable high, ran on opus high) — commits: b4a38edee, and the review commit (git log --grep '^TADKS17B')
- TADK TADKS18: the independent proof itself (design 10.1) and the review of every function mended in it (money) (was fable high, ran on opus high) — commits: 3473d654d, and the review commit (git log --grep '^TADKS18')
- TADK TADKS18, second review: the money lines the first review changed itself (`item.ts`, `spend.ts`, `guard.ts` of `packages/ads`), read by a reviewer that saw neither the step nor its review (the plan named fable high for the review of TADKS18, ran on opus high) — commits: e46e6c659, 7b676ef01; report: autobuild/archive/TADK/reports/TADKS18-second.review.md

## Track T15K: tax setup

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T15K | T15KS02 | independent review of the three tax tables, the revoked UPDATE and DELETE of `tenant.tax_vat_checks` and the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus at high) | 9fc379815, 8ec364d04 |
| T15K | T15KS03a | independent review of the tax settings and the pack applier `tax` (money; done on Opus at high) | 0a437b8c8, 25191ed38 |
| T15K | T15KS04 | independent review of the tax registrations, done twice (order 231; `autobuild/archive/T15K/reports/T15KS04.second-review.md`; done on Opus at high) | 4aa072144, e416371b2 |
| T15K | T15KS05 | independent review of the VAT checks: evidence, cap, the call outside a transaction, done twice; the second found that a newer `invalid` check was passed over, repaired (`autobuild/archive/T15K/reports/T15KS05.second-review.md`; done on Opus at high) | 5cc2dfd3a, f3273a351, 544462225 |
| T15K | T15KS06 | independent review of the nine `finance.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 3f714a17b, 95cbc4aae |
| T15K | merge 5 | independent review of the merge of main b069e2035 with the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus) | d2001516e, 25e9849a2; `autobuild/archive/T15K/reports/T15Kmerge5.review.md` |
| T15K | merge 6 | independent review of the merge of main 3ba862cac (done on Opus) | 1519ac313; `autobuild/archive/T15K/reports/T15Kmerge6.review.md` |
| T15K | merge 7 | independent review of the merge of main fccd63fb6 (done on Opus) | b4bc49393; `autobuild/archive/T15K/reports/T15Kmerge7.review.md` |
| T15K | merge 8 | independent review of the merge of main f4948a84c (done on Opus) | c9743483d; `autobuild/archive/T15K/reports/T15Kmerge8.review.md` |

## Track TIMPL1

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPL1 | TIMPL1S06 | independent review of tenant isolation and permissions of the shelf of learned profiles: definer functions, publishing, what staff see (done on Opus at high) | `git log --oneline --grep '^TIMPL1S06'` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
| TUI02 | F3 | independent review of permissions (staff are asked for the feature key at `tenantConfig.rollback`; the refusal names the key), done on Opus | the commit "TUI02-F3: platform staff are asked for the feature key at a rollback too" (`git log --oneline --grep '^TUI02-F3'`) |
- TIMPU1 plan review: completeness and architecture critic of the plan (was fable high, runs on opus high; autobuild/CHAIN_C.md difference 4) — commits: cfdc8ce46; done on Opus, sufficient by the rule of 22 December 2026
- TIMPU1S12 the independent look at `@erp/intake-docs` as the sender of a hostile document, by an agent that did not see the work (was fable high, runs on opus high, build and review; autobuild/SPEC.md of TIMPU1, "Independent review") — commits: cd4e3880a, 4bf6a5830; done on Opus, sufficient by the rule of 22 December 2026
- Keeper repairs 2: independent review of K1's comparison of tenant B and of the reasons for the tables left out (tenant isolation, required on Fable; ran on opus high) — commits: c00f09778, 0e90a8013, report `autobuild/reports/keeper-repairs-2.review.md`
- Keeper repairs 2: independent review of the cuts to K1, K2 and the selftest (tenant isolation, required on Fable; ran on opus high) — commits: b8cdba558, 23b8b06e9, same report

## Track T20C: portal fair use

**Closed on 24 December 2026.** T20CS01, T20CS02 and T20CS03 (the sign-in repair d40810833 included) were read
on Fable at high together with the merge of main dcf8366bc, by an agent that did not see the work: approved
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`). The plan review is closed as done on Opus,
sufficient by the rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13). On 25 December a second agent
on Fable read `limits/quota.ts`, `fair-use.ts`, `procedures/limits.ts`, `tools/kpi/limits-child.ts`, the ceiling's use and
every later commit at 8bcbf0c96: safe to push, no MUST; a third read the merge with main 9d38f8b31 at d08fa217b: safe to push, no MUST
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`).

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T20C | T20CS01 | independent review of the portal's request charging (tenant bucket, subject keys, sign-in routes) done on Opus at high; Fable second look done | git log --oneline --grep '^T20CS01' |
| T20C | T20CS02 | independent review of the ceiling on portal users (count, lock, refusal, limits.status) done on Opus at high; Fable second look done | git log --oneline --grep '^T20CS02' |
| T20C | T20CS03 | security review of the portal's fair use (throttles by spelling, subject keys, refusals, ceiling) done on Opus at high; Fable second look done; it includes the sign-in repair d40810833, made in the step's review | git log --oneline --grep '^T20CS03' |
| T20C | plan review | the plan review of the track (completeness and architecture, and the replan of 23 December) done on Opus at high; closed on Opus, sufficient by the rule of 22 December 2026 (`autobuild/archive/T20C/PLAN_REVIEW.md`) | 611b22ce2, ffec05027, 999e89c03 |
| TWS18 | merge of main | independent review of the merge of main 25691b4a5 (rights of the `door_*` functions, `withinLimit` in place of `answerWithin`, clause 1.7 of docs/contracts/tenancy.md), done on Opus at high because the account's usage was at 74 to 77 %; the door itself was reviewed on Fable (TWS18S14, S14b) | first parent of 1e87863c1; autobuild/archive/TWS18/reports/TWS18mergeMain.review.md |
| keeper's repairs 10 | K10R1 (sign-in) | independent review done on Opus on 25 December 2026, accepted with low findings; one test added after it, not read again; Fable second look owed | faec684c5 and the commit after it |
| keeper's repairs 10 | K10R2 (permissions) | independent review done on Opus on 25 December 2026, accepted with one low finding, repaired after it and not read again; Fable second look owed | 2c0005e23 and the second commit after it |
| keeper's repairs 11 | K11R1 (sign-in), K11R2 (permissions) | independent review of both done on Opus on 25 December 2026, accepted; its two display findings repaired after it and read by a second such agent; Fable second look owed | git log --oneline --grep '^K11R' |
| TUI18 | TUI18S23 | independent review of the hardening repairs of the served chat script on Opus at high, in the step itself, by an agent that did not see the work: sufficient by board orders 871, 874, 877, nothing owed | commits: 866d92906, 9dd7dac3a (`git log --oneline --grep '^TUI18S23:'`) |
- TUI06 TUI06S07: review of client-side memory by tenant and user: the running import in the runtime's query client, its emptying and late answers, and its hand-over to the next user (TUI06S15d) (ran on opus high) — commits: 827f18c56, 5397f6ded, e80e13077, 8b083fd5d; `packages/runtime/src/data/import-jobs.ts`, `use-import-jobs.ts`; done on 25 December 2026: SOUND, `autobuild/archive/TUI06/reports/TUI06S07.isolation.review.md`
- TUI06 last merge: second look at the isolation review of the merged browser memory (main's refusal rule and the running imports; `isOutsideFailure`), done on opus high because the week's usage was over 70 percent (order 886) — `autobuild/archive/TUI06/reports/TUI06MERGE2.review.md`, `packages/runtime/src/data/{cache.ts,errors.ts,RuntimeDataProvider.tsx}`
- Bundle E1 last merge: second look at the review of the merge 6d93e2130 (tenant deletion with main's point of no return, quotas, isolation, permissions), done at high effort by an agent that did not see the work, because the week's usage was over 70 percent (order 886) — verdict and repairs in `autobuild/handoff/BUNDLE_E1/BUNDLE.md`
- TUI01 part A, last merges of main (pull requests 244, 246 to 248, 251, 254): the review of permissions and sign-in ran on opus high because the account's Fable usage of the week was over 70 percent (order 886) — `autobuild/archive/TUI01A/reports/TUI01-merge3.review.md`; look at `packages/server/src/procedures/{money,import-schedules,builder,members,me,billing}.ts`, `apps/client/src/{router.tsx,api.ts,own-api.ts,gate.ts,screens}`.
- TWS9 merge at the head (TWS18's b01011cb8 into 0f94d4f09): the review of the joins ran on Opus on 25 December 2026, still owed on Fable (money, tenant isolation) — commits: 354ec32ef2, 7e160c7bba; reports `autobuild/reports/TWS9head.md`, `autobuild/reports/TWS9head.review.md`

## Track TIMPVG: Google Sheets and Google Contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVG | TIMPVGS09 (review) | independent review of the hardening of both Google sources, by an agent that saw neither the build nor the step (runs on Opus at high). Read by the chain session on the stronger model with TIMPVGS08a (`git show 80fe906a5:autobuild/handoff/reviews/timpvg-fable-s09.md`); its list is built in TIMPVGS10a and 10b | 39a1f182c, 4f41d90f3 (base b4628d121; from S08a on: bdcaf5422) |
| TIMPVG | TIMPVGS10a, 10c (call.ts) | second reading of the cleaning in `connectors/call.ts` on the stronger model, done by the chain session (`git show d2c0a59bc:autobuild/handoff/reviews/timpvg-fable-s10a.md`); its list is TIMPVGS10c, of which the chain read `cleanOf` and `cleanOutput` itself | 126806750, eef7fe02c; da274de24, a887c02a3 |
| TIMPVG | join 2 (review) | independent review of the joined cleaning of secrets in `connectors/call.ts` and of `sources` of the Google and Microsoft connectors, by an agent that did not see the work (runs on Opus at high): `autobuild/handoff/TIMPVG/JOIN2.review.md` | 9e5bc430b6 |

## Track TIMPVM: Outlook contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVM | TIMPVMS03 (review) | independent review of the connector `microsoft_contacts`: the sign-in to Microsoft (addresses, scopes, refresh and rotation), only GET, only the fixed host, links cut to their token (runs on Opus at high) | 3e3fb9aa2, 9cfa0ae61 |
| TIMPUR | TIMPURS01B (review) | the last part of the required review of a guard of part 44: limits of time and memory, damaged files, deliberate breaks against the tests (the Fable review ended early after the main part; these run on Opus at high). The review of the next step on the same guard, S01C, covers them again | the commit is named when it is in main |
| TIMPUR | TIMPURS01C (review) | the required review of a guard of part 44, the step after S01B (runs on Opus at high: the Fable review of S01B ended early on this kind of work) | the commit is named when it is in main |

## Track TADS: advertising server core

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TADS | TADSS06 | second look at the change of `runSchedules` (which tenants get a job) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS06'` |
| TADS | TADSS03a | second look at the tables `ads_settings`, `ads_accounts`, `ads_limits`, `ads_months` (tenant isolation, what bounds spending) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS03a'` |
| TADS | TADSS03b | second look at the tables `ads_plans`, `ads_plan_versions`, `ads_changes` (tenant isolation, a change sent twice) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS03b'` |
| TADS | TADSS04 | second look at the tables `ads_objects`, `ads_budget_days`, `ads_assets`, `ads_figures`, `ads_reads` (tenant isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS04'` |
| TADS | TADSS05a | second look at `ads_due`, the clock check (`ads_test_clock`) and their definer functions (ids over all tenants) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05a'` |
| TADS | TADSS15a | second look at the transitions of the journal (a change sent twice or lost) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15a'` |
| TADS | TADSS12a | second look at the split, the frozen rates, the ceiling and the reading of funds (money); `budgetTotal` with the share of lead finding, `budgetShareChanged`, `lockSettings` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS12a'` |
| TADS | TADSS05b | second look at `ads_exposure_put`, `ads_failure_note`, `ads_breaker_open`, `ads_platform_state` (limits over all tenants), and that the hint `budget_usd_cents` never counts as exposure (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05b'` |
| TADS | TADSS05c | second look at `platform.ads_routes` with `held_since`, `released_at`, `kept_closed` and the 2 minutes after a release (who holds a route and since when: no tenant gets the leads of the one before), and its definer functions, and `lost` (a new hold after the tenant lost control, also for the same tenant) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05c'` |
| TADS | TADSS11a | second look at `accounts/` (one account, one tenant); the identities of TikTok and LinkedIn (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11a'` |
| TADS | TADSS10a | second look at `owned` (whose object a request names); one source for each id, and no composed id from parts of two rows (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10a'` |
| TADS | TADSS19b | second look at the stop, seal, breaker and exposure command (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS19b'` |
| TADS | TADSS22a | second look at `figures_read_at`, the archive of spending (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22a'` |
| TADS | TADSS00 | second look at the free half as a whole (tenant isolation, lock order) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS00'` |
| TADS | TADSS02d | second look at the guard's own rule for what lowers (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS02d'` |
| TADS | TADSS04b | second look at what a customer's export holds of the platforms' fees, and at the table's isolation (independent review done on Opus at high) | `git log --oneline --grep '^TADSS04b'` |
| TADS | cap rule, ninth round | second look at contract section 12 (money): the floor of what counts as spent, the comparison that proves a new counter, the excuses S1, S8 and S10 of the models (independent review done on Opus at high) | `autobuild/reports/cap-rule/review-round-9.md` |
| TADS | TADSS15b | second look at the entrance of the journal and `stopIn` (isolation, a change sent twice, the stop), who may use the basis `runner` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15b'` |
