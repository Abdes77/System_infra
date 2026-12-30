VERDICT: PASS

# Review of TWS11S06b · Pictures: hide, remove, make room, and count them as stored

The step holds after the repairs below. Those of the first round are in 891960cfb1; the one after it ("After the full run") is in the working tree, not committed. Reviewed 30 December 2026 on 4141322db6. No limit was raised and no old case or check changed. No frozen contract file was changed by this review or by the step's two commits. Nothing was copied, so `THIRD_PARTY.md` needs no row.

**Nobody has reviewed my own repairs in `people.ts` and `person-names.ts`.** They change what is stored about people.

## Found and repaired

| # | How serious | What | Now |
|---|---|---|---|
| 1 | medium | `clearPictures` (`knowledge/pictures.ts`): when the store failed and 10 s had passed, the run answered `{ again: {} }`. That is a new job at once with all its attempts, so a store that is away and slow was asked without a pause, without an end and without a failure anybody sees. | The run fails with the store's error; retries wait and end. Case "a store that is slow and fails ..." |
| 2 | medium (privacy) | Item 9: said of a person and still stored outside `team`: "Anna, who has diabetes, ..."; "Anna, a recovering alcoholic, ..."; "As a cancer survivor, Anna ..."; "came out as gay"; "Her diabetes ..."; "Our receptionist has epilepsy"; "Anna Berg opened the shop after a stroke", "Anna Berg is a business owner with epilepsy" and "Erik Lund is a shop steward" (all three read as firms); an owner's telephone or address at home. In every category: "votes for the Social Democrats". | Refused; 15 pairs in `people.test.ts`, each with a business sentence beside it that stays, and 9 more sentences that stay |
| 3 | low (gap in the tests) | No test noticed when both guards in `extract.ts` that keep a website or public page off an internal fact without `edited_by` (as a restore leaves it) were taken out. The code was right. | Two cases in `extract-origin.test.ts` |
| 4 | low (gap in the tests) | The link of `knowledge.images.list` could be made from the stored `object_key`, and all stayed green. The code was right. | Case "links to its own file, whatever key its row names" |
| 5 | low (gap in the tests) | The quota was not tested at its exact edge, nor with 0. The code was right: exactly what is left fits, one byte more does not, 0 is none. | Case in `brand-pictures.test.ts` |
| 6 | low | `html.test.ts`: the work counter does not see a native function that is no method of a string or an array. | A wide clock behind it, see C |

Three lines in `docs/DECISIONS.md`, two rows in `autobuild/FINDINGS.md`. The builder's report says "No clock is left in the file" of `html.test.ts`; that is no longer true.

## After the full run

The session's full run on 891960cfb1, with the repairs above in it, ended with exit 0 in 4,830 s: 148,532 tests passed, 0 failed; the build gate's checks were green too (as the session told me; I did not run it). From there to HEAD only the builder's report and `state.json` differ.

**One mistake of my own in repair 2, found by the session (medium, privacy), repaired after that run.** The words I had added to `OF_THINGS` ("experience", "knowledge", "class", "cases" and the like) counted for everybody, so "Anna Berg has cancer experience" was stored, which the code before my review refused, and so was "Her cancer experience shaped the shop". Now they count as work only behind one of the staff without a name ("Our nurse has diabetes experience"). Behind "her" and "his", "experience" and "knowledge" are the person's. "Expertise", "training" and "qualification" stay work for everybody ("Anna Berg has dementia training"). The price: "Anna Berg gives a pregnancy class on Mondays" is refused, as it was before my review.

