Four problems in `tools/finder/place.mjs` and two weak tests, all fixed. No test was loosened; one assertion changed its value (problem 1).

1. **Medium: two telephone numbers, or a number and its extension, became one.** `+1 212 555 0100 ext. 5` gave `+121255501005`, and `+44 20 7946 0000 / +44 20 7946 0001` gave 24 digits: the number of nobody, or of somebody else.
   Now the first number ends at a letter, `;`, `#` or a second `+`, and more than 17 digits are passed over for the next entry (the limit was 30).
   The builder's test had `46+70` as `4670`; it is now `46`, since a `+` begins another number. This reads the brief's "the first number as given" as the first number in the text.
2. **Medium: the front page of a shared site became the site of a place.** Every path with an `@` was cut to `/`, so `https://www.tiktok.com/@shop` gave `https://www.tiktok.com/`.
   A website with a path part that begins with `@` is now passed over for the next one. A path that holds an e-mail address is still cut to `/`.
3. **Low: websites that are none.** `http://http://kalum.example` gave `http://http//kalum.example`, and `http://none` or `http://localhost:3000/` were kept. A host without a dot is now passed over.
4. **Low: e-mail addresses, two edges.** `Bar @ No.10` was taken for an address and the place dropped as `name`; the last part of an address must now begin with a letter. An address in a path encoded twice (`%2540`) was kept; it is now found.
5. **Tests.** The one for invented numbers and sites read 2,000 rows without the dropped ones, and let Swedish numbers through that are not reserved (600 to 604). It now reads all 21,000 rows with the exact range; the rows were already right.
   "Every kind of row, when they are few" did not test that; it now asserts every reason with 200 places.

Each change in `place.mjs` has a test in `tools/finder/test/place.test.ts`. Two lines were added to `docs/DECISIONS.md`. The invented rows and their hash are unchanged.

Checked without a finding:

- **Rows the builder did not think of**, through `toPlace` in a scratch program: empty and null lists, a null struct in a list, an empty taxonomy, a null among the alternates, a dataset named `toString`, a null first of two addresses, a postal code that is a number, a website without a scheme. None throws.
- **Confidence.** Rounding down is right for every value of 3 and of 4 decimals from 0.6 to 1.
- **Order and reasons** as in the brief; `AllThePlaces` is out whatever the list says; an unknown dataset is named.
- **Invented numbers and sites.** Sites and e-mail addresses all end in `.example`. The ranges of PTS, ARCEP, Ofcom and the North American plan are as I know them; they could not be checked online. No Norwegian number begins with 00.
- **Catalogue.** Alone, the 20,000 places take 0.50 to 0.61 s (limit 1.5 s). It also works with 0, 1, 3 and 50 places.
- **Scope and licences.** No package, no copied file, no frozen contract file changed.

For later steps (nothing changed here):

- A control character is removed, not replaced by a space, as the brief says: a name with a line break runs together (`Bar\nKalum` gives `BarKalum`).
- An address written `info%40...` or `info&#64;...` in a name is kept as text.
- `site` may still be an IP address, or a page on a social network. A step that fetches it needs the outgoing-call gate.
- The builder's report describes the old limits for telephone numbers and website paths; the lines `TLFCS04 (review)` in `docs/DECISIONS.md` are the current ones.

Commands, after the last edit: `pnpm test tools/finder` (7 files, 136 tests passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
The full verify was not run again after these edits, as the brief says (TLFCS17 does); the builder's report has `Verify: exit 0` from before them.
