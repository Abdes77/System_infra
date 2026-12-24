# Review of TADF2S03a: the speaker, its frame, and reading

`PT` is `packages/server/test/advertising/platforms/meta`. Three problems found, all in test code, all repaired. None was serious for the seven
operations of this step; the first two would have let a mistake of a later step through.

1. **Medium: an entry of `unheard.json` that names a list was never found** (`PT/speaker-check.ts`). Whether a member stands in the request was only
   looked up for a text or a number. A list that is sent (`adGroupIds` of `setEndDay`) could stand in `unheard.json`, and if the speaker kept quiet about it too,
   nothing was reported. Now a list or object counts as sent when each of its values stands in the request. Test: "that stands in the request as a list".
2. **Medium: the import test let `./fixtures.ts` through** (`PT/speaker.test.ts`). `PT/speaker.ts` could have imported `fixtures.ts` or `speaker-check.ts`
   beside it, and with them the wire's own operations. Now `speaker.ts` may take only `./speaker/<part>.ts`, and a part only its neighbours. Test:
   "would see the wire behind a file beside speaker.ts".
3. **Low: a day that does not exist was said** (`PT/speaker/answer.ts`, `lastSecond`): `2027-02-30` became `2027-02-30T23:59:59+0000`, which Meta never
   writes. It now throws. Test: "a day that no month has cannot be said".

The tests of 1 and 3 were run against the old code and failed there.

## Faults planted in the wire (the brief's "Review")

One at a time in `packages/ads-wire-meta/src`, each undone from a copy (`untouched` ok, `git status` shows no change there).

| Fault | Found |
| --- | --- |
| member: `funding_source` renamed in `fields` | yes |
| member: the time zone read from another member | yes |
| unit: whole-unit currencies counted in hundredths | yes |
| id: a list below a parent asked of the account | yes |
| id: the parent's id read from the object's own | yes |
| the end read as a day of UTC | yes |
| `country_code` under another name | yes |
| a secret left out of the list of secrets | yes |
| `after` under another name; the search by marker without `ARCHIVED` | `speaker.test.ts` fails, but already while it loads (its sample requests lack the text), so no single finding of the check was seen |
| `findByMarker` no longer compares the marker | **no** |

The last one is a limit of the method, not repaired: the check says the fixture's `value`, which holds hits only. It shows only in a run where the simulated
platform answers with all objects below the parent (point 3 under "For TADR" in the step's report). TADF2S05b should keep that in mind.

## Also checked, without a finding

- `Heard` and `Speaker` against Q41.1503; the seven reads against the research document and the fixtures; the table of currencies; the codes and states of errors as the brief settles them.
- Secrets: only the two placeholders, each in its place; tokens in clear are refused. No real credential in the files.
- `OPEN` holds exactly the 29 others. No frozen contract file changed. No copied file, so no row in `THIRD_PARTY.md` is needed.
- Not changed: an object whose account the speaker does not name (`accountId` null, no `act_` in the address) is no finding of the check.

## Commands after the repairs

- `tadf2-checks` `tests PT/speaker.test.ts`: 137 passed, ok; `free`, `untouched`, `types`, `scope TADF2S03a`: ok
- `T`: 8 files, 2647 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run again: `TADF2-common.md`, section 3, asks it of a reviewer only for code outside `P`, `PT` and the wire package.
