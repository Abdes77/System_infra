# TPO11: independent review of the merge of main 5656e4d24a and of the two lock repairs

By reading only; the reviewer did not see the work.

1. Merge ded9a7a787: pass. No line of either side lost in the shared lists, nothing loosened; the count baseline is main's 3,417 files plus this track's 27 (155,658 tests, equal to the sum); the four run files are the track's, `autobuild/archive` is main's; no file of main or of the track deleted. The packages this track relies on did not change in main.
2. b83fa31894 and 52b4ddd1e7 (`holdLock`), taken unchanged: pass. Same keys, one connection for the whole time, always given back; no assertion loosened, no limit raised, no skip, no retry. The isolation case proves as much as before.

A risk that does not block, for the chain that owns the helper: `packages/db/src/testing.ts:104,112` ends the wait at 100 s and asks every 50 ms without a queue. `advertising-transport.test.ts:141` (240 s) and `transport/leak.test.ts:242` (180 s) had longer. On a loaded machine one of them could go red with "test lock 4101000001: not free after 100000 ms": a false red, never a false green. Repair when seen: a longer `waitMs` from those two files.
