# TIMPV1S10a: review

Six statements were wrong or incomplete against the code. All are corrected in the documents. No code or test changed.

## Problems

| No. | How serious | Problem | Change |
| --- | --- | --- | --- |
| R1 | low | ARCHITECTURE (V3) and THREAT_MODEL said broken surrogate halves are removed. `cleanText` in `cells.ts` replaces each with U+FFFD; only U+0000 is removed | both texts say so |
| R2 | medium | THREAT_MODEL said "a slice lasts 15 s". The runner only refuses to start a page that could end after 15 s; the time of `onPage` comes on top (TIMPV1S07a: 17.4 s with saves of up to 3 s). TIMPVW will size its job of 20 s from this text | THREAT_MODEL, and point 2 of "The way of one page" in ARCHITECTURE |
| R3 | low | THREAT_MODEL said any repeated cursor is `bad_answer`. `cursorOf` in `run.ts` compares with the cursor just used only; cursors that take turns end at the limits of rows, bytes and empty pages (`harden.test.ts`, "A6: two cursors in turn ...") | the paragraph "Reads that never end" |
| R4 | low | The same paragraph said "at most 24 hours" for one refusal. `nextWait` stops at the first refusal after 24 hours, so it can be somewhat later | "about 24 hours" |
| R5 | low | The code table of ARCHITECTURE gives 403 as `not_allowed` without the exception: the Pipedrive source makes a 403 from a list that already gave a page `rate_limited` (`failureOf`) | one sentence under "Pipedrive" |
| R6 | low | HOWTO asked for a POST "whose path and query are constants". The design (S11) means the query document | "query document" |

## Checked without a change

- ARCHITECTURE, THREAT_MODEL and HOWTO against `define.ts`, `run.ts`, `wait.ts`, `answer.ts`, `cells.ts`, both `pipedrive.ts` files and the kit: names, codes, limits, waits, operations, objects, pace, V1 to V11.
- THREAT_MODEL: every known limit of TIMPV1S08's report is there, the split or base64 token first; the workflow gap and the check of the person's right too.
- HUMAN_TODO: the terms are the first line; the facts to check cover "Not confirmed" of TIMPV1S01 and the heads of the two Pipedrive files.
- BUILD_REPORT: exit codes, times and counts against the step reports, the KPI rows of `docs/KPI_LOG.md`, and the reasons for the replaced steps against `docs/DECISIONS.md`.
- DECISIONS: one line for each of S1 to S12, against the code. UI_DEFERRED: the four rows.
- No file was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed.

## Commands run after the last change of a document

The 12 checks of this step in `autobuild/plan.json`, `node tools/verify.mjs --only check` among them: exit 0 each.

Not run: the full `pnpm verify`. The brief's gate note leaves it out for this step, which changes documents only.

`autobuild/state.json` was already changed when I started and is not mine.
