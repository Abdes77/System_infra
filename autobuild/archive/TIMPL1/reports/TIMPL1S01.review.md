# Review of TIMPL1S01: The format

## Problems found and changed

1. **An address with a sign beside it passed `headerIssue` (medium, data between workspaces).** Words were split at white
   space only, as the brief says. `jan@example.org;anna@example.org`, `(www.example.org)`, `Web:https://example.xyz/a`
   and `www.example.org` with an invisible sign in it gave null, and their normalized words (`jan example org anna example
   org`) fitted the schema. `headerIssue` now also parts a header at such signs and judges it without invisible signs.
   This is stricter than the brief, on the safe side, and written in `docs/DECISIONS.md`. No word of the English and
   Swedish dictionaries is refused by it. Tests: five new refused headers and one accepted (`Web/URL (ex. moms)`).
2. **A check that did nothing, on a false reason (low).** `hasProtoMember` was there because "zod passes over an own
   `__proto__` member". The installed zod 4.6.7 reports it as `unrecognized_keys`: `learnedBodySchema` alone refused all
   119 `proto_member` bodies of the `KIMP54:` seed. The function is removed and the decision line corrected. The
   `proto_member` kind of `wrong-bodies.ts` still proves the refusal. The builder's report still lists the function
   under "Deviations"; that line no longer holds.
3. **A wrong comment (trivial).** `MAX_DIGITS` is 4 and five digits refuse; the comment said four do.

Changed files: `packages/server/src/intake/learned/format.ts`, `packages/server/test/intake/learned/format.test.ts`,
`docs/DECISIONS.md` (two lines of this step).

## Left as it is, for later steps

- A web address without `www.` that ends in a dot (`acme.se.`) is still not read as one.
- `thousands` equal to `decimal` fits the format, as the brief's type allows; `planIssues` refuses it (`bad_format`), so
  TIMPL must run that check on a plan made from a profile.
- A key (`fieldKey`, `typeKey`) is any text of the key pattern. That it is a key of the template is for the caller to check.

## Checked without a finding

- Schema against the brief and L3 to L6: every member, limit and fixed list; strict at each depth; one header schema in all places.
- `normalizeHeader` gives a stable form for every code point tried (each one around a letter).
- Issues hold a path and a code only. `bodyBytes` read against the jsonb rule; not measured again against PostgreSQL.
- A header of 850,000 signs is refused in about 0.5 s.
- Tests: the schema walk and its control, the 42 wrong kinds, the edges of the limits. None weakened.
- `packages/intake` unchanged; one line in `.dependency-cruiser.cjs`, one link in the lock file; nothing copied, so no row in `THIRD_PARTY.md`.
- `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.

Frozen files changed: none.

## Checks

Verify after the review: exit 0, 1596 s

The run began after the last change of code (22:45 against 22:43 UTC, 22 December) and ended before the container restarted, so it was
not started again: 1,542 test files, 59,454 tests, none failed. Its log and JSON replace the builder's in `.tmp/timpl1/`.
The step's gate was run after it: `report`, `verify`, the export and decision lines, `static` and `cases` (50 cases) all pass.
