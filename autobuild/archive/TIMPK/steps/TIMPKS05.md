# TIMPKS05 · Headers, types and signatures

## Outcome

Given column profiles, the workspace's types and the dictionary, the package says which column fits which
field and why, which type a table is, and gives a table its signature. A column that could be two things
stays open. The signature moved here from TIMPKS09: it needs only `normalizeHeader`. (Q40.4, Q40.9)

## Read

- docs/design/part-40.md 14.3: "Headers", "Fingerprints", `TargetType`
- packages/intake/src/types.ts, src/dictionary.ts, src/detect.ts (its output only)
- autobuild/steps/TIMPKS03.md, R10 and R13; packages/intake/test/score.ts
- how `@noble/hashes` is imported: `grep -rn "@noble/hashes" packages/records/src packages/settings-registry/src`

## Owns

- packages/intake/src/headers.ts, src/signature.ts, src/index.ts (exports `normalizeHeader`, `matchHeaders`,
  `rankTypes`, `tableSignature`, `signatureHash`); test/headers.test.ts, test/signature.test.ts; docs/DECISIONS.md
- only if a package fits better than what is installed (builder rule 14): its lines in packages/intake/package.json,
  pnpm-workspace.yaml, pnpm-lock.yaml (`pnpm install`), tools/checks/pins.mjs and the list in test/imports.test.ts, with
  version, licence and reason under `Used:` in the report and in docs/DECISIONS.md

## Do not change

