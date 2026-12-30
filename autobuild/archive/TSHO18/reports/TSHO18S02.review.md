# Review of TSHO18S02 · What free text may not hold

Verify: exit 0 (the step's own tests and the three `--only` runs; no whole `pnpm verify`, as the brief says).
Honest texts with a hit: 2 of 300, unchanged (`683-45941-00`, English and German). No honest text was changed.

## Found and fixed

Each fix has a case in `packages/market/test/text.test.ts`.

1. **Medium, missed telephone number.** `built 2015. 070 - 123 45 67` had no hit: the year joined the run, so the run did not begin with `0`, and ` - ` is too wide for the second form.
   A run of 15 digits or fewer is now also read from a later group that begins with `0` or `00`, when that group clearly does not belong to what stands before it: two signs or more
   between them, or three digits or more after a group too long for a price. `1 050 000 - 1 250 000` and `2015-05 - 2016-07` stay free. (`src/text-phone.ts`, `later`)
2. **Medium, missed web address.** `see example.com (at) noon` had no hit, because `(at)` was joined to the name as `@` before the ending was looked at. (`src/text-address.ts`)
3. **Medium, missed web address.** A name before a typographic quotation mark (`„example.de“`, `“example.com”`) had no hit, and `www.example.no”` took the mark into the hit.
   Decided: the brief's `"` and `'` stand for the quotation marks of every language. (`src/text-address.ts`)
4. **Low, missed telephone number.** The control character U+007F between digits hid a number; the other control characters were already dropped. (`src/text-fold.ts`)
5. **Low, lost number in a long run.** In `070-12-12-1999 0701234567` the part stopped before what looks like a date, was then too short, and the first number was not given.
   A part now stops before a date only when it already has 7 digits. (`src/text-phone.ts`, `parts`)
6. **Low, wrong place.** An e-mail hit took in an opening `'` or a closing `-`; a hit that ends in a letter whose mark follows a character without width left the mark out.
7. **Low, thin test.** Only three of the words for calling were tested; now each one is.

## Seen and left

- `070 123 45 67 073 765 43 21`: the hit is `070 123 45 67 073`, and the rest is not marked until the first number is taken out. This is the letter of the brief ("takes the following whole groups as far as 15 digits").
- The builder's exemption for a group of three or more zeros also holds in runs of 15 digits or fewer, which its report does not say. `000 1234` is therefore no hit, against the letter of the rule. It keeps `1,250,000 2015` free, so it stays.
- In a run of more than 15 digits a date is stepped over as a whole, so a number that itself begins like a date is found only once its neighbour is gone. The builder's report names the choice.
- `info@example.com.Ring`, without a space after the full stop, gives a hit that is one word too long. The address is marked.
- The test table uses `«` and `»` as its own marks, so these two signs after a name were checked by hand, not by a case.
- That the honest texts were written before the finder cannot be seen from one commit. Many Swedish and German texts describe the same kind of unit as an English one; they are written out, not filled from a template.

## Checked

- The brief's examples are in the table, and it has at least 12 cases a kind. The interfaces are as in the brief. `listingTextIssues` walks the document and names no member.
- Linear work: the seven patterns of the brief pass. By hand, 15 more (such as `a.se.`, `http`, spaces, marks alone, `ﷺ`, `a@a.se.`) took 7 to 12 times the CPU time at 32,000 characters as at 4,000.
- `pnpm test packages/market`: 382 passed in 7 files. Bundle 15,446 of 40,000 bytes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No file under "Do not change" was touched, by the step or by this review. No frozen contract file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No secret or real name.
