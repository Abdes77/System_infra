No changes needed.

# Review of TADRS02a

The diff was judged against the brief, `TADR-common.md` and Q41.1502, Q41.1512, Q41.2202, Q41.2208 and Q41.2209. No code, test, case or document was changed, so the full verify of the build stands (`C verified TADRS02a`: ok); it was not run again here.

## What was checked

1. **`heldByFacts`** against every settled sentence: a start waits whatever the word is; a budget and an end day pass with exactly `lowers`; an unknown kind, status or fifth word is on the strict side; pauses, removals, creates, bids, keywords and lead forms pass. The kinds in the code are those of `packages/ads/src/change.ts`; `set_account_cap` is held as an unknown kind, is named nowhere in the code, and the test asserts nothing about it.
2. **`readLive`, `mayRegister`, `factsHold`, `liveCheckOf`**: the rules for the id of a point (40 characters, five digits in a row at most, a dot allowed) are those of Q41.2202 and the frozen cases. The error text is built from the member's name alone.
3. **`capacityOf`, `accountLimit`, `capacitySchema`, the defaults**: every number is that of the table of Q41.2209; a broken member falls back alone; a division by 0 cannot be reached through a setting; each caller gets a setting of its own.
4. **The tests** read the frozen cases and compare whole answers. The planted faults are found by the rows, not by the tests beside them. The generated values are 1,000, with a seed.
5. **A throw-away script outside the repository** tried odd input: `__proto__` and `constructor` as names, a line break in the id of a point, a point named twice in `money`, several broken members at once, -0, and ids in capitals. Results below.
6. **Scope and protected paths**: no protected file is in the diff; nothing was copied, so `THIRD_PARTY.md` needs no row; no frozen contract file changed.

Commands run here: `C quick packages/server/test/advertising/platforms/shared/ packages/server/test/advertising/capacity/` (typecheck, lint and check exit 0; 8 files, 661 tests passed), `C types`, `C free`, `C scope TADRS02a`, `C verified TADRS02a`: all ok. `pnpm verify` itself was not run by the reviewer.

## Seen and left as it is (none is a fault of this step)

- **For TADRS11a, minor:** `passes` takes a tenant's id in capitals and keeps it as written, while our ids are in small letters. A plain comparison would then not find the tenant, and it would wait at a full platform without a broken key in the log. Compare in small letters there.
- **For TADRS11a, minor:** `capacityOf` reads undefined as "nothing stored" and null as broken. A reader that gives null for a missing row would log a broken key each time. The build's report says so too.
- **Trivial:** a point named `__proto__` in `points` is dropped by zod without an error, where any other id that begins with `_` is refused. Named in `money` as well, the file is refused, so no money point can get lost this way.
- **The choice that `liveCheckOf` reads `never`** for a check that ran and did not pass is open in the brief; it is the careful side and stands in `docs/DECISIONS.md`. With another version of the wire such a file reads `live_check_old`, as the brief's third rule says.
