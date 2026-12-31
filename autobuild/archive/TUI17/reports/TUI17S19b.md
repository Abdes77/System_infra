STATUS: DONE

# TUI17S19b: the pages Inbox and Meetings open at once after a hover

Built by the track session. A block may name the reads beside records it begins with (`ahead(settings)`), the data layer offers them by name (`packages/runtime/src/data/ahead.ts`), and `startPage()` starts them where it starts the declared `data`. The inbox reads its list, the meetings the coming ones and the zone, each with the procedure, input and key of its hook. The keys of the inbox hold the user id now.

K6 before: hovered p95 417.4 ms. After: 51.1 to 83.8 ms in three runs, visited 77.6 to 102.9 ms; shell 321.96 kB (at most 323.62). One of the three runs ended without a recorded reading, because `e2e/perf/warm-start.spec.ts` ran into its 15 s limit once; that spec did so twice before this change (`autobuild/FINDINGS.md`), and 6 of 6 repeats passed. The cause is not known.

A review that did not see the work repaired seven faults before this gate (`TUI17S19b.review.md`): a write during the read-ahead was lost until the next poll (inbox and meetings), the pages did not open without a connection, blocks inside a hidden block were read, a finger scrolling the menu read ahead, the zone was asked twice, and a "Retry" joined the one of the member before.

## Decisions

- On a device that cannot hover (`(hover: none)`) and in the warm-up after the start nothing beside records is read ahead: no request more than before.
- Without a connection such a read fails at once instead of waiting, so that the click never waits for it.

## Existing code (rule 14)

Used: `loadBlock`, `migrateNode`, `prefetchQuery`, `loadLater`, `once`. New: the registry of names, since nothing offered a read by name.

## Not checked

The offline, touch and two-user cases in a real browser: unit tests only. A block in a tab that is not open is still read ahead, as its declared `data` always was; no page of the CRM template has the inbox or the meetings in a tab.

Plan changes needed: none.
