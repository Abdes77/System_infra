# Plan review: track TIP1

Three independent critics read the plan of 24 December 2026 (15 steps). The coordinator settled where they differ; each claim was checked against the code before it was applied. All 31 findings are applied, four of them with an addition or a limit.

## Settled where the critics differ

- **Models.** S02, S04 and S07 build on sonnet at medium instead of the outline's opus at high; every review stays opus at high. S01 stays opus.
- **Exception, recorded: S03 and S05 stay on opus at high.** Together they are the guard for everything a pack may never do (amounts, rates, addresses, more than data), and the sections of nine later parts rest on them.
- **KIP1 `wrongReason`** compares the whole expected answer (`issues: [{ path, code }]`); the attempts of S11 have the same shape.
- **S12** stays one step, stands directly after S07 and may rename in `packages/industry-packs/src`, with the test.
- **`main`** is not merged before S14 (corrected in the third round): it is merged once, at the closing (`autobuild/CHAIN.md`, step 6 b). S14 never merges, fetches or stops because `origin/main` moved; it writes `Merge of main: <git merge-base origin/main HEAD>` and tells the chain session that `neutral-words` runs again after the closing merge.
- **One full verify per build step** stays (COORDINATION.md section 7); the sentence in `autobuild/SPEC.md` is corrected. No steps are merged.

## Applied

| Finding | Where | Checked against |
| --- | --- | --- |
| 1 exit handler that writes the reading, 2 `--no-write` | S15; gates of S13, S14 | tried on this Node: `process.exit(0)` after `exitCode = 1` exits 0, with an `exit` handler it exits 1; a promise that never settles reaches the handler too |
| 3 `UNIT_FIELDS`, 4 mutable result types, 5 bundle prints nothing | S01, S07, all bundle checks | design 48, 3.2; `FieldBody.options` in `packages/config/src/contract.ts` is a mutable array |
| 6 `{{` and invisible characters, 7 `Object.hasOwn` and `__proto__`, 8 no time on the clock | S02, S05, S11 | `z.record` of zod 4.6.7 drops an own `__proto__` and answers success |
| 9 neutral fields and `'*'`, 10 `checkedBy`, 11 only `url` is left out, raw walk, `sections/issues.ts` | S03 | parts 49, 55, 57 on `origin/claude/parts-49-53-55-57-design`; `checkPostKind` in part 58 |
| 12 naive second matcher | S04 | |
| 13 addresses anywhere, 14 budget, `before` and `refs` copied too | S05, S11 | |
| 15 `measure`, `measureUnit` | S06 | |
| 16 notes for TIP8 and TIP12 | S07 | `unknown_option` in `packages/formula/src/check/resolve.ts` |
| 17 no comparison of the JSON form | S08 | |
| 18 protected source, 19 wide chassis pattern, 20 fact ids, sources opened, item TIP1-2 | S09, S10, S14 | |
| 21 `demo` with a record of texts, `defineProperty`, `measureUnit` | S11 | |
| 22 locales and dictionaries, 23 areas and floor, 24 counts, 25 selftest 60 s | S12, S13 | `packages/i18n/locales/en.json` has no hit today; `packages/intake/dictionaries/sv.json:347` has one; about 2,340 files are read |
| 26 table of changes with a least number per pack | S13 | |
| 27 one second full run at most, findings `TIP1-F<step>-<n>`, 28 a log per step, 29 one test run per gate | all | COORDINATION.md: a test that fails now and then is a finding, never a retry until green |
| 30 `pnpm lint`, `pnpm check`, floor 79,000 tests, 31 the sentence on the apps | S14 | 79,653 tests passed at the last recorded full run (`docs/BUILD_REPORT.md`) |

## Applied with an addition or a limit

- **10.** The codes of a pack are a closed list, so a foreign code of `checkedBy` becomes `format` and stands in a new optional member `PackIssue.detail`; without it the reason would be lost.
- **11.** In the walk over a raw value (after a failed parse) an object that `outsideLink` itself accepts counts as accepted; else a good link beside a fault would be reported as an address.
- **13.** Values that have the closed form the format gives them (keys, ids, patterns, roles) are not looked at: a role such as `crm.sales` has the form of a host name and every role set would be refused.
- **28.** The report line `Verify: exit 0` stays beside the log, because COORDINATION.md section 7 asks for it. `.tmp` is not in git: if the machine is replaced between build and review, the log is gone and the full verify has to be run again.

