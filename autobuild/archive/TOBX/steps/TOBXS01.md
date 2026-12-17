# TOBXS01 · Scrub patterns the platform lacks

## Outcome

`scrubSecrets` in `packages/server/src/adapters/scrub.ts` also removes phone numbers,
`bearer`/`basic`/`token` credentials, `key=value` credentials and long opaque keys from free
text. The text it gets is any error message or log line that reaches the console or the Sentry
envelope. It stays linear in the length of the text (F-12). Everything it does today stays
exactly as it is. The patterns come from the owner's customer-support code (builder rule 15),
and only the ones the platform lacks are added.

**Reuse before port (owner, 15 December 2026).** `adapters/scrub.ts` already does emails, 64-hex
tokens, URL credentials and payment keys; `stripQueries` (`middleware/stack.ts`) already removes
URL queries. Extend `scrubSecrets`: no second scrub module or function, no `URL_QUERY`, no
`MAX_SCRUB_INPUT`, `MAX_SCRUBBED_LENGTH`, `scrubValue`, `scrubPath`, `redact` (`docs/DECISIONS.md`,
section "Final build, track TOBX"). A reviewer treats a duplicate implementation of existing code
as a MUST finding.

**The patterns to add**, from the source's `scrub.ts`:

| Source | Replaced by | Notes |
| --- | --- | --- |
| `NANP_PHONE`, `INTL_PHONE` | `[phone]` (a new marker) | as in the source |
| `BEARER` | `<scheme> [secret]` | the scheme word is kept |
| `KEY_VALUE` | `<name><separator>[secret]` | the name and separator are kept |
| `LONG_OPAQUE` with `looksLikeSecret` | `[secret]` | narrowed, below |

