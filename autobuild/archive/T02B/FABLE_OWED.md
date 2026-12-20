# Fable work owed by track T02B

Owner rule of 9 December 2026 (autobuild/CHAIN.md, "Fable reviews wait for the owner"): no agent on fable; each review below ran on opus high instead, by an agent that did not see the work.

| Step | What Fable was to do | Commits | Done |
| --- | --- | --- | --- |
| T02BS03 | Independent review (isolation: the store seam decides which tenant table a statement reaches; also touches permissions/src/server/org.ts) | 929f09d..030fff2 | open |
| T02BS04 | Independent review (isolation tests converted to split; frozen tenancy.md and contract support.ts changed) | b09dbe9..87cb040 | open |
| T02BS07 | Independent review (isolation: the migrator copies tenant data between tables; frozen tenancy.md §8) | 37ab4cb..0b80cdb | open |
| T02BS08 | Independent review (isolation: revert copies one tenant back under the exclusive lock) | 6e6f2ad..53a3779 | open |
| T02BS17 | Independent review (permissions: new staff path into one tenant data, tenants.read) | 32b7f6e..0a6e52b | open |
| T02BS18a | Independent review (isolation: the migrator copy-batch statements of the split engine) | 8f8c8d0..2a40774 | open |
| T02BS20 | Independent review (isolation hardening of the whole track: attack cases, K1 self-test, tool env isolation) | 28fa363..abfea3c | open |