## Not applied

Nothing. Found while checking: `packages/db/online` holds `.ts` files and no `.sql`; the plan had said `.sql`, and with finding 23 the check would have failed there. S12 reads both.

## Warnings of `validate`

- TIP1S02, S03, S04, S05, S06, S07, S08, S11, S12, S13 (one warning each): `package.json`, `tsconfig.json` and `test/imports.test.ts` of the package do not exist yet; S01 makes them and no later step may change them.
- TIP1S15: the package as a whole does not exist yet and this step may not touch it.
- TIP1S09: `src` and `test/shipped.test.ts` are made by S01 to S08; a step that writes a pack may not change them.
- TIP1S10: the same, and `packs/vehicles.json`, which S09 makes.
- No step of kind `harden`: S11 (forty attempts), the random inputs of S05 and KIP1 are that work; the package has no server, session or stored data to harden.

## Second round

Two independent readers read the corrected briefs of S02 to S07, S11 to S13 and S15 against the code (9 and 12 findings). All 21 are applied; S01 and S02 are unchanged.

| Finding | Where |
| --- | --- |
| A1 the gate of S12 fails when `neutral-words` is not in `tools/checks/index.json` before `selftest` | S12, new check in `plan.json` |
| A2 the exit handler stands before the first import, never hides a later crash, writes nothing with `--no-write` | S15 |
| A3 "linear" is proven by the characters read, not by the number of calls | S03 |
| A4 nested placeholders; the property is judged from the uses of the input | S03 |
| A5 `track` stays the track that made a figure (`TIP8-KIP4`, `TIP11-KIP13`) | S15 |
| A6 a hit in a path has line 0; a number too low prints every place | S12, S13 |
| A7 the edge of a word is anything but a letter or digit of any script; an escape counts as a space | S12 |
| A8 what a throw means for a broken and for a good pack | S13 |
| A9 an optional `detail` is not compared | S13 |
| B1 `publicFields` takes only fields on `unit`; `RESERVED_PREFIXES` | S05 |
| B2 the rule of `looksLikeAddress`, its exceptions and its cases | S03 |
| B3 a form for roles, `on` and keys of role sets; a value without its form is looked at for addresses | S05, S11 |
| B4 `PACK_LIMITS.pathName` and `.issues` | S05 |
| B5 `format` at `@before` and `@refs`; a broken new pack never makes the check throw | S05, S06 |
| B6 `outsideLink`: printable ASCII, no `#`, no `xn--`, broken percent signs | S03, S11 |
| B7 three facts of zod 4.6.7 | S03 |
| B8 `entryHeadSchema` | S07 |
| B9 control characters and direction marks in every text; what `duplicate` compares | S05, S03 (`hasControlSign`) |
| B10 `removed_option` has one path and is not said beside `type_changed` | S06 |
| B11 `prepares` in the attempts | S11 |
| B12 `RegExp(` in the grep and in the shared paragraph | S03 to S14; the gates of S03 to S08 (they read all of `src`, the words too) |

Added while applying, because the findings need it or the working tree of S01 shows it:

- **B1.** A key with the pack's prefix that the class does not list is `not_defined` alone, so that the whole answer is fixed.
- **B2.** A dotted name counts anywhere in a word, as in the reader's trial. So `$t(words:unit.one)` in a word gives two codes (S05 and S11 say so).
- **B4.** `sectionIssues` (S03) makes paths too; S05 changes it to cut names and stop, else the same attack works inside a section.
- **B5.** Unreadable `options` of a field in `before` count as not comparable, else a removed option would pass.
- **B11.** S11 names more than 40 things and asks for exactly 40 entries: one attempt may hold two changes of the same kind.
- **`test/lists.test.ts`** of S01 compares `PACK_LIMITS` literally, counts the exported lists and asks that their entries are frozen. Compared with the committed S01: it does. S03, S05 and S08 export lists, so each now owns that part of the file, and `PACKS` freezes its files. S02 has to change it too, without its brief saying so; the file is not protected there.
- **S02 was issued before the corrections and is built from its committed brief.** What A3, A4 and B9 ask of the words is the first part of S03, which now depends on S02. S03 is therefore over 140 lines (a warning of `validate`): the added part is small and mostly a check of what S02 built.

## Third round

