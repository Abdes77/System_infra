## Final build, track TIMPVG

Reading from Google: two connectors and two sources, `google_sheets` (the sheets a person links) and `google_contacts`
(a person's address book and labels), behind the interface of track TIMPV1 (`docs/ARCHITECTURE.md`, "Reading from Google
(track TIMPVG)"). The track also made the cleaning of secrets from what an operation read take every secret with one
search per call (`connectors/call.ts`), and added the export `replacer` to `@erp/egress`. Nothing changes for people using
the app: both features are off and nothing starts a read. No migration, no procedure, no job, no screen. No file was
copied and no dependency added.

**Nobody checked anything against the real Google.** Every proof is against a made-up vendor.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVGS01 | What exists, and the vendor facts | done | not run, no code |
| TIMPVGS02 | The made-up Google Sheets | done | not run, covered by S03 |
| TIMPVGS03 | The made-up Google Contacts | done | exit 0, 2171 s |
| TIMPVGS04 | Connector `google_sheets` | done | exit 0, 1973 s |
| TIMPVGS05 | Connector `google_contacts` | done | exit 0, 1698 s |
| TIMPVGS05a | Four findings of a stronger reading of S04 and S05 (added) | done | not run |
| TIMPVGS06 | Links, header, columns and cells of a sheet | done | no green run of its own: red only outside the track |
| TIMPVGS07 | The source `google_sheets` | done | not run |
| TIMPVGS08 | The source `google_contacts` | done | one run, red in one test outside the track |
| TIMPVGS08a | The cleaning when its mark is cut (added) | done | not run |
| TIMPVGS09 | Harden both sources | done | exit 0, 3691 s (89,622 passed, 0 failed); holds the tests of S05a to S08a |
| TIMPVGS10a | One search for all secrets (added) | done | not run, covered by S10 |
| TIMPVGS10b | What a wrong looking sheet does is said; texts from the catalog (added) | done | not run, covered by S10 |
| TIMPVGS10c | A cleaning keeps its placeholder (added) | done | not run, covered by S10 |
| TIMPVGS10 | Acceptance, live test file, readings | done, at the second run | exit 0, 3269 s (111,300 passed, 65 skipped, 0 failed) |
| TIMPVGS11 | Documents | this section | not run, documents only |

No step was replaced; S05a, S08a and S10a to S10c were added after readings by a stronger model.

TIMPVGS10 ran twice. Its first full run (24 December 2026, 4234 s) was red in three timing tests outside the track
(`inbox/ai/kpi.test.ts`, `isolation/reports.test.ts`, `intake/decide/speed.test.ts`). The second, after TIMPVGS10a to
10c and with `main` fccd63fb6 merged, is green. One green run does not show that those three will stay green.

| Command | Result |
| --- | --- |
| `pnpm verify` (TIMPVGS10) | exit 0 in 3269 s: 2,529 test files (2,494 passed, 35 skipped, 0 failed), 111,365 tests (111,300 passed, 65 skipped, 0 failed) |
| `pnpm test packages/server/test/intake/sources` (KIMP20 to KIMP22) | exit 0: 20 files, 1,447 tests |
| `pnpm kpi:k6 --gate` | exit 0: navigation p95 69.5 ms, shell 320.88 kB gzip |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0, all three pass |
| `pnpm test:live intake-google` | exit 0, both parts skipped: no token |
| `node tools/verify.mjs --only check` | exit 0 (TIMPVGS11) |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: Sheets 3,321 rows, Contacts 1,625 rows; 0 missing, 0 repeated; 12 and 10 pages, each stopped after | target met, made-up vendor only |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0 (821 requests for Sheets, 382 for Contacts) | target met, made-up vendor only |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 found, 2 planted for each source | target met, made-up vendor only |
| K6 bundle | not worse than at the start | p95 69.5 ms, shell 320.88 kB; no reading from the start of the track was taken | limits (150 ms, 350 kB) met; "not worse" not measured |
| K1: tenant isolation | 0 leaks | <<K1 RESULT>> | <<K1 RESULT>> |

Not verified:

- **No app is registered and Google was never called.** The connectors, the sources and the live test file are built from
  the types of two npm packages, the vendor notes and memory. The live test skips without its variables (both parts); its
  body was tried once against the made-up vendors through a temporary file, with the real gate replaced.
- The open facts are the list "Not confirmed" of `autobuild/reports/TIMPVGS01.md`, among them: whether `check_access` of
  Sheets gets a 404, what an answer leaves out, the signs and lengths of the tokens, the status of an expired sync token,
  the id of a deleted person, the limits and how a refusal for overuse looks. With them: whether a stretch of 64,000 blank
  rows is answered within 6 s and 4 MiB, and Google's terms (`docs/HUMAN_TODO.md`, 12.TIMPVG-3 to -8).
- Nothing in the app calls these sources; TIMPVW does.

Deploy: nothing to migrate, two optional variables; intake.google_sheets and intake.google_contacts are granted to no
workspace before TIMPVH is in main.

Frozen clauses changed: none.

Open:

- Notes of the stronger reading of TIMPVGS08a and TIMPVGS09:
  - N1: rows swapped, moved or deleted during a read of a sheet can leave a row out and give another twice, without a
    notice. `connectors:google_sheets.importNote` is the only protection.
  - N2: members of a contact that are never read (`docs/ARCHITECTURE.md`, "What is left out").
  - N3: of a sheet, merged cells, links behind a text, notes and images are not read, without a notice (from the field
    masks; not tried at Google).
  - N4: two page tokens of Google Contacts that take turns are followed until `too_many_rows`, about 250,000 calls and
    two days. TIMPVW has to bound the calls or the time of a read.
  - N5: see TIMPVG-F6.
  - N6 (tests that did not see a secret left uncleaned): closed by TIMPVGS10a, with the test of a secret in an answer
    header; TIMPVGS10c added the tests of the other holes.
  - N7: not cleaned, by design: a secret of digits only that comes back as a JSON number, and a secret split over two
    texts.
  - N8: money is decimal text beside a currency column; a date with time in an unknown zone has no `Z`. Both are for the
    importer (TIMPVW).
  - N9: the gate's rules of an `import_*` call also allow the two sign-in hosts; the address is a constant, so no input
    can use them.
- TIMPVG-F1: an answer nested without end makes the cleaning throw `RangeError` out of `callConnector`, as on main before.
- TIMPVG-F2: closed by TIMPVGS10a.
- TIMPVG-F3 (medium): a call that changed something at the vendor and then throws while its answer is cleaned looks as if
  it had failed, so a message could go out twice. Found by reading, not run.
- TIMPVG-F4: a test of the inbox KPI, outside the track, stopped once in twelve runs; added to T09E-F2.
- TIMPVG-F5 (low): the limit of 1,000 characters for a number format, blank rows left out and the written minus are to be
  looked at with the first real sheet.
- TIMPVG-F6 (low until the first real account): the signs of Google's page and sync tokens are not known; with others
  than the pattern takes, every read of more than one page stops with `bad_answer`.
- Cleaning what an operation read runs in one stretch on the server's thread. 1.25 MB of plain JSON takes 17 to 29 ms (207
  to 6,777 ms on main before this track), 5 MiB 70 to 84 ms, both measured beside a running verify. Over 100 ms only for
  an answer made of the token itself: 5 MB of `k` with the token `k`, 2.7 s for the whole call, 3.4 s with `body.read`.
- A token sent back split, in base64 or in other forms than JSON escapes still reaches a page (TIMPV1-F2, open for those
  forms; `docs/THREAT_MODEL.md`).
- `google_calendar` uses the same Google app and has a `revokeUrl`: removing a calendar connection would, from memory of
  how Google works, end that person's Sheets and Contacts connections too. For the owner of
  `connectors/types/google-calendar.ts`.
- Until TIMPVH, a workflow step can call an `import_*` operation of a colleague's connection (`docs/THREAT_MODEL.md`).
