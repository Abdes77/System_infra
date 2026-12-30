STATUS: DONE

Independent review of the merge of `origin/main` (29de9b5ee) into track TPO11 (c3167a9aa), staged and not committed, with the unstaged repair.

## Verdict

The merge is right. No code was changed; two briefs were corrected in five places.

## Findings

1. **Only this track's work, nothing of main lost.** Against main the index has 311 added and 5 changed files, none deleted. The five: `.dependency-cruiser.cjs`, `docs/DECISIONS.md`, `packages/ads-wire-linkedin/package.json` (the entry `./restli`), `pnpm-lock.yaml`, `tools/checks/layout.mjs`; each differs by additions of TPO11 only.
   - The ten files of `packages/config` and `packages/server`: the index is main's version. Every line HEAD had added to them stands in main, but for one comment line of `delegation.ts`, which main reworded; no line HEAD had removed came back. Seven of the ten are the files of 9655fb810 byte for byte, and that commit is in main.
   - The same comparison over every other file where main's side won: the only differences are main's own later repairs in `packages/posts` (three linear patterns, `someId` and `removedIsEmpty`).
2. **`docs/DECISIONS.md`.** All 16,428 lines of main are there, in order; 63 lines are added (62 staged, 1 unstaged), all of TPO11, in one section at the end. No conflict marker, no line doubled by the merge. The seven lines of HEAD that are gone came from the merge base, none is TPO11's. Main has six of them with a changed or longer text (S064, S068, OWNER of 7 December, TDSNS15, T21C, T11F plan); T20C-F13 was "open" and is now "repaired by chain F repairs 17".
   - **`autobuild/kpi.json`** is valid and equal to main's; no key of HEAD is missing. HEAD had no value of TPO11: TPO11-K1 is recorded by TPO11S13.
3. **Conflicts of meaning: none in the code.**
   - `packages/ads-wire-linkedin/src/restli.ts` is unchanged in main. The rest of that package changed (money, drafts, state), and nothing of it reaches this track.
   - The shared cases of `@erp/posts` got two optional members of the stage, off by default. The cases for LinkedIn are the same, and the two left out by name still exist. `someId` is not needed: `test/rest/named.ts` turns `p` into a URN.
   - The new check `url-can-parse`: this track calls `URL.canParse` nowhere. Rule 17 of `autobuild/RULES.md` is about screens. `vitest.config.ts` and `pnpm-workspace.yaml` ask nothing of this track.
   - `packages/server/src/posts/wires.ts` still does not exist, so item 5 of TPO11S13 stands.
4. **The briefs beside `tools/posts/live-google.mjs`.** File names, exit codes, imports by path and the plan without `--yes` fit. TPO11S11b needs no change. Corrected:
   - `TPO11S11a.md` (low to medium): it asked for a test of Ctrl-C, but the signature it gave had no way to stop the tool or to name the run's code. It now has `code` and `stop`, as `live-google.mjs` has.
   - `TPO11S11a.md`: "if another track's live tool is there" now names the tool and its test, and says that the brief holds where the two differ.
   - `TPO11S11a.md`: `tieToStop` is exported by `live-google.mjs` and is imported, not written again. It is the only helper there that can be shared; the others are bound to Google's variables or not exported.
   - `TPO11S13.md` (low): "near line 8850" pointed at the wrong place by now (the section is near line 9705). It names the section of TPO12 as the form, which is the nearest one.
   - `TPO11S13.md` (low): `posts -> (none)` stands in the import list already.
5. **`packages/ads-signals/test/source-tokens.ts`.** Same result as before: both count the line ends before the offset, plus one. Old and new were compared on 61,657 inputs (source files of five packages, those under 60,000 characters whole and all of them cut, and 60,000 random mixes of quotes, templates, comments and line ends): no difference in tokens, lines or texts of errors; 46,575 of the inputs end in an error, so those texts were compared as well.

## Left as it is

- `tools/test/count-baseline.json` has no entry for the tests of this track. The comparison lists new tests and does not fail for them.
- Item 7 of TPO11S13 will find `packages/ads-signals/test/source-tokens.ts` outside of what the spec owns; its report has to list it.

## Changed files

`autobuild/steps/TPO11S11a.md`, `autobuild/steps/TPO11S13.md`, this report.

## Commands

- `pnpm test packages/posts-wire-linkedin packages/linkedin-restli packages/ads-wire-linkedin packages/ads-signals packages/posts packages/posts-wire-google`: exit 0, 121 files, 17,524 tests (`packages/linkedin-restli` has no tests of its own).
- `pnpm test tools/checks tools/posts`: exit 0, 21 files, 730 tests.
- `node tools/posts/live-google.mjs` without an argument (sends nothing): it printed its plan.
- Both runs were made before the two briefs were changed. Afterwards `packages/ads-signals` and `test/pure.test.ts` of the wire ran once more: 26 files, 3,677 tests, all passed.
- Not run here: typecheck, lint, check (run by the session) and the full verify.
