# Independent review of the upgrade rollback (item 6) and the time zone cache (item 7)

By an agent that did not see the work, in a worktree of its own, on b1a14b64a, 24 December 2026.

## First round
**Item 6: code correct in both stores, tests not sufficient. Item 7: not ready.**

| Finding | Answer |
| --- | --- |
| 1, high: evicting formatters of real zones lets memory grow by gigabytes (150,000 spellings of one zone: 771 to 4,015 MB; before the change 206 MB) | Repaired: one entry per zone whatever its spelling, no eviction |
| 2, high: the test of 100,000 names of no zone takes 4 s and times out under load; it also did not prove its title | Test written anew |
| 3, medium: the storage real tenants use (`object-store.ts`) had no test for `expectedVersion` | One case per storage |
| 4, medium: neither "under the lock" nor the staff button's path (no `expectVersion`) was held by a test | The publish now holds the lock while the rollback waits; no `expectVersion` |
| 5, low: a repeated unknown zone cost 40 to 70 microseconds more per record | Refused texts are remembered apart |
| 6, low: `docs/contracts/configuration.md` 7.15 not updated | Updated |
| 7, low, older: a storage conversion counts as an upgrade | FINDINGS, K4-F7 |

Asked and answered: the comparison is made under the lock in both stores; `publishedVersion` and the newest version are written together; `stale_base` has no other cause in `rollback`; `rollbackRollout` lists the refusal and goes on; `builder.rollback` is unchanged; the limit of active workflows is read before the lock (accepted, K4R6).

Planted faults that no test caught then: `expectedVersion` ignored in the object store, compared before the lock in either store, only `opts.expectVersion` passed on, names of no zone stored.

Only read: the callers and the console's text, conversion and restore. Not run: the slow suites, `pnpm verify`, browser tests, memory inside a real server.
