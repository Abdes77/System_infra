# Review of TPO9S09: Measuring

## Problems found and fixed

1. **High: somebody else's phone number went out unnoticed behind one of our addresses.** `ours.example.com:0812345678`: the check took all ten digits for a port, so it found no phone number (`contact_not_ours` at every network, `phone_in_text` at Google) and counted fewer than the pretended network. A port now has at most five digits. Tested.
2. **Medium: an address in the path of another was counted twice by the pretended network.** See `Disagreements:` below. Tested.
3. **Medium: the bytes of the finished pictures were not drawn anew for each document.** The seed held only the seed of the run and the place of the channel. In the 441 good documents whose first channel had one picture, only two sizes occurred (288,021 and 278,352 bytes), never the least or the most. Each document now has a seed of its own (`seed` in `newCase`); `judgeCase` lost its argument `seed`. Tested in `tools/kpi/test/posts.test.ts`.
4. **Medium: the generator had neither of the texts of 1 and 2.** They are now among the texts at a limit and the hostile ones. With them the package as it was handed over gives 5 accepted and refused pairs (seed 5803), and the repaired one 0.

Disagreements:

1. `text.max` (X) and `phoneInText` (Google). Documents: `'ours.example.com:0812345678'`, `'https://ours.example.com:0812345678/a'`. **The check was wrong** (definitions 1 and 6): a port has one to five digits. File: `packages/posts/src/finders.ts`. X's library (`twitter-text` 3.1.0, run in a scratch folder) reads any number of digits as a port, so here we count more than X, never fewer.
2. `text.max` (X), `text_too_long`. Document: a text of 280 that holds `'a.se/?to=https://b.se'`. **The pretended network was wrong** (definitions 1 and 2): it counted the inner address apart. `twitter-text` answers 23 for the whole, as the check does. File: `packages/posts/src/stand-in/words.ts`. This makes the network take more; the reason is X's own library. Both have a line in `docs/DECISIONS.md`.

## Judged from the report of the step

- **3, phone numbers (definition 6):** right. Read by the letter, opening hours and prices would be phone numbers, and the check already made these exceptions since TPO9S06a. What it costs: `Tel-0812345678` and `Tel/0812345678` are read as an article number by both sides, so such a number is not found. That was decided in TPO9S06a and I did not change it.
- **5, `½#boats`:** right. Definitions 4 and 5 say "digit", and `½` is none.
- **6, `ours.example.com.Then`:** right. `twitter-text` finds `ours.example.com` and answers 28. It also answers 49 for `https://a.example.com/a@Ⅷb.example.com`, which is what the definitions give.

## Faults of my own

Planted by hand, measured with the gate, then taken out again:

- Check: pictures one pixel wider than Instagram takes: 900 pairs. Pictures of a row not made alike: 480 pairs.
- Network: an emoji counts 3 at X: 20 pairs. A video exactly at the longest length refused: 21 pairs.

## Seen and left

- **Both sides still differ on rare glued texts.** I compared both sides on 2.4 million random texts put together from pieces of numbers, addresses and signs. After the repairs a handful in each 400,000 still pass the check and not the network, for example `'2027/0.5 (000 000–'` and `'a.se/+a@b.se+https://a.se/é (+46)'`. The report of the step names one such text; there are more. None occurred in the documents of KPO3.
- **The good group parts two numbers with a comma or a new line.** The report says so. Both sides refuse such texts alike, so no disagreement is hidden, but the share of good documents accepted is a little kinder for it.
- The numbers printed in the report of the step are those of the generator before this review.

## Checked without a finding

- Shares of the groups, all 13 ways a hostile document is spoiled, wishes, odd sizes, unknown channels: all occur.
- The gate's conditions, the derivation of the planted faults, `--record`, and that hostile text is printed only escaped.
- No value of `src/rules/`, no file under `test/walk/`, `x-weights.json` or a frozen contract changed. No file copied, no dependency added.

## Commands

- `node tools/kpi/posts.mjs --only KPO3 --gate`: exit 0, 0 accepted and refused, 0 exceptions, 44 of 44 numbers, 1,998 of 2,000 good documents accepted, 20.1 s. The same with `--seed 7` and `--seed 31`: exit 0, 0 and 0.
- 40,000 documents of seed 32, without `--gate`: 0 and 0. It took 152.7 s, over the 60 s that hold for 5,000.
- `--plant all --gate`: `plants: 60 of 60 found`, 1.2 s. `tpo9-checks.mjs plants`, `repairs` and `step TPO9S08b`: ok. `repairs` ran before this report was written.
- `pnpm test tools/kpi/test/posts.test.ts`: 95 passed.
- `pnpm verify`: exit 0 in 2,160 s, 82,243 tests passed, 51 skipped. The brief does not ask for it.
