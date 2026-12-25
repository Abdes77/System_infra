# Review 19: chain F repairs 19 (faster writing of values in the decide step)

**Verdict: APPROVED.** For every value the type `Stored` allows, old and new give the same answer. Two low notes, neither blocks.

Looked at: `git diff 25691b4a5d..dfb8f4eb21` in /home/user/rev16 (HEAD is `chain-f-repairs-19`). The reviewer did not see the work.

## Old against new

Own script, not `compare-old-new.mjs`. It also compares each hash with one made from `canonicalJson` directly.

- Seed 77: 100,000 generated values; 3,200,000 `decideField` and as many `decideRecord` calls (every `wins`, four kinds of base, `required` on and off): **0 differences**, no input changed. Seed 990019: 60,000 more values, 1,920,000 calls of each: **0 differences**.
- In the values: -0, 5e-324, MAX_VALUE, 1e20/1e21, 1e-6/1e-7, random doubles; spaces, BOM, U+2028, lone surrogates, control characters, date texts; names such as `10`/`2`, `4294967295`, `__proto__`, `toString`, the empty name; nested lists and objects; amounts in both orders.
- Every order of two or three members around `currency`/`amount`: 0 differences.
- `fieldHash` on 51 odd values in 7 positions (undefined, NaN, bigint, boxed, Date, Map, null prototype, other realm, holes, cycles, `toJSON` own, inherited and hidden, getters, Proxy): 0 differences, the same errors too.
- By reading: name order by `<` is the order of `sort()`; `take` returns the same members in the same order.

## Notes (low, only for values the type forbids)

- **L1, not in the handover.** When the source has a scalar and the value *here* is not a stored value (`undefined`, NaN, a Date, a list with NaN), the old code always threw a `TypeError`; the new code often answers. Example: source `'x'`, here `undefined`, no base: before an error, now `keep` with `differs: true` (or `take` with `filled: false` when the source wins). Cause: `here` is no longer written when `there` is a scalar. No product code calls `decideField` yet, so nothing is affected today. A future caller that forgets `?? null` would get a wrong answer instead of an error. Wanted: the caller passes `null` for a missing value, with a test.
- The handover names one difference by reading, a boxed `new Number(5)` here against 5. Confirmed (also boxed text and boolean); harmless.
- **L2.** The comment "By index: `every` passes over the holes of a list" gives a reason that changes no result: both ways write a hole as `null`.

## Planted faults (12; decide tests without the speed test)

| Fault | Tests |
|---|---|
| 1 flat object: no order check | caught (24) |
| 2 flat: no `toJSON` check | caught (1) |
| 3 list judged with `every` | not caught; changes no result (L2) |
| 4 turned amount written as it stands | caught (21) |
| 5 value here not written for line 2 | caught (13) |
| 6 `cleared` taken from the wrong side | caught (25) |
| 7 turned amount: members not checked | caught (1) |
| 8 turned amount: third member lost | caught (1) |
| 9 flat: no prototype check | not caught; differs only for values that are not stored values |
| 10 turned: no prototype check | not caught; no difference found |
| 11 turned: no `toJSON` check | not caught; differs only for a hidden `toJSON` |
| 12 flat object: members not checked | caught (1) |

Which files: faults 1 and 4 `fields.test.ts` (19 each) and `written.test.ts` (5 and 2); 5 `fields.test.ts` (12) and `written.test.ts` (1, "tells a scalar from a list and an object"); 6 `fields.test.ts` (25). Only `written.test.ts` catches 2 and 7 ("refuses what canonical JSON refuses"), 8 ("the same with one more member") and 12 ("an object in an object, not in order").

## Runs

- Decide tests: 554 of 554 green in 10 files, speed test included, inside a private network and mount namespace, with a configuration without global setup.
- Typecheck of `@erp/server`: 0. Biome on the two files: clean.
- Database tests: **none run**. None of the decide tests needs a database, and no code outside `intake/decide` imports it. No Postgres was started; `/home/user/.rev19-pg` is deleted.
- Speed, own small measure (200,000 fields, half amounts, a quarter lists): 232 to 261 ms of CPU against 368 to 381 before (`decideField`, five rounds, new after old each time). The handover's 14 % on the speed test was not measured again.
- Not run: the full verify.

Checkout restored, nothing committed or pushed.
