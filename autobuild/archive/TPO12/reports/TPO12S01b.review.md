# Review of TPO12S01b

Two small gaps found and closed. The two members and the way they are wired were right.

## Found and changed

1. **Medium: "exactly this" was not asked.** With `removedIsEmpty`, a wire that takes any readable JSON of status 200 as a done removal passed every case: `null`, `[]`, `{"done":false}`. `NEARLY_EMPTY` in `packages/posts/src/stand-in/sending.ts` now holds these three as well, and `removed.test.ts` has a test for each. TPO12S05 already asks the same of Google's wire ("An object with members, an empty body, HTML, a list or a text is `unclear`"). The step's line in `docs/DECISIONS.md` names them.
2. **Low: no test noticed when `NEARLY_EMPTY` was asked of every wire.** That would refuse a wire without the member whose network documents a 204 for a removal, which passes today. New test: "asks a wire without the member no more than before: a documented 204 may mean removed".

## Tried

Each change was made alone, with `removed.test.ts` and `beside.test.ts` run on it, and then restored (compared byte for byte). All red tests are in `removed.test.ts`; one is named for each change.

| Change in the code | Red tests | One of them |
| --- | --- | --- |
| `{}` believed at every reader once the member is set | 13 | passes every case with it, under the same names |
| `{}` believed after a removal without the member | 5 | fails without the member |
| any 200 counts as the documented answer | 3 | passes every case with it, under the same names |
| `{}` of any status counts | 3 | passes every case with it, under the same names |
| `{}` need not be read as done | 1 | has to be read as done once the stage says so |
| no failure for a wire without `remove` | 1 | cannot be said of a wire that removes nothing |
| `NEARLY_EMPTY` not asked | 6 | is all that is believed: not a 204 |
| `NEARLY_EMPTY` asked of every wire | 0, now 1 | asks a wire without the member no more than before |
| `'p'` kept at edit, remove, list, figures (four changes) | 1 each | a wire that checks its ids: at that place |
| each of the six answers of `NEARLY_EMPTY` taken out (six changes) | 1 each | is all that is believed: not that answer |

- Case names before and after: the source of `24257fce8` beside the present one, all seven pretended networks in all their forms, no member set: 916 cases each, same names in the same order, every one passes in both.
- No line of the diff is without use for the two members. `NEARLY_EMPTY` is more than the brief's text names, but its "exactly this" and its review ("half a body, a 204") need it, and it only makes the member stricter.
- No second copy of something the package has. No existing test, none of the paths closed to the builder and no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) is changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Not changed

- `fields.write` is also answered by `errorOf(r, sent)`, and `sayNothing` does not ask it, before this step or after. So a wire that takes `{}` as done there is not caught by this case. Asking it would change the cases of other wires, which this step may not do; it belongs to chain E (TPO9).

## Commands, after the changes

- `pnpm test packages/posts`: 20 files, 3415 tests passed.
- `node autobuild/steps/tpo12-checks.mjs verified TPO12S01`: ok. The builder's report has it red, because the session's verify had not ended then; it has now, with exit 0.
- `node autobuild/steps/tpo12-checks.mjs contract`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`: the brief and section 5 of the common file leave it to the session. The session's run on the build commit does not hold this review's changes; the run of the next step covers them.

Read: the brief, sections 4 and 5 of `TPO12-COMMON.md`, the diff, `contract-beside.ts` (up to the comment cases), parts of `sending.ts`, `wire.ts` and `stand-in/wire.ts`, the start of `sample.ts`, and the lines on `{}` in the briefs TPO12S02 to TPO12S07 and in `docs/research/posting-google.md`.
