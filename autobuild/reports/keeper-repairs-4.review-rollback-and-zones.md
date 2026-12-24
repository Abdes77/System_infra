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

## Second round
By the same reviewer, on 3854cd840 against fe0b917db, 24 December 2026.

**Item 6: passes. Item 7: passes; the memory regression is gone. Three low findings, none of which blocks.**

Memory, `DATE(s, z)` evaluated 150,000 times in plain node, process memory (RSS) at the end:

| Zone texts | Before (fe0b917db) | Now |
| --- | --- | --- |
| Spellings of one zone | 205 MB, 25.0 s | 112 MB, 0.9 s |
| Different unknown names | 121 MB | 145 MB |
| 5,808 offsets (`+05:30`, `+0530`, `+05`, both signs), again and again | 221 MB, 14.0 s | 195 MB, 18.2 s |
| Offsets and spellings mixed | 213 MB | 172 MB |

Over 900,000 evaluations it stays level: unknown names end at 174 MB (before: 152 MB), offsets at 194 MB. 10,000 rows with one unknown zone: 30 to 39 ms (before: 23 to 34 ms); with one real zone no difference.

Answers, old against new: 42,243 texts (418 supported names, 454 names on disk, old names, odd capitals, blanks, look-alikes, offsets, long texts), each with `isTimeZone`, `localDate` at five instants and `fromLocal`, in two orders. Everything is answered as before, except finding 1.

| Finding | Where |
| --- | --- |
| 1, low: an offset written with the minus sign U+2212 (`−05:30`, 2,904 texts) was a zone in Node 22 and is now `bad_date`. A stored formula with a pasted typographic minus would lose its value. Take the sign into the pattern, or record the change in DECISIONS | `packages/formula/src/values/dates.ts`, `ZONE_NAME` |
| 2, low: no test holds the bound of the refused texts; without `refused.clear()` all stay green. Test: refuse one name, then 1,000 others, then the first again: it is asked twice | `packages/formula/test/zone-cache.test.ts` |
| 3, low: a zone that is no text now throws (`undefined`, `null`, a number); before, `undefined` was silently the machine's zone and the others were refused. The types forbid it and no caller was seen to do it | `dates.ts`, `formatter` |

Planted faults, each alone:

| Fault | Red |
| --- | --- |
| Key not lower-cased | "100,000 spellings of one zone are one formatter" |
| ASCII test after the lookup | "refuses what only looks like a zone" |
| ASCII test removed (own) | "refuses what only looks like a zone" |
| No limit on offsets | "every name there is keeps its place" |
| Refused texts not remembered | "a name of no zone is asked of Intl once" |
| `refused.clear` removed | **none** (finding 2) |
| `expectedVersion` ignored, object store / document store | rollback test, storage 2 / storage 1 |
| Compared before the lock, object store / document store | rollback test, storage 2 / storage 1 |
| Only `opts.expectVersion` passed | rollback test, both storages |

Clean code: `rollback.test.ts` 5 of 5 runs green, `packages/formula/test` 3 of 3 (1,388 tests each).

Not run: `pnpm verify`, the slow suites, browser tests, other engines than Node 22, memory inside a real server. The runs for flakiness were not made under heavy load.

After this round: findings 1 (the minus sign U+2212) and 2 (a test of the bound) are closed; the reviewer did not see these last lines. Finding 3 stays: the types forbid such a call.
