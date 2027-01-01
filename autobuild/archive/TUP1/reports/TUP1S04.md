STATUS: DONE

The two proofs are written and green, on their own seed and on three others each. They found no mistake in `packages/config/src/personal/`: its sources equal HEAD, so there is no new fixed case.

New: `personal-gen.ts`, `personal-never-widens.test.ts`, `personal-follows.test.ts`; added to: `personal-support.ts` (all in `packages/config/test/`), and three lines in `docs/DECISIONS.md`.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-never-widens.test.ts 'never wider=6'`: `tup1 cases: 6 cases of packages/config/test/personal-never-widens.test.ts passed; never wider=6`
- `node autobuild/steps/tup1-checks.mjs cases packages/config/test/personal-follows.test.ts 'follows=5'`: `tup1 cases: 5 cases of packages/config/test/personal-follows.test.ts passed; follows=5`
- `pnpm test` with the four files of the brief (personal-lists, personal-apply, personal-ops of config; personal-lists of blocks), run in one command together with the two proofs: `Test Files 6 passed (6)`, `Tests 114 passed (114)`, 55 s, with lint running beside it
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 120.3 s`
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 39.7 s`
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 122.4 s`
- `node autobuild/steps/tup1-checks.mjs surface TUP1S04`: `tup1 surface: 6 path(s) changed by TUP1S04, none it must not touch; no test loosened, no new environment read` (run before this report was written)
- The four labels are below. `pnpm verify` was not run, as the brief says.

Rule 14: nothing generic is implemented, so no package was searched for. Reused: `Rng`, `hashOf`, `copy`, `deepFreeze`, `canon` of `packages/config/test/gen.ts`, the block registry with `registerStandardBlocks` of `packages/blocks`, and the real `resolveConfig`.

Interfaces kept: no exported function of `packages/config/src` changed. The titles are `never wider 1` to `6` and `follows 1` to `5`; 10,000 cases and 5,000 pairs, all through the real `resolveConfig` (the brief asks for 2,000 and 1,000), and the number is asserted.

Seeds: never wider 0x4701 (18177), follows 0x4709 (18185); a case is made from `hashOf('<seed>:<number>')` alone. By an edit taken back, also 0x5101, 0x5102, 0x5103 (never wider) and 0x6201, 0x6202, 0x6203 (follows): all green, no count lowered. The counts are in the table below.

Oracle: `readBase`, `ownIn`, `neededIn` and `mustShow` of `personal-support.ts` walk the menu and the pages by themselves, written from section 5 of the design; they call nothing of lists.ts, places.ts, apply.ts, ops.ts or stay.ts. Only `draw` there calls the judged code, to get what is judged. The rules compare the two readings as properties.

## What the cases reached

Each count is the number of cases or pairs. "Other seeds" is the lowest of the three. The follows column of the own seed comes from the interrupted build; that generator and those rules have not changed since.

| never wider | Own seed | Other seeds | Asserted at least |
| --- | --- | --- | --- |
| layer made by operations; for another app; hostile | 3,109; 3,152; 3,333 | 3,062; 3,142; 3,333 | 2,500 each |
| an own field drawn | 6,288 | 6,216 | 1,000 |
| a hidden group | 3,889 | 3,930 | 1,000 |
| an emptied section | 2,926 | 2,941 | 500 |
| own fields before the last section, a field moved | 175 | 158 | 50 |
| too many ids; too many bytes | 170; 15 | 142; 15 | 50; 5 |
| lists of operations not sent (`placesBehindLater`) | 7,330 | 7,209 | 1 |

| follows | Own seed | Other seeds | Asserted at least |
| --- | --- | --- | --- |
| an own field drawn | 3,205 | 3,234 | 1,000 |
| a hidden group | 1,710 | 1,638 | 1,000 |
| an emptied section | 1,060 | 992 | 500 |
| a section emptied by a role, in an order | 845 | 821 | 500 |

## Faults planted by the builder

Each alone, both proofs run whole on the final tests, the code restored (checksums compared). The first six are those of the brief.

| Fault | Went red |
| --- | --- |
| an own field of the other type accepted in `columns` | never wider 5, follows 5 |
| a new thing without a predecessor put last | follows 1 |
| an emptied section takes the order of the next one with it | never wider 6, follows 1, 3, 5 |
| the last tab left out | never wider 2, 4 |
| the cut loses the marks of a container without an order | never wider 6, follows 2, 5 |
| the largest number off by one: drawn; in `place` | never wider 2, 6; never wider 6 |
| 501 ids in an `order` | never wider 6 |
| a hidden own field is drawn | follows 2 |
| the last column can be hidden | never wider 6 |
| own fields accepted in a form | never wider 5, follows 1, 5 |
| `anchored` without what was put behind | never wider 6 |
| `anchored` switched off (run on never wider only) | never wider 6, case 2516 |

`anchored` switched off was green when this step was interrupted. The generator did make the case, but no rule spoke of own fields the request did not name. `wrongSection` is the new rule: an own field stays in its section when others are moved.

The interrupted build planted 46 faults, 34 of them on an earlier version of the generator; 43 went red. The other two that stayed green have a fixed case only:
- **The mark of a thing drawn as the last one is not settled:** no rule of KUP1 or KUP9 speaks of it; `stay 16` holds it.
- **`entryOf` without `Object.hasOwn`:** no generated container is called `constructor`; `hostile 3` holds it.

## Worth a look in the review

- **"Unless" in never wider 2:** a `list`, `detail` or `form` whose list the role itself left empty fails its schema without any layer too. It is passed over only when its settings equal the input's. This is common in the generated apps (3,613 cases).
- **A thing moved to another container** by the admin counts as new there, so a hidden mark stays behind. This is how the design keeps a layout; it has a DECISIONS line.
- **The same request twice** may answer an issue the second time, as the brief allows; 4 cases did.

Deviations: the smaller generator of resolved apps is not built, because every case goes through `resolveConfig` and each file still ends in about half a minute. Two rules go beyond the brief, both in never wider 6: `wrongPlace` and `wrongSection`.

Skipped: none.