A third reader read the briefs of S04, S08, S09, S10 and S14 (10 findings, all applied); the planner read the sources of the facts (`curl`, 25 December 2026). S01 and S02 are unchanged.

| Finding | Where |
| --- | --- |
| 1 a check digit is law in the United States **and** in the European Union (Regulation (EU) 2021/535, annex II, part 2, categories M, N and O, from 6 July 2022 and 7 July 2026); the old sentence "only in North America" was wrong | S09 `VEH-2`, `For TIP9:`; its gate asks for that line |
| 2 `main` is merged at the closing, not before S14 | S14 and its gate, `autobuild/SPEC.md` row S14, the line on `main` above |
| 3 a literal is one upper-case letter of any script or a digit; ranges stay `A-Z` and `0-9` | S04 (labels 7, 20, 12), S09 `veh_registration` |
| 4 `bt_hull` has `check` null: no source read names a check digit; `CHECK_NAMES` keeps both names | S10, `For TIP9:` |
| 5, 6 the rows with address, place and day stand in the briefs; `curl` instead of the web-fetch tool; what no source proves goes under `Not confirmed:` | S09, S10; S14 (item TIP1-2) |
| 7 no test asserts that the list of packs is empty or has a fixed length | S08 |
| 8 rows KIP1 and KIP2 in the KPI table of `docs/ARCHITECTURE.md`, section 17 | S14 and its gate |
| 9 the words of `services` for `seller`, `buyer`, `branch` | S10 |
| 10 a full verify takes 20 to 60 minutes; the known cause of a red in a test on ids (`id.test.ts`, year 2103) | S03 to S15 |

- **3 and S11, S04's bound.** `(a+)+$` is still refused (`(`, `+`, lower case), so S11 is unchanged. The bound stays: at most 100 items of at most 64 places, read by code points.
- **2, the gate** asks that the commit named is an ancestor of both `HEAD` and `origin/main`, and not that it equals the merge base at the time of the gate: `main` may take in work this branch rests on meanwhile, which moves the merge base.
- **3, `veh_registration`** is `^[A-ZÅÄÖÜÆØ0-9]{2,10}$`: Å, Ä, Ö have a source (`VEH-4`), the other letters and the 10 are a choice the brief calls so.
- **S01 and S02** keep "20 to 30 minutes": S01 is closed and S02 was issued.

## Fourth round

An independent reader ran the built words of S02 (commit a678d6452) and found seven points and one for S05, each shown by a run; all are applied. S03 would have passed 170 lines, so "Finish of the words" is a step of its own, **TIP1S16** (needs S02, directly before S03, built on opus at high; S05 needs it), and S03 is again without it.

| Finding | Where |
| --- | --- |
| 1 a form whose form with a capital passes 40 characters is `long` | S16 `finish long:`; S05 `form:` |
| 2 a lone surrogate is `format`, by `hasControlSign` | S16 `finish control:`; S05 `form:` (name, label, `ai.about` too) |
| 3 a form that shows nothing is `empty` | S16 `finish empty:`; S05 `form:` |
| 4 capitals: the language only for tr, az, lt; Georgian, Dutch `ij`, digraph letters | S16 `finish capital:` |
| 5 `wordsIn` lists `$t(` + white space + `words:` as not known; the search stays linear | S16 `finish space:`, `finish linear:` |
| 6 `defineSection` keeps a frozen deep copy of the neutral value | S03 `frozen neutral:` |
| 7 language tags without case, one part dropped at a time; new DECISIONS lines | S16 `finish language:` |
| S05 asks `wordFormFault` only with a string | S05 `form:` |

- **7, the order.** "Then the pack's English, then the neutral word" is read for languages without neutral words. The neutral word of the asked language still comes before the pack's English, as Q48.102, the brief of S02 and its test have it; else a Swedish workspace would get English words from a pack that gives a word only in English.
- **3 changes two answers of S02**: white space alone was `format` and `$` alone was good; both are `empty` now. S16 names the two lines of the test.
- The rules were tried on a scratch copy of the built code (every case named in S16 for forms, capitals, tags and white space gave the answer the brief names).

## Fifth round

An independent reader looked for places in S16, S03 and S05 where the brief does not decide the answer (10 findings, 6 must and 4 should; S16 was sound). All ten are applied, normally with the reader's text.

