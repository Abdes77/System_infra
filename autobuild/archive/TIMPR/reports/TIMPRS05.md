STATUS: DONE

Verify: exit 0 in 1118 s

The run began 2026-12-23T02:20:18Z, after the last change to any file of the step. 1,482 test files passed and 26 were skipped; 56,393 tests passed, 0 failed, 48 were
skipped, none of them in this package. The result is copied to `.tmp/timpr-verify-TIMPRS05.json`. An earlier full run was cut off by a usage-limit pause, never reached its
end and counts for nothing. No limit, test or check was changed to get the pass.

`readSource` now reads vCard 2.1, 3.0 and 4.0 into the table `cards` (`packages/intake-files/src/vcard.ts`) and the two shapes of JSON into tables
(`packages/intake-files/src/json.ts`).

## Done when

1. The checks, each exit 0.
   - `node autobuild/steps/timpr-checks.mjs tests 5`: `timpr tests: 809 tests pass`; `test/vcard.test.ts` calls `describeCases('vcard')` (19 fixed, 9 hostile),
     `test/json.test.ts` calls `describeCases('json')` (21 fixed, 24 hostile)
   - `... frozen`: `timpr frozen: ok`; `... surface`: `timpr surface: ok`; `... shared`: `timpr shared: ok`
   - `... bundle`: `timpr bundle: 10 packages load and run bundled` (11 before, `vcf` left)
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, and again inside the full run.
2. `node packages/intake-files/test/cases/status.ts heavy`: its four JSON cases pass. Each was also read alone, in a process of its own (ceilings 5,000 ms and 512 MB):

   | Case | Ends as | Time | Peak memory |
   |---|---|---|---|
   | `json-objects-50mb` | `too_many_rows` | 168 ms | 191 MB |
   | `json-arrays-50mb` | `too_many_rows` | 150 ms | 230 MB |
   | `json-values-50mb` | `too_many_cells` | 318 ms | 184 MB |
   | `json-keys-50mb` | `too_many_tables` | 163 ms | 188 MB |

   The group still has two failures, `archive-declares-10` and `sheet-400mb-in-archive`: both are zip files, which have no reader before TIMPRS06 (`unknown_format`).
3. Own tests.
   - Linear time, `test/vcard.test.ts`: 1 MB against 4 MB of quoted-printable soft breaks, of folds, of spaces before a soft break and of folds in a head without a colon;
     the larger may take at most 10 times the smaller (at least 50 ms). Parameter names of 200,000 dashes, 400,000 letters and 400,000 `;` end within 3 s.
   - JSON key traps, `test/json.test.ts`: `__proto__`, `constructor`, `prototype`, `toString`, `valueOf`, `toJSON`, `hasOwnProperty`, `__defineGetter__`, `rawJSON`, each as a
     column, as a nested key and as a table name; a deeper value with `toJSON` keys comes out as written; an object that looks like a raw number stays an object.
   - Neighbouring 19-digit ids, plain (`id`), one level down (`a.b`) and inside the JSON text of a deeper value (`a.c`).
4. `Object.prototype` unchanged: `test/prototype.test.ts` compares every member with its descriptor before and after each of the 24 hostile JSON and 9 hostile vCard cases.

Also measured on files of my own of about 50 MB, all within 5,000 ms and 512 MB: soft breaks 2.0 s and 333 MB, folds 2.3 s and 303 MB, 13 million short lines 3.6 s,
17 million parameters on one property 0.5 s, a base64 photo 0.4 s, one quoted-printable value 0.7 s. A book of 100,000 full cards (29 MB) reads in 1.3 s.

## Outside `src` and the new tests

- `packages/intake-files/test/read.test.ts`: two rows expected a JSON file and a vCard to be `unknown_format`, which held only until this step. They are removed; both
  formats are proven by the cases and the new tests. The other rows are unchanged.
- `packages/intake-files/package.json`, `test/packages.ts`, `pnpm-lock.yaml`: `vcf`, its types and its trial are removed, since no file uses it.
- `docs/DECISIONS.md`: five lines for TIMPRS05.

## Search (builder rule 14)

No new search. TIMPRS01 ran the candidates for vCard (`vcf`, `vcard4`, `vcard-parser` and its fork, `vcard-ts`; `ical.js` is MPL-2.0). Used: `iconv-lite` and `chardet`
(through `text.ts`) for charsets, `node:buffer` for base64 and UTF-8, `JSON.parse` for JSON. Nothing was copied.

Deviations:
- vCard property lines are read by our own reader, not by `vcf` as TIMPRS01 had chosen; the brief allows either. Measured on `vcf`: a parameter name of 80,000 dashes takes
  3.7 s (quadratic), a parameter `valueOf` replaces the method that gives the value, and `TEL;;TYPE=home:1` loses the property. The wrapper would have had to split the
  parameters itself to guard against these, which was all `vcf` still did.
- The catalog and pins lines of `vcf` and `@types/vcf` stay in `pnpm-workspace.yaml` and `tools/checks/pins.mjs`, since those lists only gain lines. They are unused now.
  TIMPRS09 may remove them.
- Of one property the first 100,000 parameters are read.
- The JSON text of a deeper value has the key order of `JSON.stringify`, so keys that are numbers come first in it. Columns, tables and skipped keys keep the order of the file.
- Other choices where the settled details are silent (a card without end in the middle of a file, `AGENT` cards, charsets) are in `docs/DECISIONS.md`.

Skipped: none. The step needs no account or key.

UI left out: none, the step has no screen.
