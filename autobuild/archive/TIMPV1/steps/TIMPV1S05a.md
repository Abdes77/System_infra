# TIMPV1S05a · The Pipedrive fake and connector

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S05a.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/pipedrive-connector.test.ts`.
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

## Take over first (why this step replaces TIMPV1S05)

TIMPV1S05 built everything and stopped, because its plan protected three files that every new feature key
must touch. Its work is kept: `git apply autobuild/failed/<the TIMPV1S05 patch>` (look in autobuild/failed/)
puts it back into the tree; its lines in docs/DECISIONS.md are already there. Its report is
autobuild/failed/TIMPV1S05.blocked-report.md: read it, and carry what still holds into yours. Then make the
three changes it names, as other tracks do for their keys, and nothing else in those files:

1. packages/api-contract/test/contract.test.ts: one line `'intake.pipedrive',` after `'ai.route_eu',`, and
   the key named in the test's title (2 lines added, 1 removed).
2. packages/server/test/billing/support.ts and 3. packages/server/src/testing.ts: leave out keys that start
   with `intake.` (`!k.startsWith('intake.')`, `!key.startsWith('intake.')`), and name `intake.*` of part 40
   in the comment above. This keeps the key off; it loosens no assertion.

Rebuild `erp_test` before the full run (drop it, `pnpm db:setup`, `pnpm db:migrate --target test` and
`--target split`), and run it with nothing else running, with `taskset -c 0-2 pnpm verify` (same tests and
limits; this machine is slow, and tests outside the track fail under load).

## Outcome

The connector `pipedrive` can read lists from Pipedrive with a pasted token and can do nothing else. A fake
Pipedrive with realistic data stands behind it. Its feature `intake.pipedrive` starts off and stays off:
Pipedrive's terms may forbid this use to a competing product, and nobody has read them in full (design
7.1). So **no live call is made, no key is asked for and no app is registered**; all proof is against the fake.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md Q40.206; docs/design/part-40-sources.md sections 4 ("In the connector file"), 5, 7
  (Pipedrive), S7, S11
- autobuild/reports/TIMPV1S01.md, section "Pipedrive facts", and TIMPV1S04.md; for details the notes:
  `git show origin/claude/part-40-vendors-crm-a:docs/design/part-40-vendors/pipedrive.md`
- packages/server/src/connectors/types/calendly.ts (the pattern), registry.ts;
  packages/server/src/intake/sources/answer.ts; packages/server/test/intake/sources/kit.ts, fakes/sample.ts
- docs/HOWTO.md "Add a feature key"; the `connectors` namespace of packages/i18n/locales/en.json

## Owns

- packages/server/src/connectors/types/pipedrive.ts (new); one import line in types/index.ts
- packages/server/test/intake/sources/fakes/pipedrive.ts and pipedrive-connector.test.ts (new)
- one entry in packages/config/src/features.ts; texts at `connectors.pipedrive` in
  packages/i18n/locales/en.json, then `pnpm i18n:test-language` for ar-XB.json
- one line, `'pipedrive',`, in `KEYS` of packages/server/test/connectors/registry.test.ts (V10)
- the three files named under "Take over first", only the changes named there
- kit.ts, only to add what this fake needs, each addition under `Kit changes:` in the report
- docs/DECISIONS.md: `- TIMPV1S05a:` lines in the track's section

## Do not change

`call.ts`, `registry.ts`, the files of `packages/server/src/intake/sources/`, the kit's cases and breakers
(protected). `packages/server/src/connectors/index.ts` needs no export.

## Interfaces

- Entry `pipedrive`: fixed host `api.pipedrive.com`, secret `token`, sent only as the header
  `x-api-token: {{secret:token}}`. The base paths are those S01 settled. The operations come from
  `pipedriveOperations({ host, header })`, so that TIMPVO can add a sign-in entry with another host.
- Each operation is a GET with `output: []`, `policy: { timeoutMs: 10_000, maxResponseBytes: 4_194_304 }`
  (a page of S06 is one call, and V4 allows 12 s), and `readAnswer` for its answer (V2):

| Operation | Input | Reads |
| --- | --- | --- |
| `import_page` | `list` (closed set), `limit` 1 to 500, `cursor`, `updated_since`, `deal_ids` (at most 100) | v2: organizations, persons, deals, archived deals, activities, products, lines of deals |
| `import_page_v1` | `list` (closed set), `start`, `limit`, `updated_since` | v1: leads, archived leads, notes |
| `import_fields` | `object` (closed set), its paging | field lists, v1 for activities and leads; lead labels |
| `import_pipelines` | `list`: pipelines or stages, `cursor`, `pipeline_id` for stages | v2 |
| `import_users` | none | v1 users |
| `import_files` | `start`, `limit` at most 100 | v1: names and sizes, no bytes |
| `current_user` | none | `/users/me`: the id and name of the account (V6: `company_id`, `company_name`) |

  `test` runs `current_user`. S06's `account` needs the same data, and a source may call only `import_*`: add
  `import_account` with the same code, and say so in the report as a deviation from the spec's list.
- Input is checked with `ConnectorInputError`: closed sets, whole numbers, ids as digits, cursors by length
  and characters. Everything goes in through `URLSearchParams`. No operation takes a path, host or URL.
  The lists read by offset send the constant `sort` S01 settled for each; it is not an input.
- Answers: `{ rows, next?, waitMs? }`. Both forms of the v1 paging values are read. `waitMs` comes from
  `x-ratelimit-remaining` and `x-ratelimit-reset`: when little is left, the rows are returned together with
  the wait, at most a day, never an error instead of them (V11). A missing or odd header means no wait.
- No header shows the rest of the daily budget (S01), so "stop at half" cannot be built here: a decision
  line, and S10 names it.
- The file's head says what each shape rests on and lists `Not confirmed` facts from S01's report. No word
  from memory. The check `no-crm-code` refuses the bare words deal, contact, company and companies in
  code and strings; `deals`, `deal_id`, `company_id` pass. Never join such a word from parts.
- Feature: `{ key: 'intake.pipedrive', description }`, the description ending in "off unless granted".

**The fake** answers like S01's facts say: v1 and v2 paging, archived records only in their own lists,
option ids, custom fields under 40-character keys, leads with the custom fields of deals at top level and
text ids, converted leads left out, two pipelines with one stage name in common, an inactive user, emails
and phones as lists, a `|` in an option label, times in both forms, rate headers, 400 for a bad cursor, 401
without the token. Its largest object has at least 1,100 rows, so that three pages are read at the
vendor's page size (V9). It honours `sort`, and refuses anything but GET. All names and addresses are invented; mail addresses
end in `example.com`. It can delete a row between pages and names its lists read by offset.

## Done when

- one describe per operation with a passing case through the real gate (`callConnector`), plus `refuses` (every
  bad input), `secrets` (the token in no output, code, call record or audit row) and `no request but GET`
- V2, V6, V10, V11: a test and a report row for each
- `packages/server/test/connectors/registry.test.ts` passes with the one added line; the feature is off
- the texts exist in both catalogs; the file has its `Not confirmed` list; the decisions lines are written
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

The source (S06); signing in (TIMPVO); the live test file (S09); file bytes (TIMPF); `.env.example`.