| Finding | Where |
| --- | --- |
| 1 at which path an issue stands | S05 "Where an issue stands" (`where:`); S11, S13 |
| 2 what counts as defined when a field is gone or renamed | S05, row `not_defined`; S13 |
| 3 stage 1: every value JSON cannot hold, the 65th level, an unreadable object inside the pack, the first 100, when `before` and `refs` are read | S05 stage 1 (`plain:`) |
| 4 one form of a path: `memberPath` and `joinPath` in `src/path.ts`, made by S03, the cut of long names by S05 | S03 (`path:`, new gate check), S05, S06, S08, S11, S13 |
| 5 one value, one judgement | S05 (`once:`); S11, S13 |
| 6 codes of `suppliers` and the helpers | S03 (`own code:`) |
| 7 limits of texts by code points, white space alone, which line breaks are allowed, `unitOf` only for `number` | S05, row `format` |
| 8 after 1,000 pairs: which stay is not promised, the number and twice the same answer are | S05 |
| 9 a well-formed `ModuleRef`, `languages`, the types of `checkPackWith`, the first module with the type | S05 |
| 10 a gate check that compares whole answers | `plan.json`, S05 |

- **Added to 10**: a case with five faults at once and one with `check: null` (good). The check was run on a stub (exit 0), on a stub with one wrong path (exit 1) and on the repository as it is (exit 1).
- **Added to 2**: with `unit` null the lists of classes and identifiers are empty; `main` and `required` are not compared with a list of the class that is no list of texts.
- **S11 and S13 write their expected answers from the rules, not from what the check prints.** Where the check answers otherwise, that is a fault of an earlier step.
- **S05 stays one step**, now over 140 lines; what the new text says once was taken out of the table and the stages. S03 is over 140 lines too, by the two new bullets.

## Sixth round

The briefs and gates of the ten open steps were compared with the built code (S01, S02, S15, S16, S04, S03), the report of S03, the TIP1 lines of `docs/DECISIONS.md` and `origin/main` 0f415bde3. The order stays S05, S06, S07 (TIP8 needs them), then S12.

| Change | Where |
| --- | --- |
| what S03 has is named and used, not written twice: `looksLikeAddress` is the rule; `sectionIssues`, `translated`, `addressIssues`, `once`, `refuse`, `laterTwins`, `LANGUAGE_TAG`, `linkName`; S05 may touch `helpers.ts` and `issues.ts` for that | S05 |
| what the walk for addresses leaves out: the good `url` also of a link refused for another fault; a link in an unknown section and a role below an unknown member are looked at | S05, S11 |
| all codes a section can give; `wordFormFault` throws for `42`, null and `['a']`, not for `[]` | S05 |
| two issues that differ only in `detail` both stay, as the review of S03 repaired `once` (ae097dfff); the brief had kept only the first; the order ends with `detail`, the limit counts issues | S05 |
| the number of exported frozen lists: 17 today, 18 after S05, 19 after S08 | S05, S08 |
| `demo` beside `SECTIONS`, because the sample holds `suppliers`; `schemaRules` of it is `[]` (`list:` 6 instead of 5); which identifier in a path a link refuses; addresses in `grants`, `roles`, `features` | S11 and its gate |
| texts of a pack that would read as an address (`max.vikt`, `Org.nr:556677`); Å as one sign in a pattern; the form of `bt_engine_number` | S09, S10 |
| what reads as an address in the broken packs is asked of `looksLikeAddress`, never of `checkPack` | S13 |
| `post_kinds` instead of `postKinds`, and who writes `pack.<pack>.` in front; the helpers and the known gaps in the documents; the form of a section's key in HOWTO | S14 |
| the known cause of a red (`id.test.ts`, year 2103) is repaired in `main`: it excuses nothing any more | S05 to S14 |
| the table of today's words searched again: new `packages/ads-text/src/rules/words.en.json` (dealer 6, car 1), a number behind each word, 15 files; the search showed no slip | S12 |
| about 2,660 files instead of 2,340, 1,200,000 tokens, 219 fixtures; the floor of 2,000 files stays | S12, S13 |
| `main` is merged before S05 and once more at the closing; a heading `### Part 48` in `docs/HUMAN_TODO.md` beside those of parts 50 and 54 | S14 |
| the least number of tests of the full verify: 114,000 instead of 79,000 (114,209 passed in the last full run on `main` that `docs/BUILD_REPORT.md` records, track TS6C) | gate of S14 |
| five packages that come with `main` are protected: `ads`, `ads-text`, `ads-wire-google`, `ads-wire-microsoft`, `intake-docs` | `plan.json`, S05 to S13 |