**Narrowing of `LONG_OPAQUE`.** The source's rule would garble frame paths and hex ids, so narrow
it until all of these stay exactly as they are, through `scrubSecrets` and through `cleanText`:
- a 32-character hex string (the frozen F-12 test: "a hex string of another length is not a
  token"; Sentry event ids are 32 hex);
- a pnpm store frame path:
  `/app/node_modules/.pnpm/@opentelemetry+api@1.9.0_f945e731a61c1a37cecbbe15b9dc65df/node_modules/@opentelemetry/api/build/src/index.js`;
- a hashed chunk name: `/app/assets/WorkflowBuilderCanvas-DkQ7f2Ra.js`;
- UUIDs, as in the source.

The source's keys must still become `[secret]`: `hsrb_1a2b3c4d_Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe9Dc8Ba7`
and `wpk_a1b2c3d4e5f6g7h8i9j0k1l2`. A rule that does both (tried by the planner): a run of at
least 24 `[A-Za-z0-9_-]` characters counts as a key only when one of its parts, split on `_` and
`-`, has at least 16 characters with a digit and a letter outside a-f/A-F.

**Bare 10 and 11 digit runs** become `[phone]`, as in the source (decided:
`docs/DECISIONS.md`, section "Final build, track TOBX"). Pin that with a test.

Each pattern must be linear:
- start a match only where a run of its characters starts (look-behinds, as the existing
  patterns do);
- use bounded quantifiers where the source has them.

Order: the four existing replacements first, unchanged, then the new ones. Then `[token]`,
`[credentials]` and the payment-key `[secret]` come out exactly as today.

Watch these:
- `cleanText` in `middleware/stack.ts` runs `scrubSecrets` over stack frame file names and
  function names, so ordinary paths (`/app/node_modules/pkg/i.js`) and the TOBS01 envelope tests
  must keep passing unchanged.
- Ids (`newId()` UUIDs), ISO dates, numeric codes such as `131047` and hyphenated event names
  must come out unchanged.

**Tests** in a new file `packages/server/test/adapters/scrub.test.ts` (the folder exists). Port
the source's `describe("scrubText")` cases for these patterns, with the platform's markers in
place of the source's:
- "removes emails, phone numbers, tokens and URL queries": the query part is proved through
  `cleanText`, since `scrubSecrets` does not strip queries;
- "keeps ids, dates, codes and event names readable";
- "removes long opaque strings such as API keys and widget keys".

Add:
- one case per new pattern;
- the 32-character hex case;
- the must-stay cases above, through `scrubSecrets` and `cleanText`;
- linear-time cases, each through `scrubSecrets` and `scrubError` in under 2 s, in the manner of
  F-12's test. The inputs (N is 2 MiB):
  - `"Bearer " + "a" * N`, `"api_key=" + "A" * N`, `"a" * N`;
  - `"1-1.1 1(1)"` and `"+1 (1"` repeated to N;
  - each of `1`, `1-`, `+1`, `(1`, `bearer `, `token=`, `a1`, `api_key: ` and `1 ` repeated to N.

  Give these tests an explicit `{ timeout: 30_000 }`; the 2 s bound stays the assertion.

The source's "cuts long text" and "looks at a bounded part" cases are not ported (no cut here).

**THIRD_PARTY.md:** rows `| packages/server/src/adapters/scrub.ts |` and
`| packages/server/test/adapters/scrub.test.ts |` in the shape of rows 45 to 47: source
`https://github.com/Abdes77/customer-support branch claude/autobuild,
packages/observability/src/scrub.ts` (`observability.test.ts` for the tests), commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence `owner's own code`, the changes made.

## Read

- `packages/server/src/adapters/scrub.ts` (all of it, 25 lines)
- `packages/server/test/security/F-12-scrub.test.ts` and
  `packages/server-admin/test/security/F-12-reporter.test.ts` (the expectations that must not
  change; the staff API's reporter scrubs with the same function)
- `packages/server/src/middleware/stack.ts`, lines 1 to 60 (`stripQueries`, `cleanText`)
- Source (read-only clone at the exact commit): `/home/user/abdes77/customer-support/packages/observability/src/scrub.ts`
  and `/home/user/abdes77/customer-support/packages/observability/src/observability.test.ts`
  (block `describe("scrubText", ...)`)
- `THIRD_PARTY.md`, lines 1 to 12 and 45 to 47 (rule 14 does not apply: the patterns are the
  owner's code, rule 15)

## Owns

- `packages/server/src/adapters/scrub.ts`
- `packages/server/test/adapters/scrub.test.ts` (new)
- `THIRD_PARTY.md` (two added rows), `docs/DECISIONS.md` (added lines only, at the end)

## Do not change

- `packages/server/test/security/**`, `packages/server/test/request-path/**`,
  `packages/server-admin/**`: F-12, the staff reporter's and the TOBS01 envelope tests define what
  must stay as it is.
- `packages/server/src/middleware/**`, `packages/server/src/routes/**`, `app.ts`.
- Everything under `apps`, `tools`, `e2e`, `packages/db`, `packages/jobs`, and the frozen
  contracts.

## Interfaces

- Keeps: `scrubSecrets(text): string` and `scrubError(error): string`, same names and signatures.
- Every caller (console logs, `middleware/stack.ts`, the sign-in logger in `auth/instance.ts`,
  the staff API's reporter tested by `packages/server-admin/test/security/F-12-reporter.test.ts`)
  gets the new patterns without a change of its own.

## Done when

- `pnpm verify` exits 0.
- `pg_ctlcluster 16 main start; pnpm test packages/server/test/adapters/scrub.test.ts packages/server/test/security/F-12-scrub.test.ts packages/server-admin/test/security/F-12-reporter.test.ts packages/server/test/request-path/sentry-envelope.test.ts`
  passes, the last three files unchanged. (The spec's `pnpm test packages/server/test/adapters` is
  narrowed to the new file: the folder's other files test the mail and object stores.)
- Check 2 of this step in `autobuild/plan.json` (a `tsx --eval` over `scrubSecrets` and
  `scrubError`: no phone, bearer, key=value or opaque key left, `[phone]` present; ids, dates,
  codes, the hex string, the pnpm path and the chunk name unchanged through `scrubSecrets` and
  `cleanText`; every 2 MiB input in under 2 s through both functions) exits 0.
- Only the two owned code files changed under `packages`, `apps`, `tools`, `templates` (check 3).
- `THIRD_PARTY.md` has both rows with the commit, and `pnpm check:licences` passes.

## Out of scope

- The limiter and readiness (TOBXS02 to TOBXS04); query stripping in `scrubError` (not asked);
  any change to what the Sentry envelope holds (TOBS).
