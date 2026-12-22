# TIMPV1S02 · Types, defineIntakeSource, cells and waiting

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S02.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/cells.test.ts`.
- Write `Verify: exit 0 in <s> s` at the start of a line of your report, with the file and test counts.
- One known failure is not this track's: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9
  with 404 on a new database (chain B's pull request 103 repairs it). Never repair, change or skip it. If it
  is the **only** failing file, write the true exit code instead, exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`; the gate
  accepts that line when the copy agrees, and never `exit 0` beside a failure.
- If only test files outside this track fail, run those files alone. If they pass, run the full verify once
  more and name both runs in the report. The gate still wants a clean copy, or the known failure alone.
- **Reviewer:** no change, no full run. A change only under `packages/server/src/intake/sources` or
  `packages/server/test/intake/sources`: the step's tests and the three `--only` phases. A change to
  `call.ts`, `connectors/types`, features.ts, the catalogs, `registry.test.ts` or `oauth-fake.ts`: a new full
  run, with a new copy and a new line in the step's report.
- Leave no vitest or verify process running that you started.

## Outcome

The interface every vendor file is written against exists as types, with the pure helpers around it.
After this track it is fixed, so names and shapes matter more than anything else here.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md Q40.200, Q40.201, Q40.204; docs/design/part-40-sources.md sections 3 (S1, S2, S5, S6, S9,
  S10) and 4; docs/design/part-40-sources-review.md section 1; docs/design/part-40.md section 14.1
- autobuild/reports/TIMPV1S01.md; packages/server/src/connectors/registry.ts (`getConnector`,
  `defineConnector`); packages/config/src/features.ts (`FEATURES`)

## Owns

- packages/server/src/intake/sources/: `table.ts`, `define.ts`, `cells.ts`, `wait.ts`, `answer.ts`, `index.ts`
- packages/server/test/intake/sources/: `define.test.ts`, `cells.test.ts`, `wait.test.ts`, `answer.test.ts`
- docs/DECISIONS.md: `- TIMPV1S02:` lines in the track's section

## Do not change

Everything else (protected). Do not create or import `@erp/intake` or `@erp/intake-files`.

## Interfaces

**`table.ts`**: `Cell`, `SourceTable`, `SourceBundle` word for word from design part 40 section 14.1.

**`define.ts`**: every type of design section 4, with these additions and no others:

- `IntakeSource.pace` gets `timeoutMs`: the largest `policy.timeoutMs` any of its operations returns. The
  code has no static timeout to read (S01's report). The kit compares it with what `build` returns.
- V1: `SourceContext.call` answers `CallOutcome`: `{ ok: true; value } | { ok: false; code; status?: number }`.
- V6: `account(ctx): Promise<Outcome<{ id: string | null; label: string | null }>>`, a required member.
- V8: `notices?: SourceNotice[]` on `Paged` and `SourcePage`;
  `SourceNotice = { code: string; object?: string; column?: string; count: number }`: codes and keys, never
  a vendor's text.
- `ReadState = { cursor: string | null; done: boolean; mark: string | null; notBefore: string | null;
  size: number; rows: number; bytes: number; cutCells: number; emptyPages: number;
  refusals: { tries: number; firstRefusedAt: string; timeouts: number } | null }`: plain JSON the caller
  stores between two slices. Design section 4 has no place for it, but the size after `too_large`, the
  limits, the hour of refusals and a wait must outlive a slice; `done` and `mark` tell a run that stopped
  right after its last page that nothing is left; `timeouts` counts timeouts in a row.
- `SOURCE_LIMITS`, one constant with every number: page 1,000 rows; 500 columns, and at most 500 fields
  (V11); object key 200 characters (V11); cursor and mark 65,536 characters each (V7); cell 100,000;
  answer 4,194,304 bytes; object 250,000 rows and 524,288,000 bytes; `waitMs` 86,400,000 (V11);
  `maxCalls` times `timeoutMs` 12,000 (V4); slice 15,000 (V4).

`defineIntakeSource(source)` throws, with the source's key in the message, for: a repeated or malformed
key; an unknown feature or connector; an operation not named `import_*`, or missing in one of its
connectors; pace outside `pageSize` 1 to 1,000, `maxCalls` 1 to 4, `minIntervalMs` 0 to 60,000, `timeoutMs`
1 to 15,000; `maxCalls * timeoutMs` above 12,000 (V4 replaces the spec's 15 s); a connector that already
belongs to another source (V11). `intakeSources()` and `getIntakeSource(key)` read the registry.
`index.ts` re-exports the public names and has a marked place for one import line per source.

**`cells.ts`**, pure, never throws, whatever it is given:

- `cleanText(s)` (V3): removes U+0000 and repairs broken surrogate halves (`toWellFormed`).
- `cellOf(value)`: text (cleaned, not trimmed); a finite number as its shortest decimal without an
  exponent (`1e21`, `1e-7` and `-0` are cases); NaN and infinities `null`; booleans; `null`, `undefined` and `''`
  `null`; an object or array as JSON text, and `null` when it cannot be written.
- `uniqueColumns(names)`: the rule of part 40 section 14.1 (`column_<n>`, `_2`, `_3`), also when a made
  name meets an existing one.
- `joinFields(pages)`: the pages of `fields` as one saved list with its notices. A page of `fields` cannot know
  the names of another page, so the caller joins them here: `uniqueColumns` over the whole list, at most 500
  fields, the rest one notice with the count (V11, V8). The kit and later TIMPVW use it.
- `choiceCell(value, options)`: label or labels joined by `|`, a `|` inside a label written `/`; an id with no
  option gives the id itself, so that nothing is lost.
- `isoTime(value)`: `YYYY-MM-DD HH:MM:SS` read as UTC, RFC 3339 with `Z` or an offset, giving ISO with `Z`; a
  plain date stays `YYYY-MM-DD`; anything else `null`. No local time zone takes part.

**`answer.ts`** (V2): `readAnswer(res, pick)`, used by every `import_*` operation's `read`. Strict UTF-8,
`JSON.parse`, at most 64 levels deep (found without recursion), then `pick(value)`. Anything that fails or
throws gives `{ error: 'bad_answer' }`. An empty body with status 204 or 304 calls `pick(null)`, which
means no rows. It imports only types.

**`wait.ts`**: `nextWait(code, tries, firstRefusedAt, now)`, pure (S6). `tries` counts the refusals so far,
from 1. It answers `{ again: true; afterSeconds; code }` or `{ again: false; code }`. For `rate_limited`:
30, 60, 120, 240, 480, then 900 s; after one hour the code is `quota_spent` and the wait 3,600 s; after
24 hours it stops with `quota_spent`. `unavailable` follows the same times but keeps its code. Every other
code stops at once. Up to a tenth is added, computed from the arguments and not from a random number.

## Done when

- fixed cases for every rule above pass, in describes named `defineIntakeSource`, `cellOf`,
  `uniqueColumns`, `joinFields`, `choiceCell`, `isoTime`, `cleanText`, `nextWait` and `readAnswer`: each wait step, the hour, the
  24 hours, the spread (never less than the step, never more than a tenth above)
- V1, V6, V7, V8: the types and `SOURCE_LIMITS` hold them; V4, V11: cases for the new refusals
- V2: a 10,000-level array, broken UTF-8 and an empty 204 are cases of `readAnswer`; V3: cases for U+0000
  and a lone surrogate
- no clock, random number, database or `callConnector` in these files (the gate greps for them)
- the decisions section has `- TIMPV1S02:` lines for `pace.timeoutMs`, `ReadState` and the pace limits
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

The runner (S04), the kit (S03), anything about Pipedrive.
