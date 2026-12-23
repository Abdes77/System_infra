# TIMPVGS05 · The connector `google_contacts`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-contacts-connector.test.ts"]}' > .tmp/google-ts-TIMPVGS05.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS05.json`

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS05.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A connection to Google Contacts can be made, tested and called for reading, and nothing else.

## Read

- autobuild/reports/TIMPVGS01.md "Google Contacts facts"; packages/server/src/connectors/types/google.ts (step TIMPVGS04)
- packages/server/test/intake/sources/google-sheets-connector.test.ts (the pattern), fakes/google-contacts.ts

## Owns

- the second entry in packages/server/src/connectors/types/google.ts, and in the head of that file the facts of Contacts as TIMPVGS04 wrote those of Sheets:
  where they come from, the scope and its class (sensitive), what is not confirmed, and that nothing was checked against Google
- packages/server/test/intake/sources/google-contacts-connector.test.ts (new)
- `google_contacts` in `KEYS` and `KEYS_WITH_OAUTH` of packages/server/test/connectors/registry.test.ts
- `- TIMPVGS05:` lines in docs/DECISIONS.md

## Do not change

TIMPV1's files; features, catalogs (the labels are there); the behaviour of `google_sheets`; the fakes, except a repair
named under `Fake changes:`.

## Interfaces

**Entry** `google_contacts`, feature `intake.google_contacts`, hosts `people.googleapis.com` first and the two sign-in hosts, the one scope
`https://www.googleapis.com/auth/contacts.readonly`, the rest as `google_sheets`. Policy `{ timeoutMs: 10_000, maxResponseBytes: 4_194_304 }`.

| Key | Path | Query | Output |
| --- | --- | --- | --- |
| `import_page` | `/v1/people/me/connections` | `pageSize`, `pageToken`, `syncToken`, `personFields=<P>`, `sources=READ_SOURCE_TYPE_CONTACT`, `requestSyncToken=true` | `{ rows, next?, sync? }` |
| `import_groups` | `/v1/contactGroups` | `pageSize`, `pageToken`, `groupFields=groupType,memberCount,metadata,name` | `{ rows, next? }` |
| `import_account` | `/v1/people/me` | `personFields=metadata,names` | `{ id, label }` |
| `import_count` | `/v1/people/me/connections` | `pageSize=1`, `personFields=metadata`, `sources=READ_SOURCE_TYPE_CONTACT` | `{ count }` |
| `check_access` | as `import_count` | as `import_count` | `{}` |

- Every request is a GET built from constants and checked inputs only. Every query also has `prettyPrint=false`. `<P>` is the constant `addresses,biographies,birthdays,emailAddresses,events,memberships,metadata,names,nicknames,organizations,phoneNumbers,relations,urls,userDefined`.
- Google demands that every other parameter is the same with a page token or a sync token. So all but `pageSize` and the two
  tokens are constants, and a change to one of them needs a new mark version in the source (TIMPVGS08): say so beside `<P>`.
- Inputs: `size` whole 1 to 1000; `page_token`, `sync_token` text `^[A-Za-z0-9+/=_.~:-]{1,16384}$`, else `invalid_page_token`,
  `invalid_sync_token`; `null` or missing is none. Unknown inputs are refused.
- `read`: `rows` are the vendor's objects as they come (`connections`, `contactGroups`; a missing list is no rows; not a list, or an item that is no
  object, is `bad_answer`). `next` and `sync` are taken only if they match the pattern; an empty text is none; any other value is `bad_answer`,
  so an address in their place is never followed. That Google's tokens fit the pattern is not confirmed: say so in the head. An empty 204 or 304 is
  `{ rows: [], empty: true }`, so that the source can tell it from a last page: after a page token it is `bad_answer` there.
- `import_account`: `id` is `resourceName`, `label` the `displayName` of the name with `metadata.primary`, else the first, else null; an empty 204 gives nulls.
  `count` is `totalItems`, missing is 0.
- `test` is `check_access`, 2xx: it proves the very scope the read needs. (`people/me` might not answer with this scope alone.) It is an operation of its
  own because track TIMPVH will let `import_*` be called by an import only, and a test is not one. If `ConnectorOperation` has `sources` by
  now, every `import_*` sets `['import']` and `check_access` does not.
- `pnpm check` refuses the bare word contact in strings of src; `READ_SOURCE_TYPE_CONTACT`, `contactGroups` and `google_contacts` pass. Never
  build such a word from parts.
- Errors are the runner's: 401 `signed_out`, 403 `not_allowed` (scope not granted, API off, blocked by an administrator), 404
  `not_found`, 429 `rate_limited`, 400 and 410 `refused` with their status, which the source reads. The reason `EXPIRED_SYNC_TOKEN` is not read:
  `ConnectorOperation` has `readError` now, but the runner hands no detail on (TIMPVH's part). Set neither it nor `rows` nor `raw`.

## Done when

- the test runs the real gate against the fake: per operation the exact address and output; a page token used with another
  `size` or without its `sync_token` is Google's 400; an expired sync token too; each refused input makes no request; an empty 204 and 304
- describes `registered`, one per operation, `refuses`, `errors`, `secrets`, `no request but GET`; the feature off means `connector_off`; `google_sheets` still passes unchanged
- the three phases pass; last, the full run of the gate note

## Out of scope

The source; other contacts, the directory, photos; writing.
