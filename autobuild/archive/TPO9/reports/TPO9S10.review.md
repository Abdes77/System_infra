# TPO9S10: review

Six inaccuracies found in the new documents and repaired there; one line of the builder's report is completed below. No code, test, rule file or frozen contract file was changed.

## Found and repaired

1. **Medium, `docs/HOWTO.md`, "Change a number of a network":** it named the golden test only. The same number also stands in `NUMBERS` of `test/stand-in/judge.test.ts`, which goes red without it (TPO9S09d had to change both). Added, with what the golden test holds (value, day read, `(f)` for not confirmed).
2. **Small, `docs/HOWTO.md`, step 4:** the day a page was read is held by the golden test apart from `PAGES` (`READ_LATER` and its like). Added.
3. **Medium, `docs/ARCHITECTURE.md`, "How a `PostWire` is used", step 1:** it asked that `accountOf(request)` is the channel's account for every request without `uploadOf`. `accounts` and `granted` answer null by the contract (`src/wire.ts`), so a sender built from the text would refuse them. The exception is written down.
4. **Medium, the same section, step 4:** it said what may be repeated only for the networks where a look is the only way. Added from the design (section 6): `two_step` after `not_public` on the same `Prepared`, `keyed` with the same key within 24 hours, and what `draft_gone` means.
5. **Small, `docs/ARCHITECTURE.md`, parts:** `shapesFor` cuts at most 15 % only without a wish; a wish `crop` may cut more (`src/files.ts`, `Shape.cut`).
6. **Small, `docs/ARCHITECTURE.md`:** the uncompared "titles" of `wireCases` read like the title of a link, which is compared; it now says the title of a post. In the table of answers, the end of the list after `isPublic` is `found` without an id, as in TPO9S04.

## Types since TPO9S01: what the report's line leaves out

I compared `1118d88a4..HEAD` for `src/{rules,doc,states,plan,wire}.ts`. The members and signatures in the report are right and complete. The line says nothing of comments that fix a meaning, all in the review of TPO9S01 (d50ec284b), so TPO10, TPO11 and TPO12 should know them:

- `PostChannel.options`: an answer of type `date` is `YYYY-MM-DD`, one of type `address` an absolute https address.
- `PictureRules.altMax` and `linkTitle.max` count in UTF-16.
- `LookPost.ours` is also null when our app's id (`SendPlan.appId`) is not known.
- `edit`, `remove`, `hide` and `fields.write` are answered by `errorOf(r, sent)`: a 2xx that does not say what its page says is `unclear`.

## Checked, right as it stands

- The arrows in `docs/ARCHITECTURE.md` against `src/target.ts`; both tables against the brief of TPO9S04; every exported function and list is named; the import rules against `.dependency-cruiser.cjs` and `test/pure.test.ts`.
- `docs/HOWTO.md` against the schema, the stand-in, the cases and the tests it names.
- `docs/BUILD_REPORT.md`: the times of the full runs against the reports of the steps; the unconfirmed values against the rule files; the licences of `tlds` and `emoji-regex` (MIT).
- `docs/DECISIONS.md`: the three defaults of the spec are there, no `TPO9S` line stands twice. No line of a document was deleted against `origin/main`, no file either, and no path of another track is touched.
- The builder's full run: `.tmp/tpo9-verify.log` ends with `exit 0 in 2007 s`, 1,941 files and 82,590 tests passed.
- Nothing copied, no secret, no new dependency.

## Commands

| Command | When | Result |
| --- | --- | --- |
| `tpo9-checks.mjs step TPO9S08b`, `plants` | before the changes to the documents | ok, exit 0 each |
| `posts.mjs --only KPO3 --gate` | before the changes to the documents | exit 0; accepted and refused 0, exceptions 0, 45 of 45 numbers, 19.2 s |
| `tpo9-checks.mjs verify TPO9S10`, `docs` | after them | ok, exit 0 each |
| `pnpm test tools/kpi/test/posts.test.ts` | after them | 99 passed |
| `tools/verify.mjs --only typecheck`, `lint`, `check` | after them | exit 0 each |

Not run: the full `pnpm verify` (the brief leaves it to the builder, and only documents changed), and KPO3 with `--record` (its row and entry are there; a second run would write the row twice).
