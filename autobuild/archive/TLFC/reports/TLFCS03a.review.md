No changes needed.

What was checked:

- **Types.** The 14 types of `format.ts` were compared by a separate script with the code blocks of the brief: equal, none extra.
  `CataloguePlace`, `CatalogueReader` and `FinderPlace` also equal design 9.1 and 9.2. The constants have the agreed values.
- **Keys.** Release, country, square and part are each checked by an anchored pattern or as a whole number before the key is built, and values
  that are no text are refused. I found no input that leaves `p/finder/places/`. Square, list and index files cannot get the same name.
- **`foldText`.** Run over every code point, alone, between two letters, and followed by an accent: folding twice equals folding once,
  the four Unicode normal forms fold alike, and no double, leading or trailing space is left.
  Capitals and small letters below U+0250 fold alike except `ß` and `ı`. No function that depends on the locale is used.
- **`foldPostal`, `compareText`.** The brief's examples and more (full-width digits, Irish and British codes) are right.
  `compareText` was read through for pairs cut in half; the exhaustive test covers those cases.
- **Tests.** They assert real values, nothing is mocked or skipped, and the slowest took 0.2 s.
- **Scope and licences.** Only the owned files, the report, three lines at the end of `docs/DECISIONS.md` and the orchestrator's state changed.
  The report states that no file was copied, and the diff adds no package. No frozen contract file changed.

Commands: `pnpm test packages/server/test/finder` (63 passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
The full verify was not run again, as the brief says; the builder's log ends with `VERIFY-END exit 0 in 1584 s`.

Open points, no defects against the brief. The index holds folded names, so a change is cheapest before the first import:

- Low: the Hawaiian okina (U+02BB) is a letter in Unicode, so `Kapaʻa` folds to `kapaʻa`, but `Kapa'a` to `kapa a`: one does not find the other.
  Same kind as `œ`, `đ` and `ł` in the builder's notes. Whether the release writes it was not checked.
- Low: invisible characters (soft hyphen U+00AD, zero-width space U+200B) are neither space nor punctuation and stay in the fold.
- Low: `\p{P}`, `normalize` and `toLowerCase` follow Node's Unicode version, as the builder notes. This can matter only for characters
  assigned after the older version. Only Node 22 was at hand, so it was not run on two versions.
