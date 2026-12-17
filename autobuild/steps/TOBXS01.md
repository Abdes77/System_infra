# TOBXS01 · Scrub patterns the platform lacks

## Outcome

`scrubSecrets` in `packages/server/src/adapters/scrub.ts` also removes phone numbers,
`bearer`/`basic`/`token` credentials, `key=value` credentials and long opaque keys from free
text. The text it gets is any error message or log line that reaches the console or the Sentry
envelope. It stays linear in the length of the text (F-12). Everything it does today stays
exactly as it is. The patterns come from the owner's customer-support code (builder rule 15),
and only the ones the platform lacks are added.

**Reuse before port (owner, 15 December 2026).** `adapters/scrub.ts` already does emails, 64-hex
tokens, URL credentials and payment keys. `middleware/stack.ts` (`stripQueries`) already removes
URL queries from report text. Extend `scrubSecrets`; do not add a second scrub module, a second
function beside it, or the source's `URL_QUERY`. A reviewer treats a duplicate implementation of
existing code as a MUST finding. Also not ported (`docs/DECISIONS.md`, section "Final build,
track TOBX"):
- `MAX_SCRUB_INPUT`, `MAX_SCRUBBED_LENGTH`;
- `scrubValue`, `scrubPath`, `redact`.

**The patterns to add**, from the source's `scrub.ts`:

| Source | Replaced by | Notes |
| --- | --- | --- |
| `NANP_PHONE`, `INTL_PHONE` | `[phone]` (a new marker) | as in the source |
| `BEARER` | `<scheme> [secret]` | the scheme word is kept |
| `KEY_VALUE` | `<name><separator>[secret]` | the name and separator are kept |
| `LONG_OPAQUE` with `looksLikeSecret` | `[secret]` | one adaptation, below |

The adaptation: a run made only of hexadecimal characters is **never** taken for a secret. The
frozen F-12 test keeps a 32-character hex string as it is ("a hex string of another length is not
a token"), and Sentry event ids are 32 hex. UUIDs stay, as in the source.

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
- a linear-time case: a 2 MiB text of each of `1`, `1-`, `+1`, `(1`, `bearer `, `token=`, `a1`,
  `api_key: ` and `1 ` repeated, each scrubbed in under 2 s, in the manner of F-12's test.

The source's "cuts long text" and "looks at a bounded part" cases are not ported (no cut here).

**THIRD_PARTY.md:** one row for `packages/server/src/adapters/scrub.ts` (the added patterns) and
one for `packages/server/test/adapters/scrub.test.ts`, in the shape of rows 45 to 47:
- the cells start `| <path> |`;
- source `https://github.com/Abdes77/customer-support branch claude/autobuild,
  packages/observability/src/scrub.ts` (and `observability.test.ts` for the tests);
- commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`;
- licence `owner's own code`;
- the changes made.

## Read

- `packages/server/src/adapters/scrub.ts` (all of it, 25 lines)
- `packages/server/test/security/F-12-scrub.test.ts` (the expectations that must not change)
- `packages/server/src/middleware/stack.ts`, lines 1 to 60 (`stripQueries`, `cleanText`)
- Source (read-only clone at the exact commit): `/home/user/abdes77/customer-support/packages/observability/src/scrub.ts`
  and `/home/user/abdes77/customer-support/packages/observability/src/observability.test.ts`
  (block `describe("scrubText", ...)`)
- `THIRD_PARTY.md`, lines 1 to 12 and 45 to 47

Rule 14 does not come into play: the patterns come from the owner's code (rule 15).

## Owns

- `packages/server/src/adapters/scrub.ts`
- `packages/server/test/adapters/scrub.test.ts` (new)
- `THIRD_PARTY.md` (two added rows), `docs/DECISIONS.md` (added lines only, at the end)

## Do not change

- `packages/server/test/security/**`, `packages/server/test/request-path/**`: F-12 and the TOBS01
  envelope tests define what must stay as it is.
- `packages/server/src/middleware/**`, `packages/server/src/routes/**`, `app.ts`.
- Everything under `apps`, `tools`, `e2e`, `packages/db`, `packages/jobs`, and the frozen
  contracts.

## Interfaces

- Keeps: `scrubSecrets(text): string` and `scrubError(error): string`, same names and signatures.
- Every caller (console logs, `middleware/stack.ts`, the sign-in logger in `auth/instance.ts`)
  gets the new patterns without a change of its own.

## Done when

- `pnpm verify` exits 0.
- `pg_ctlcluster 16 main start; pnpm test packages/server/test/adapters/scrub.test.ts packages/server/test/security/F-12-scrub.test.ts packages/server/test/request-path/sentry-envelope.test.ts`
  passes, the last two files unchanged. (The spec's `pnpm test packages/server/test/adapters` is
  narrowed to the new file: the folder's other files test the mail and object stores.)
- Check 2 of this step in `autobuild/plan.json` (a `tsx --eval` over `scrubSecrets` and
  `scrubError`: no phone, bearer, key=value or opaque key left, `[phone]` present, ids, dates and
  codes unchanged, 2 MiB texts in under 2 s each) exits 0.
- Only the two owned code files changed under `packages`, `apps`, `tools`, `templates` (check 3).
- `THIRD_PARTY.md` has both rows with the commit, and `pnpm check:licences` passes.

## Out of scope

- The route limiter (TOBXS02) and readiness (TOBXS03, TOBXS04).
- Query stripping in `scrubError` for console lines: not asked; the envelope already strips
  queries.
- Any change to what the Sentry envelope holds (TOBS).