Changed: `packages/knowledge/src/profile/people.ts` and four new pairs in `packages/knowledge/test/profile/people.test.ts`, all four red with the code of 891960cfb1. **The full run does not cover this change.** Ran on it: `pnpm test packages/knowledge` (26 files, 1,655 passed, the 5 ms cases too), `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each. The step's long test command was not run again.

## Open, not repaired

- **TWS11-S06b-1** (low, needs a decision): a restore to a point before a picture was removed or cleared brings its rows back as shown, but its bytes are gone, and no reading brings them back, because the row still holds their hash. The restore counts it as missing. Found by reading, not run.
- **TWS11-S06b-2** (low, older than this step): when a page's finds fail by an error, its pictures count as dropped by the site. Found by reading.
- Still stored, private: "Anna 070-..." and a name in small letters (both named in the builder's report); a last name that is a trade or a place beside a number ("Anna Hall, 070-..."); illness in Danish and other languages (the lists are English and Swedish); "Som cancersjuk startade Anna butiken"; "Anna Berg lives in Lund at Storgatan 5" (an address without a postal code).
- Refused although harmless, outside `team`: a firm or a town of two unknown words right beside its number ("Johnson Controls: (303) ...", "Palo Alto: (650) ..."). By form they are names of people. 8 of my 76 harmless sentences.
- A person who chooses a picture as the logo in the very moment it is cleared gets a logo readers leave out (`saveProfile` does not take the knowledge lock). `profile.ts` is frozen for this step.

## A. What I tried to break

- **A file deleted while a row shows it:** the job takes only ids that no shown or hidden picture names, and asks again in its change; nothing can show a removed or cleared picture again. Only a restore leads there (S06b-1).
- **Another tenant:** the tenant is always the handle's; object keys are made of it and the row's own id. Read, and shown by the tests with ids in the procedures, in the job's payload and in `object_key`.
- **The job** repeated, cut off, twice at once, beside a new reading: sound. A payload without ids does not become the daily run.
- **Counting:** `file_objects` is written in the picture's own change and ends in the job's. No reader of `file_objects` gives the kind out by its id.
- **A removed picture** stays gone by its hash; the logo, the grant and the feature behave as the brief says.
- **Item 10:** one action deletes rows, and its entry names the greatest version.

## B. The join with main

- **`knowledge/restore.ts`, `knowledge-replay.ts`: right.** Against main's version it adds the question to the log about facts that have no live row. The live row decides where there is one. I found no order of one, two or three restores in which an internal fact comes back public. Known and older: a file made internal while its facts are gone (FINDINGS TWS11-S05a-2, point d).
- **`auditNarrowed`: right.** Every writer that makes or begins a fact internal writes the entry; the ids are in small letters everywhere.
- **`extract.ts`:** the condition is right in both places; see 3.
- **`export-columns.ts`:** the ten columns are the customer's own data; no secret and no staff id.
- **`drops` and `records`: right.** Dropped pictures stay `new` and the next reading asks again; clearing only deletes. `knowledge.images.*` as `never`: right, and the list asks `ai.sends`.

## C. `html.test.ts`

For the work it counts it is stricter than the clock: a part that takes the square of the page may be at most about a ninth of the rest at 2 MiB. For native functions outside strings and arrays it was blind: `Buffer.byteLength` over the whole page every 64 elements stayed green (the old limit of 1,000 ms would just have passed it too, 923 ms). Now five pages of 2 MiB must also take under 5,000 ms each (at most about 600 ms today). That net catches only a gross one: the same scan every 4 elements is red.

## Planted faults

27 planted, each taken out again with the same checksum. All ran before my last changes to `people.ts` (the comma rule and the staff rule) and were not planted again after them.

| Fault | Red |
|---|---|
| 01 repair 1 taken out | pictures: 1 |
| 02 rows say gone although the store failed | pictures: 2 |
| 03 file of a hidden picture goes | pictures: 1 |
| 04 bytes a person removed count as new | brand-pictures: 4 |
| 05 quota not asked for the exact size | brand-pictures: 2 |
| 06 logo a person chose goes with the website | brand-pictures: 1 |
| 07 cleared row keeps its hash | brand-pictures: 1 |
| 08 removing asks for no file to go | pictures: 2 |
| 09 room made before the reading is whole | brand-pictures: 1 |
| 10 link made from `object_key` | none at first; pictures: 1 with the new case |
| 11 no grant; 12 feature `knowledge.core` | knowledge-images: 1 and contract: 1, each |
| 13 `sensitive` only in category `team` | people: 103 |
| 14 deletion names no version | pictures: 1, record-version: 1 |
| **15 staff export reads the bytes by the row's `object_key`** (another tenant's file) | `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the pictures of the website once with their bytes, hidden ones too, none that is gone" |
| 16 restore: log not asked | replay and overlap: 5 |
| 17 restore: live internal facts not read | 12 in the three restore files |
| 18 restore: log also asked about facts that are there | 6 in the same files |
| 19 no entry for a fact that begins internal | narrow: 1 ("over three restores") |
| 20, 21 one of the two guards in `extract.ts` out | none: each covers the other |
| 22 both guards out | none at first; extract-origin: 2 with the new cases |
| 23 html: text joined at each block end | html: 3 |
| 25 html: page copied every 16,384 elements | html: 3 |
| 24 links searched one by one; 26 contacts copied at each link | none, rightly: both are bounded (2,000 links; a limit on contacts) |
| 27 html: native scan every 4 elements | html: 1, the new clock; none before it |

My first form of 21 and 22 was broken SQL and red for that reason; those two were planted again in a right form. With the old `people.ts` and `person-names.ts` put back, all 15 new pairs were red (also before those last changes).

## Ran in the first round, on what became 891960cfb1

- The step's test command: exit 0 in 971 s, 310 files, 9,784 passed, 0 failed.
- `pnpm check:contract`, `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each. The checksum of the diff was the same before and after.
- An earlier start of the step's command was stopped by me to correct repair 2; it counts for nothing.
- 148 sentences of my own through `personalFact` (72 private, 76 harmless), then about 80 more while repairing.

## Not checked

- The full `pnpm verify` (the session ran it, see above), browser suites and KPI runs, as told; `isolation` and `restore` ran only inside the step's command.
- Three restores in every order were reasoned through and are covered by existing cases; I wrote no new run of whole restores.
- The rest of the merge beyond the points of B.

## Read

Whole: the brief, the common file, the builder's report, `MERGE3_REPORT.md`, `HOOK_REVIEW_2.md`; `pictures.ts`, `brand-pictures.ts` (server), `sources.ts`, `jobs.ts`, `person-names.ts`, `restore.ts` with main's version, `knowledge-replay.ts`, `narrow.ts`, `versions.ts`, `storage.ts`, `quota.ts`, `account.ts`; `pictures.test.ts`. In part: `people.ts`, `extract.ts`, `crawl-job.ts`, `profile.ts`, `read.ts`, `html.ts`, `export.ts`, `run.ts`, `work.ts`, the contract and handlers, the tests named above. Every reader of `file_objects` was listed by search; only those that touch this kind were opened.
