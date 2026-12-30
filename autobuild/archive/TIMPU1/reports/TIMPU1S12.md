STATUS: DONE

# TIMPU1S12 · Harden: an independent look, as the sender of a hostile document

Hidden text got through in many ways that no earlier test had, and a reading process that was taken over could hurt its caller in two ways. Both are repaired. What no reader here can tell is a written limit. This step did not run the full `pnpm verify`: nothing outside `packages/intake-docs` and `docs/` changed.

## Done when

### 1. The attacks

Attacks listed before any report: 179

147 made documents, 20 calls of the runtime, 12 others. "Got through" means before the repairs: I ran the same documents again on a copy of the package as it was. A few are controls, whose text is seen and must stay.

**Stop or slow the process**

| Tried | Result |
| --- | --- |
| 46 long inputs of 9 kB to 10.7 MB. Text (8): spaces, commas, digits with commas, quotes, pipes, blocks of one column, prices, blank lines. HTML (18): style with colons, brackets, long values, backgrounds; classes, deep `div`, formatting elements ended out of order, formatting elements opened again, spans, rows, escapes, CSS comments, addresses, at-rules, braces, entities, attributes, names of tables. E-mail (10): headers, folds, coded words, addresses, names, RFC 2231, spaces, quoted-printable, boundaries, flowed. Word (10): chain of styles, fields, attributes, namespaces, merged cells, long text, spaces, three embedded files | 45 end in under 2.5 s. One got through: 900 open `<i>` around 20,000 `<div>` took 5.1 s and ended as `time`; now `too_large` in 0.5 s |
| Taken-over child: one text of its own frame named by many lines | Got through: 4.5 GB accepted by the caller; now `corrupt` in 0.1 s |
| Taken-over child: a page the document has not, a box outside of its page, a long `detail` | Got through; now `corrupt`, and `detail` is cut |
| Taken-over child: starts a process that keeps the pipes open (tried with `--allow-child-process`; stands for native code) | Got through: the call never came back; now `time` in 3.1 s |
| Taken-over child: floods of standard error, of small frames, of notices | End as `time`, `time` and `unpacked_too_large` in at most 5.2 s. The caller's event loop was held at most 32 ms, its memory grew by at most 59 MB, no process was left |
| JPEG decoded in the caller: 12 megapixels in 90 passes; 20 MB of filling in its header | 417 ms and 153 ms: no finding |
| A forged `resume` in 8 forms | `corrupt` each time |
| 40 readings at once | All read. The event loop was held for 584 ms; their number is the caller's to limit (written limit) |

**Fetch, run, open, write**

| Tried | Result |
| --- | --- |
| In the child, under the runner's flags: trace events, report, heap snapshot, WASI, inspector, `chdir`, `loadEnvFile`, reading `/proc`, `symlink`, `fchmod` | Refused by the runtime |
| `process.dlopen` of a system library | The library is found and does not register: native code stays open, as D14 says |
| Compile cache, its flush, coverage, processor profile, snapshot near the memory limit, report on a fatal error, exit callback, `setuid`, environment for the loader | Can be called; nothing was written, also not at the end of its memory |
| Names of attachments as paths (`../../etc/passwd`, `/abs/x`, `..`, and four more) | Only the last part is given, or `attachment_1` |
| Exports by which a caller could read without a process | None: the entries are `.`, `./testing` and `./process`; `src/core.ts` is reached by no entry |

**Hidden text in, seen text out**: 101 documents

| Tried | Result |
| --- | --- |
| Signs without a shape (tags, signs of a form, no width, direction) in text, HTML (2), subject, attachment name, Word, and a cell | 7 of 7 got through; now taken out |
| HTML, repaired: `text-indent`, off to the left and top, `clip`, `clip-path`, `scale(0)`, `scaleX`, `-webkit-text-fill-color`, `content-visibility`, `filter`, `hwb`, `color()`, `oklch`, `lab`, `calc()`, `zoom`, far margin, `*`, `@supports`, `@layer`, two conditions of `@media`, `popover`, white gradient | 24 of 24 got through; now hidden and counted |
| HTML, hidden before too: `!important`, a rule after `<meta>`, the class for screen readers, white table, black on black, width 0, `hidden="until-found"`; text in a drawing (`pictures_skipped`) | 8 held |
| HTML, still given: `mso-hide`, `var()`, `color-mix()`, `p.a`, `<details>`, `<option>`, a collapsed `<col>` | 7 written limits |
| HTML, lost without a notice: value of a field, a shadow root | 2 written limits |
| HTML controls: line height 0, `aria-hidden`, `marquee`, `textarea`, `inert`, `slot` | 6 stay |
| Word, repaired: letters filled with nothing, white or glass; white theme colour; letters at 1 % width; exact line; exact row | 7 of 7 got through; now hidden and counted |
| Word, other: `vanish` | held |
| Word, still given: raised far, pushed together, `#FFFFFF`, order turned by `w:bdo`, frame and indent off the page | 6 written limits |
| Word controls: `specVanish` alone, `webHidden`, ruby | 3 stay |
| E-mail: preview text; plain body unlike the HTML body | first held; the second is a design gap |
| PDF, repaired: three clips that show nothing, white and empty pattern, white shading, same grey, same black, same picture, box painted over, tags in `ToUnicode` | 11 of 11 got through; now left out |
| PDF, held: separation colour, Lab, layers (3), hidden note, clear outline, width 0, multiply, soft mask, `ActualText`, direction signs in `ToUnicode` | 12 held |
| PDF: `ToUnicode` that says other letters; two texts over each other | 2 written limits |
| PDF controls: plain, shown note, blend mode "Screen" | 3 stay (I first took "Screen" for a finding; it is seen) |