- packages/intake/test/fixtures/**, test/score.ts, every earlier test, the dictionaries, src/detect.ts, src/shapes.ts.
- **Do not open test/fixtures/held-out/** nor print its cells or misses: only its figure is yours.

## Rules

- **H1 `normalizeHeader`.** Lower case (not the locale's), NFKD, marks (`\p{M}`) removed, every run of anything but `\p{L}`
  and `\p{N}` one space, trimmed. `Förnamn ` is `fornamn`, `E-Mail` is `e mail`; other scripts keep their letters. Two
  headers are **equal** when their normalized forms are equal with the spaces removed, so `firstName`, `First
  name` and `first_name` agree. A header that is empty after this equals nothing.
- **H2 Without a header.** A name `column_<digits>` is a placeholder of a reader: it matches only by kind (H7).
- **H3 Which kinds may fill a field** (`kindFits(profile, fieldType)`, internal; TIMPKS09 uses it): `text` takes every
  kind but `longText` and `empty`; `longText` takes every kind but `empty`; `email` takes `email`, `text`; `phone` takes `phone`,
  `text`, `number`, `identifier`; `url` takes `url`, `text`; `number` takes `number` and an `identifier` with `format.decimal`; `money`
  takes `money`, `number` and such an `identifier`; `date` and `dateTime` take `date`, `dateTime`; `boolean` takes `boolean`;
  `choice` takes `choice`, `boolean` and a `text` with at most 20 distinct values; `multiChoice` takes `multiChoice`, `choice`;
  `reference` takes every kind but `longText` and `empty`; `user` takes `email`; `multiReference`, `attachment` and
  `orgUnit` take nothing.
- **H4 Candidates.** A field is a candidate for a column only when it is `writable` and H3 lets the kind fill it. An
  `empty` column has none and answers `none`. Kind and field are the profile's and the target's, never the header's.
- **H5 One reason per column.** The reasons are tried in the order key, label, concept, similar. Key and label
  are one step (both score 1; `reason` is `key` when the key is equal, else `label`). **An exact key or label of any
  field, writable or not, ends the search**: exactly one such field and it is a candidate, or the column stays open (`Number`,
  the label of a read-only field, never becomes another one). So does **a header the dictionary knows**
  (`conceptsOf` not empty) at the step concept: exactly one candidate with that concept, or open.
- **H6 Scores.** 1; concept 0.9; similar 0.8 × likeness, where likeness is `1 − distance / longer length` of the
  normalized forms with spaces, at least 0.85, the highest only, a tie being H5's "more than one". **Likeness is for
  misspellings, not for other words**: header and label have the same number of words, the same digits in the same
  order (`address 1` is not `address 2`), and no word of the header that differs from the word in its place is a
  known word (one of a header of the dictionary or of a key or label of the target). Pinned with the real dictionary, both
  ways round: `Contact date` against `Contract date`, `Contact name` against `Contract name` match nothing.
- **H6 cost.** Keys, labels and the dictionary are normalized once per call of `rankTypes`; headers over 200 characters are left out;
  pairs whose lengths alone give less than 0.85 are skipped; `leven` gets the `maxDistance` that follows from 0.85.
- **H7 By kind (0.6)**, after all others: only for the kinds `email`, `phone` and `url`, only when no other column of the
  table has that kind, exactly one writable field of that type is neither taken nor contested, nothing of H5
  ended the search (a `Fax` column is not the phone), and nearly all values differ:
  `distinct × 10 >= min(filled, 1,000) × 9`, so a colleague's address on every row (`Handled by`) stays open. For
  `phone` more than half of `examples` also have a `+`, a leading `00` or a separator: `01234567` may be an article number.
  Money, dates and text say too little: an amount without a telling header stays open.
- **H8 One column per field.** Among the columns that chose a field the highest score gets it. If two share the
  highest, across any reasons (a key and a label too), none of the columns gets it and the field counts as
  contested. A column that loses is `none` with score 0; it does not look for a second field.
- **H9 `rankTypes`.** For each target the sum of the scores of `matchHeaders` divided by the number of columns whose kind
  is not `empty` (0 columns: score 0), highest first, ties in the order of `targets`.
- **H10 Safe keys.** Field keys, labels, concepts and headers are looked up in `Map`s, never as properties of a plain
  object: a column named `constructor` or `__proto__` is an ordinary name.

## Interfaces

- As design 14.3. `ColumnMatch` has one entry per profile, in order, `index` being the profile's.
- `src/headers.ts` also gives TIMPKS09, internal: `kindFits`, `conceptsOf(header, dictionary): Set<string>` and
  `isContested(…)`: the column has data and no match although its header names a field exactly, had more than one
  candidate, or lost under H8. A known header for which the target has no field (`Fax`) is not contested.
- `tableSignature(table)`: the normalized names, sorted by code unit, joined by `\n` (repeats kept).
  `signatureHash(signature)`: SHA-256 of its UTF-8 bytes in lower-case hexadecimal.
- **Interim reading, no assertion.** With a throwaway script in a scratch folder run `scoreMapping` with
  `matchHeaders` on the best type of `rankTypes` (rule O1 of autobuild/steps/TIMPKS09.md) and put both figures (all,
  held-out) in the report as `KIMP2b interim:`. If wrong fields are over 2 %, find out which rule causes it and correct the
  code (not the fixtures, not the dictionaries); list what stays under `For TIMPKS09:`. If a stricter reading of a
  rule maps less but prevents a wrong field, take the stricter one.
- `Time:` in the report: `rankTypes` for 500 columns against 50 targets of 200 fields with 5 labels (aim under 5 s).

**Decisions to write:** one line each for H1's equality without spaces, H3, H5 (an exact or known header ends the
search) with H8, H6's known words, H7's three kinds and distinct values, and the move of the signatures into this step.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS05').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS05.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS05:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `headers.test.ts` passes: at least 50 tests whose titles start `H1:` … `H10:`, each rule at least twice, H5, H6 and H7 at least 6 times, H3 for every field
  type, ties for key against label, for concept, similar and across columns
- `signature.test.ts` passes, titles `signature: …`, at least 3: a known SHA-256 value, order of columns does not matter,
  a changed header does
- the report has the lines `KIMP2b interim:`, `For TIMPKS09:` and `Time:`

## Out of scope

- The plan and its transforms (TIMPKS06 to 09); the assertion of KIMP2b (TIMPKS09).
