STATUS: DONE

Checks run (the plan's checks of this step, except the one that reads this report, which could not run before the report existed):

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each ("verify: ok in 30.5 s", "4.6 s", "97.9 s"). After a last small test edit (one made-up address in `suites/keys.ts`, one exemption removed from `fixtures.test.ts`) the same phases ran again as `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- The plan's check "the cases fail": exit 0, "300 cases, all fail as they must" (at least 220 asked; none passes, all with "not built yet"). Counts below.
- `pnpm test packages/server/test/intake/decide`: "Test Files 2 passed (2), Tests 65 passed (65)". Without a database, with `.tmp/timpd1/plain.config.mjs`: "65 tests passed without a database".
- The plan's type check of the test folder (`tsc --noEmit -p .tmp/timpd1/tsconfig.json`): exit 0.
- No function file exists, and nothing outside the ground changed: the plan's checks for both exit 0. `git status` shows `docs/DECISIONS.md`, `packages/server/src/intake/` and `packages/server/test/intake/`; `autobuild/state.json` was already changed before this step began.
- `docs/DECISIONS.md` has `## Final build, track TIMPD1` with a line for each of C7.1 to C7.12 (the first check above).
- No full `pnpm verify` was run: the brief says this step needs none.

Failing cases: 300, per title

| Title | Tests | At least |
| --- | --- | --- |
| Q40.605 matchKey | 81 | 40 |
| Q40.605 isMatchType | 17 | 17 |
| Q40.605 keyHash | 4 | 4 |
| Q40.606 matchRows | 32 | 18 |
| Q40.606 order changes nothing | 2 | 2 |
| Q40.607 near pairs find nothing | 5 | 5 |
| KIMP50 certain pairs | 2 | 2 |
| Q40.608 fieldHash | 9 | 8 |
| Q40.609 D5 line 1 to line 9 | 16, 32, 12, 20, 20, 20, 4, 8, 8 = 140 | 120 |
| Q40.609 decideRecord | 8 | 6 |

Can the cases be met? S02 to S04 may not change them, so after they were written they were run once against a throw-away implementation of C4 and C5 (deleted, not in the tree):

- All 300 passed.
- Books of 5,000 rows and 5,000 records with seeds 40, 50 and 613 had 2,743, 2,766 and 2,763 certain pairs: all found, 0 wrong. These are numbers of the trial, not a KIMP50 result; S02 measures that.
- Each of 11 deliberately wrong variants made cases fail: query left out of the key; accents dropped; UTF-16 units counted; taken records removed before counting; later fields ignored; sharing counted only by a row's own answer; no `several_rows`; `JSON.stringify` for the base; line 3 missing; base moved on `ask`; `0` and `false` taken for empty.
- The trial ran before the last edits to `fixtures.test.ts` and before one address in the `keyHash` case "equal for equal keys" changed from `example.co` to `example.net`. No other case or fixture changed after it.

Reuse:

No registry search was needed (brief).

| Piece | Used | Not written |
| --- | --- | --- |
| Keys of e-mail and phone | `normalizeEmailKey`, `normalizePhoneKey` (`packages/server/src/inbox/leads-resolve.ts`, on `libphonenumber-js`, installed): exported; all three number ranges of the fixtures are valid to it | a second normalizer |
| Stored value, field types, money | types of `@erp/records/model`: `FieldTypeKey`, `FieldValue`, `Money` exported there | own types |
| Equality | `sameValue` of `@erp/settings-registry`: exported, compares `canonicalJson` of both sides; a dependency of `packages/server` | an equality |
| One text per value | `canonicalJson` of `@erp/workflow/canonical`: exported | a serializer |
| Hashes | `hash`, `createHash` of `node:crypto` | a hash; `hashValue` of `@erp/settings-registry` is not bound to project and field (its speed was not measured again here) |
| Web address | `URL` of the platform | a parser |
| Matching by likeness | nothing: not wanted (Q40.607) | |
| Seeded numbers in tests | mulberry32, as `packages/ledger/test/helpers/random.ts` has it (public domain) | a package |
| Syntax tree for `pure.test.ts` | `@swc/core`, already a development dependency of the root (TypeScript 7 has no stable parser API) | a scanner of source text |
| Reading formats, mapping, likeness of headers (13.2) | not needed in this track | |

Deviations:

- `pure.test.ts` is stricter than C2 in two places. Of `@erp/workflow/canonical` only `canonicalJson`, and of `leads-resolve.ts` only the two normalizers (and only in `keys.ts`), may be imported, each by name. It also refuses `setImmediate`, `global`, `require`, `randomFill` and `Math` under another name or by a computed name. It leaves type-only imports of other packages alone, except `@erp/intake*`.
- `Q40.609 the table is complete` expects exactly the 140 combinations C5's table gives; C5 says 120 at least.
- In the books a shared telephone number may stand on one row and one record of two people, but only where the row's own address names a free record of its own, so the two keys contradict. Shared addresses always stand on two rows or two records, as the brief asks. `fixtures.test.ts` tests both.

Skipped: none. No live check belongs to this step.
