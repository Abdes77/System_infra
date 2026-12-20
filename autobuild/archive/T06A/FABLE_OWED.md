# Fable reviews owed, track T06A

Fable was not used (owner, 9 December 2026; chain B, 17 December 2026). Each review below ran on
Opus at `high` by an agent that did not see the work; a Fable second look is owed when the owner
says the Fable pass may run. The same lines are in the trunk's `autobuild/FABLE_OWED.md`.

- T06AS01: independent isolation review of migration 0600 (feed.ticks and its guard policies, the grants, feed.expire(), tenancy §1.9). `git log --oneline --grep '^T06AS01'`
- T06AS02: independent isolation review of the write path (writeFeed in commitChange, tenancy §5.1 and its contract test). `git log --oneline --grep '^T06AS02'`
- T06AS03: independent isolation review of the reader across tenants (readFeedHeads), bumpFeedEpoch and the expiry job. `git log --oneline --grep '^T06AS03'`
- T06AS04: independent permissions review of changes.since and permissions.md §5.2. `git log --oneline --grep '^T06AS04'`
- T06AS05: independent permissions review of the lazy access path of rpc.ts, the remembered versions and the memory answer. `git log --oneline --grep '^T06AS05'`
- T06AS06: independent permissions review of the totals memory key and sharing only between equal keys. `git log --oneline --grep '^T06AS06'`
- Plan review: the completeness and architecture critic ran on Opus (`PLAN_REVIEW.md`).
- Not owed: T06AS09 (no repair) and T06AS10b (no product code changed).
