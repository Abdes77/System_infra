STATUS: DONE

# TIMPU1S18 · Two claims the saving of test time cost, shown again

Both claims have their case again, and each case was seen red. Of the three cases that failed once, "four slow pages" was red again; its cause was found and repaired.

Three pictures: 1123 to 1320 ms alone; 1402 to 2329 ms with default workers

Production: it shares no process; `readDocument` (`src/read.ts:28`, closed at `:32`) and `drawPage` (`src/pictures/draw.ts:45`, closed at `:58`) open a reader for each call, whose `#open` starts a process (`src/process/parent.ts:431`, `spawn` in `src/process/host.ts:120`) and whose `close` ends it and waits until it is gone (`parent.ts:419-425`), so each later call with `resume` and each drawn page has its own; inside one call a second process goes on only after a page ended the first, with the same document. No code outside the package calls it yet.

Fresh process: `test/fresh.test.ts`, 12 cases. All 9 kinds of clean reading (text, HTML, e-mail, Word, first and second call of a PDF, photo, drawn page, drawn photo) give after a planted document exactly what they give alone (`toEqual` on the whole result, JPEG included), in a process with another id, with all before it gone. The same holds after real documents. In one shared process all 9 differ.

Once red: packages/intake-docs/test/word.test.ts, "is too large with more than 300,000 elements in all parts": 0 of 20 runs red since
Once red: packages/intake-docs/test/pictures.test.ts, "pictures in a PDF > just under maxPixels": 0 of 20 runs red since
Once red: packages/intake-docs/test/hostile.test.ts, "an attack > PDF: four slow pages": 0 of 20 runs red since its repair; before it 0 of 20 alone, but 1 of 20 runs of the whole package

## Done when

**Both claims have their case, and the control of 2 shows that it can fail.** The two test files run together give `Tests 13 passed (13)`. Tries that broke them on purpose, each put back after:

| Try | Result |
|---|---|
| the planting runner of `fresh.test.ts` keeps its process | 4 failed, all four planted cases |
| `processRunner` itself keeps its processes | 5 failed, among them "is read alone" and "reads the same after real ones" |
| 1.6 s more for each of the three pictures in `drawOn` | `DocReadError: time`, 1 failed |

**The commands of the gate note:**

- `timpu1-checks.mjs guard TIMPU1S18`: `nothing out of bounds`, exit 0
- `timpu1-checks.mjs tests TIMPU1S18`: `Test time: 79.2 s of 100 s for 27 files`, exit 0 (with default workers 58.6 s, exit 0). KIMP31 0 wrong, 11 of 11, 1912 of 1912. KIMP32 41 of 41 and 1000 of 1000, 0 exceptions. Memory highest 473 of 512 MB.
- `verify.mjs --only typecheck`, `lint`, `check`: exit 0 each
- `timpu1-checks.mjs report TIMPU1S18`: run after this file was written

The full `pnpm verify` was not run: outside the package only `docs/` and one line of `autobuild/FINDINGS.md` changed.

## 1. The page with three long pictures

- The same three pictures beside each other, `drawPage` with the shipped limits, the same expectations of size, place and colour. The three cases of a page each stay in `pictures.test.ts`.
- **Product:** making a picture smaller is faster (`RawPicture`, `src/pictures/pdf-pictures.ts`). Median of 30 alternating runs each, with the start: 1307 ms before, about 1139 ms after. No pixel changed: the JPEG of the page has the same hash, and 240 made pictures (1, 24 and 32 bits, three kinds of opacity, eight sizes, six scales) came out the same from the old and the new code. That comparison was a script outside the repository, not a test.
- **Place:** first at the end of `pictures.test.ts`, where no other process of that file runs. With default workers that gave 3724 to 4971 ms in nine of ten runs and `time` in the tenth. So it has a file of its own, `test/three-pictures.test.ts`.
- **What that rests on:** the file is small and short, so vitest's order here puts it behind the longest files, and the ten times above were measured so. Started together with one other file it took 3.4 s once. If it ever ran first beside the heaviest files it could come near 5 s again.
- The ten times: alone 1185, 1181, 1204, 1171, 1175, 1123, 1148, 1169, 1320, 1144; with default workers 1625, 1634, 1718, 1553, 1912, 1498, 1402, 1841, 2329, 1919.

## 2. One document cannot change the next

- Planted by a test entry (`test/fresh-tasks.ts`): a function on `Object.prototype`, another `Array.prototype.join`, a `getContext` that makes every canvas a little see-through, a value of a module.
- Real documents through `processRunner()`: a Word file (stand-ins of `officeparser`), a PDF whose font says other letters and one that needs a character map, then a clean PDF and a drawn page.
- A real difference was found this way: in one shared process, a page drawn after a PDF was read comes out in other bytes, because pdf.js looks only once for what it takes for drawing. Production is not touched by it. It is the real control.
- The heads of `exact.test.ts` and `kept-runner.ts` and design 10.1 say it in one sentence each.

## 3. The three cases that failed once

- The review names no exact case for "the Word limits". The case above is my reading. All of `word.test.ts` and all of `limits.test.ts` ran 20 times each without a red one.
- The whole package ran 30 times with default workers (5 were asked): 27 green. The three red runs were the three pictures in their first place, "four slow pages", and a false report of a process left behind.
- **"four slow pages", repaired:** its own limit of 1.5 s a page also counted loading pdf.js, up to 1497 ms beside other files. The limit is the same; pdf.js is loaded before that clock for this one attack (`test/fixtures/loads-pdf.ts`). Opening takes 63 to 333 ms now. It still costs three processes over two calls and ends as `time after page_unread`. Green in the 10 package runs and 20 single runs after it.
- **"just under maxPixels", given more room:** not red, but it took up to 6.0 s with the start beside other files. The two large scans now begin before most other processes of their file: 2.1 to 1.1-1.3 s alone, 2.0 to 3.2 s with default workers.
- **The process left behind, repaired:** `hostile.test.ts` said once that a process still ran. I did not catch the reuse itself. The likely cause is an id given again: a run uses 44,000 ids (threads counted) in about 65 s, and there are 32,768. `isAlive` in `test/watch.ts` now also asks whether the process is a child of this one; a real one left behind still is, so it would still be found.

## Time

This step's two files take 3.5 and 1.2 s on the quick machine, 4.7 s together: **over the 4 s the brief gives**. Some of it comes back through the faster drawing, but I have no before and after on the same machine, so I do not claim that it fits. On a slower state of the same machine the total was 94.2 s, with the two at 5.4 and about 1.5 s. I looked for waste in the other files and in the start of the process and found none that could go without changing what a case proves or files outside this step. `fresh.test.ts` keeps all processor cores busy; making it shorter means fewer pairs.

Deviations:
- `processRunner()` starts the shipped entry only and has no parameter (a rule of TIMPU1S14). So the planted documents go through `childRunner` with a test entry, which is all that `processRunner` calls; the real ones go through `processRunner()` itself.
- The `Once red:` counts are runs of each file alone. `word.test.ts` ran before the last changes of this step, none of which it uses. `pictures.test.ts` and `hostile.test.ts` ran on the final tree, except for one number in a comment.
- Helpers moved out of `pictures.test.ts` unchanged into `test/pixels.ts` and `test/long-pictures.ts`, because two files need them.
- Two repairs beyond the brief: the order of the large scans and `isAlive`.

Skipped: none.

Design gaps: none new. A shared reading process would need more than ending it between tenants: the drawn page above shows that honest documents already change each other in one.

Rule 14: nothing searched and nothing copied; the step has only tests of this package and a loop of its own drawing code. No new dependency.
