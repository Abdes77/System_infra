# Fable reviews of track TS6A: none owed

The steps' independent reviews (docs/REQUIREMENTS.md section 12) ran on Opus at high, by agents that did
not see the work, while Fable was off (owner, 9 December 2026). Order 14 of 22 December 2026
(autobuild/COORDINATION.md section 13) turned Fable on for changes to tenant isolation, sign-in and
permissions. On 22 December 2026 one Fable review at high, by an agent that did not see the work, read
everything the track adds to main (`git diff 6befe96f 6ce81225`) and the resolution of the merge:
`reports/TS6AmergeMain.review.md`, APPROVED WITH FIXES, repairs in commit 5dab225a6. It covers every line below.

| Step | What Fable was to do | Commits | Settled by |
| --- | --- | --- | --- |
| TS6AS01 | independent review (section 12, tenant isolation / credentials) of platform migration 3000 (registry columns, `platform.database_credentials`, `databases_list`, `database_endpoint` and their grants, `session_user` mapping) and tenancy §1.7, §3, done on Opus | bc6e509be, e58bc641f | Fable review of 22 December 2026 |
| TS6AS02 | independent review (section 12, tenant isolation / credentials) of the placement trigger and the state guard (platform migration 3002, concurrent dedicated inserts) and tenancy §3, done on Opus | 6cf4a633f, 67af4f9d6 | Fable review of 22 December 2026 |
| TS6AS04a | independent review (section 12, tenant isolation / credentials) of `registry.ts` (environment first, the role's own sealed credential, caches by platform URL, id and role) and the shared URL scrubbing, done on Opus | 5d6786335, 5f34ccbe1 | Fable review of 22 December 2026 |
| TS6AS04b | independent review (section 12, tenant isolation / credentials) of the pools by registry entry, eviction, `openTenantPool` in every async caller and the 28P01 refetch, done on Opus | 46ceed671, 8f7972545 | Fable review of 22 December 2026 |
| TS6AS05 | independent review (section 12, tenant isolation / credentials) of migration 3001, `hosting.enter`/`set_state`, grants, §1.4, done on Opus | 16cfcfb93, 20675db05 | Fable review of 22 December 2026 |
| TS6AS05a | independent review (section 12, tenant isolation / credentials) of the own-id write and `DatabaseIdentityError` in `migrate.ts` and target `multi` (the routing guard of design 2.5), done on Opus | bfb5dc22a, 2c092eb49 | Fable review of 22 December 2026 |
| TS6AS06 | independent review (section 12, tenant isolation / credentials) of `inTenantTransaction` with the hosting call and the retry, and tenancy §4.1, done on Opus | eeeb29c0b, c6906a57e | Fable review of 22 December 2026 |
| TS6AS10 | independent review (section 12, tenant isolation / credentials) of the ten isolation cases of design part 30, 5.1 and their repairs, done on Opus | 9b80a5ed3, 0e1124ecc | Fable review of 22 December 2026 |
| TS6AS11 | independent review (section 12, tenant isolation / credentials) of the hardening pass: the whole route of a tenant transaction and the credential path end to end, done on Opus | 2c700604c, 6a1c1516b | Fable review of 22 December 2026 |
| plan review | plan review — completeness and architecture critic of the plan (run on Opus) | `autobuild/archive/TS6A/PLAN_REVIEW.md` | done on Opus, sufficient by the rule of 22 December 2026 |
