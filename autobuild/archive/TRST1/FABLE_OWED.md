# Fable reviews owed (track TRST1)

Owner rule of 9 December 2026: no Fable agent until the owner says so. Each review below ran on Opus at high by an agent that did not see the work; a Fable second look is owed. The same lines are in the trunk's autobuild/FABLE_OWED.md. None is done yet (open: 10).

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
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