After the list I tried 47 more forms of CSS and 14 long values of them, four PDFs with up to 60,000 shapes (at most 2.7 s), a flood of single bytes, and one process that reads many kinds of document. They gave two corrections of my own repairs (a text turned round by `scaleX(-1)` stays, `hwb()` with a hue is read) and L3 below.

### 2. The findings

**High, all repaired** (cases in `test/harden.test.ts` unless named)

- H1, a whole message in signs nobody sees, in cells, lines, names of columns, subject and attachment names. "signs that show nothing" (4 cases).
- H2, text hidden in HTML by 31 styles and rules. "is left out and counted: HTML: ..." and "HTML rule: ...", "HTML: a closed popover".
- H3, text hidden in Word in 9 ways. "is left out and counted: Word: ...", "is left out with a row of a table that has no height".
- H4, text hidden in a PDF by a clip, a pattern, its background or a box over it. "is left out and counted: PDF: ..." (7), and `pdf-runs.test.ts` "is judged by how a pattern is drawn: grey 1".
- H5, 4.5 GB in the caller from a taken-over child. `parent.test.ts` "a wrong answer ends the process: a long text that stands in two places".
- H6, a call that never comes back. "the end of a process is told although another one holds its output".

**Medium, all repaired**

- M1, forged pages and boxes. `parent.test.ts`, five cases "a line of a page there is not" to "a box from right to left".
- M2, seconds of work in HTML. "a thousand open letters around many blocks are too many, not seconds of work".
- M3, seen text was left out: white letters filled with black, a blue theme colour, letters cut out of a gradient, `-webkit-text-fill-color` over white. "is not what is seen: ..." (4 of those cases failed before).

**Low, all repaired**

- L1, a `detail` of any length in a notice. `parent.test.ts` "a notice says no more than 200 characters, whatever the process sent".
- L2, U+FEFF inside of a word became a space in HTML and in a subject. In "are in no cell and no name of a column ..." and "are in no line, subject or name of an attachment".
- L3, `officeparser` leaves stand-ins for `DOMMatrix` and `ImageData` in the process; a PDF read afterwards in the same process lost text in a pattern. The package reads one document in a process, so no caller met it. "is not what is seen: PDF: a gradient of black", which failed until the repair because Word files are read before it.

Shown to fail before: the new and changed test files on a copy of the old `src` (with an empty stand-in for the new `signs.ts`) gave `67 failed | 296 passed (363)`, and the case of L1 failed too when run there. L3 failed in the new test file before its repair. The other cases "is not what is seen" passed before as well: they guard against hiding too much.

Open: 0 high, 0 medium

This counts limits as closed because they are written down, not because they are harmless. The two that matter most are under "Design gaps".

### 3. The KPI lines (from `timpu1-checks.mjs tests TIMPU1S12`)

KIMP31: 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places lead to the value

KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2455 ms; peak 397 MB; host held at most 12 ms

KIMP32 damaged: 1000 of 1000 damaged files end as expected; 0 exceptions; slowest page read 458 ms; peak 240 MB; host held at most 36 ms

### 4. The gate

- `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S12`: exit 0, `nothing out of bounds`
- `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S12`: exit 0, `Test time: 72.4 s of 100 s for 23 files`; the new file takes 1.4 s
- `node tools/verify.mjs --only typecheck`: exit 0 (partly from its cache; `npx tsc --noEmit -p packages/intake-docs` run beside it: exit 0)
- `node tools/verify.mjs --only lint`: exit 0
- `node tools/verify.mjs --only check`: exit 0
- `node autobuild/steps/timpu1-checks.mjs report TIMPU1S12`: run last

Also looked at: the import rules are as TIMPU1S01 asks (no workspace package may import this one, and it imports none). `THIRD_PARTY.md` has the rows of the copied code (`html-colors.ts`, `pdf/glyphs.ts`, two font files); both source files keep their notice. No row was missing, and nothing was copied in this step.

Design gaps:

- **D8 accepts combined selectors as not detected.** `<style>p.a{display:none}</style>` still hides a text from a person and gives it to the model. It is the easiest way left for a sender. Closing it needs selector matching with the elements around, more than a few lines.
- **A PDF font can draw other letters than its text says** (`ToUnicode`). A page that shows "Total 10" can be read as another text. Only a comparison with the drawn page finds it, for example by the model that sees the picture.
- **Q40.406 reads the plain body of an e-mail.** A person whose mail program shows the HTML body sees another text when the two differ, and nothing says so.
- D8 still names text covered by a drawn shape as a limit; that is now detected.
- Design 10.1 has no notice for what is dropped but was seen: values of form fields, text from `content` in a style, `srcdoc`.

Deviations:

- Three tests held a wrong expectation and were corrected. `text.test.ts` and `word.test.ts` expected signs without a shape in the text (`a\fb`, soft hyphen, U+202E, `c`; `a b` with U+200B). `pdf-runs.test.ts` expected white text on white paper, drawn with a pattern, as visible; it now has a black pattern that is kept and a white one that is not.
- The list has "links of a Word file to outside" and "a picture's address given to the canvas" as well. I did not try them, and they are not in the 179.
- To end a process of my own I once ran `pkill -f 'sleep 20'`. It goes by name, so it could have ended a `sleep 20` of another program on this machine. I saw no sign of that and did not check at the time. I did not do it again.

Rule 14: the only generic piece is the brightness of `lab()`, `lch()` and `hwb()` colours, about 40 lines from the formulas of CSS Color 4. Of the installed packages `color-convert` 2 is only there for other tools and does not know the `ok` kinds; I did not search the registry for so few lines.

`autobuild/state.json` was already changed when I began; that change is not mine.

Skipped: none.
