# KEEPER24 review (commit e8a154b4ee)

Verdict: approved. No repair needed; three notes.

- **`assistant/permit.test.ts`:** no cache helps the second reading. `permit.ts` has two caches (`INDEX`, `LAST`),
  both WeakMaps keyed on the schema object, which `timeOf` makes anew; none is keyed on the type objects, and
  `names.ts` and `resolve.ts` keep nothing between calls. All of `INDEX` is built again. Note 1: a second reading does run
  on warmer compiled code, so a message slow only on the first call of a process would now pass. Work that is
  slow by itself, which is what F-91 is about, is slow in all three.
- **`posts/test/signs.test.ts`:** the bound (40 times) and the least of three runs stay. Note 2: stopping at the first round
  that is within the bound favours a pass for a true ratio just above 40, on a noisy machine only: both least times settle
  towards the real ones. Growth with the square (100 times) stays far over it in every round.
- **`momentOfSend`:** never gives a time earlier than the clock (a million random steps back and forth), so
  `readFakeInboxSince` cannot miss a message, whatever a test does with the clock. A clock moved back by 100 ms or more
  is taken as it is; moved back by less, the message keeps the order of sending and is stamped up to 100 ms ahead. Note 3:
  (a) with a frozen clock the order holds for 101 messages and breaks at the 102nd; (b) after a burst to one address in
  one millisecond the last stamps lie a few ms ahead, so a `since` taken at once could still count one of them. No
  test was found that does either. The new case sends 20 in one frozen millisecond; the names carry random ids, so
  without the change it would fail.
- **`server-admin/test/plans/support.ts`:** only the clean-up after the cases; the row is the one other files make, and
  nothing is changed where it exists. The insert was not tried on a new database here.
- Run, each alone, all pass: signs (122), permit (491), fake-inbox (6), plans (14), row-version (19), billing-policies (9),
  set-stage (6). Not run: `pnpm verify`.
- Frozen contract files changed: none.