- **Run**: small probes of addresses, links, forms, paths, patterns and section codes on a copy of the package; the search for S12 with a trial reader, so S12 counts again with its own; `validate` on a scratch clone with `main` merged: no error; `sh -n` on all 180 commands. The three gates of S14 that read commits were run on that clone: they pass after the merge and fail with a removed line or 113,000 tests.
- **Not run**: the other gates (vitest, verify, the browser suite). The self-test of the checks took about 21 s on the clone; 218 of 219 fixtures answered as they should, `settings-docs/stale` could not start there because the clone has no links between packages.
- **No difference between this branch and `main`** in `tools/checks/index.json`, `selftest.mjs`, `lib.mjs`, `no-crm-code.mjs`, `packages/config/src/format`, `packages/formula/src/parse`, `packages/country-packs/src`. `packages/posts` does not exist there.
- **The merge conflicts in two files**, `.dependency-cruiser.cjs` (three places) and `docs/DECISIONS.md`: in both, both sides stay.
- **Left as it is**: `autobuild/SPEC.md` still writes `postKinds`; the briefs hold.

## Order

- 25 December 2026, 04:15 UTC: TIP1S04 stands before TIP1S03. It needs only TIP1S01 and is small, and the account was about to stop. No need, brief or check changed.

## Seventh round

TIP1S06, TIP1S07, TIP1S12, TIP1S08, TIP1S09, TIP1S10 and TIP1S11 were built once on trial from their briefs alone; what had to be guessed is now said.

| Change | Where |
| --- | --- |
| broken single values and broken entries of the new pack; a key that moved to another old field; members the table does not name; the two random tests, which were false as described | S06 |
| three modules more (`agreements`, `campaigns`, `market`), and `module_needs_consent` for the one only a person's consent installs: needs of parts 52 and 56, in `main` since 25 December 2026 | S06, S08, `autobuild/SPEC.md` |
| `pathOf` writes the paths, because `memberPath` does not cut long names; a name that shows nothing is refused: an independent reading of TIP1S05 with 488 cases, 485 as the brief says, the other three no wrong answer of today's `checkPack` | S06, S08 |
| which ten indexed fields; what a module's `class` must be; the platform's 100 formulas for one type, tested and handed to TIP8; the code `invalid_formula` that TIP8 sees | S07 |
| camelCase in strings and keys is cut too; å, ä, ö in identifiers; which of two entries is said; three exemptions that are not needed; `\uXXXX` | S12 |
| what "answers" means for a word; a loop that a broken pack cannot take down; the name of a pack in the message; a proxy that cannot be copied; order; `detail` | S08 |
| the tests ask for the content itself (an almost empty pack passed all of them); `description` and `ai`; `forbidden` empty by D20; which words `services` gives; the open parts of `boats` | S09, S10 |
| who imports the JSON and the sample (the import test refused the old layout); `kind` in the file; copies of the values; the list read with a schema | S11 |
| which check each broken pack goes through (`checkPack` itself could stay unmeasured); a gate that tries two false checks, because an empty KIP1 passed; a fourth pack does not stop the figure; how KIP2 reads the output | S13 and its gate |
| three statements the code contradicts (`post_kinds`, "Add a word", "Add a pack"); a gate on the content of the documents, because empty sections passed; item TIP1-2 always; a commit in `autobuild/` alone does not ask for another full verify | S14 and its gates |
| `VINs`, digits, NFC, what stands between the words of a phrase, a broken allow file, and the known limits by name: found while writing 304 hostile cases | S12 |
| two cases near their time limit, measured by TIP8: a shortcut in `looksLikeAddress` and `tooLong` (same answers for 1,500,000 random texts, the sample 30 to 45 % faster) and smaller cases | S08 |
| 100 fields need two classes; a closed first module; how deep the answers are frozen; when the copy is made; long paths in the message: found while writing 230 hostile cases for the two steps | S07, S08 |

- **Run**: trial code of the nine steps; 46 attempts of all 13 kinds against the check as it stood at 09:46 UTC, every whole answer as the rules say; S12's gives the numbers of the table on all 15 files; S06 and S07 with the platform's parser, `stackIssues`, `tsc` and the browser bundle.
- **Not run**: `checkPack` as a whole, which TIP1S05 was building at the time.
