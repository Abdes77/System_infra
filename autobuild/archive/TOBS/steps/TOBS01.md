# TOBS01 · Stack frames, release and query-free text in the Sentry envelope

## Outcome

The owner's Sentry project receives our errors but shows no stack frames:
`packages/server/src/middleware/report.ts` sends the stack only as `extra.stack` text. After this
step `envelopeOf` sends Sentry's structured frames and the release (git commit), so an issue points
at a line of our code in a known build. The reporter keeps building and posting the envelope itself
(no Sentry SDK, no new dependency). `envelopeUrl`, `reportError`'s sending (DSN, headers, 5 s
timeout) and `scrubSecrets` stay as they are.

**The event** of `envelopeOf(error, requestId, dsn)`:

- `exception.values[0]` = `{ type, value, stacktrace? }`. `type` = `err.name`; `value` =
  `stripQueries(scrubSecrets(err.message))`, where `stripQueries` (in `report.ts`, not in the
  shared `scrub.ts`) removes the query and fragment of every URL in the text
  (`https://x.test/a?token=abc&q=Alice#h` becomes `https://x.test/a`). `stacktrace` = `{ frames }`
  only when at least one frame was parsed; otherwise no `stacktrace` key, never an empty list.
- A thrown non-`Error` keeps today's `type`/`value`, but **without** a stacktrace (the `new Error`
  made in the reporter would show only the reporter's own frames).
- **`extra.stack` is no longer sent** (drop `extra` if empty): the raw stack starts with the
  message, which TOBS02 withholds for background errors. No line of `err.stack` reaches the
  envelope except as a parsed frame.
- `release` = `process.env.VERCEL_GIT_COMMIT_SHA`, trimmed, when set and not empty; otherwise no
  key. Read at each call. No `server_name`, ever. Everything else unchanged.

**Frame parsing** of `err.stack` (V8 format, newest frame first):

1. **Remove the header first.** When the stack starts with `` `${err.name}: ${err.message}` `` (or
   `err.name` alone for an empty message), cut that prefix; otherwise drop every line up to and
   including the one that holds the message's last line. A message line such as
   `    at Alice (x.ts:1:2)` must never become a frame.
2. Of the remaining lines, only `    at <function> (<location>)` and `    at <location>` with a
   location ending in `:<line>:<column>` are frames; every other line is skipped, never sent. For
   `eval at …` locations take the outermost `<file>:<line>:<column>` that ends the line, or skip it.
3. `function`: the name without a leading `async ` (keep `new Foo`, `Object.<anonymous>`,
   `Foo.bar [as baz]`), `<anonymous>` when absent; `filename`: the location without
   `:<line>:<column>`, a `file://` URL turned into its path, everything from the first `?` or `#`
   removed. Both through `scrubSecrets` and `stripQueries`. `lineno`, `colno`: integers.
4. `in_app`: `false` when the filename contains `/node_modules/` or starts with `node:`, else true.
5. Oldest first (the frame that threw is **last**); at most 50 frames (the 50 newest).

Write the parser yourself (a few regular expressions in `report.ts` or a new
`packages/server/src/middleware/stack.ts`). **Rule 14 of `autobuild/RULES.md`, searched at
planning:** nothing installed parses V8 stacks; `stacktrace-parser` (MIT) on npm would, but a new
dependency must come from the workspace catalog (`tools/checks/pins.mjs`), and
`pnpm-workspace.yaml` and the tools are not this track's; the parser is a dozen lines. So add no
dependency, copy nothing, and say so in the report. Only `report.ts` may call `fetch` (the
`egress-only` check).

**Decisions to write** at the end of `docs/DECISIONS.md` as `- TOBS01: …` lines: `node:` frames
are not `in_app` (the spec names only `node_modules`); `extra.stack` is dropped (why above); and
the remaining risk: an API error's message keeps its text minus secrets, addresses and query
values, so an unmapped error that quotes a request value can still carry it to Sentry.

**Tests**, new `packages/server/test/request-path/sentry-envelope.test.ts` (event = third line):

1. a named inner function called by a named outer one: both frames, inner last, each with
   `filename`, `function`, `lineno`, `colno`, `in_app`;
2. a hand-written stack: `in_app` false for `node_modules` and `node:internal/…`, true for
   `/app/src/x.ts`; `file:///app/src/x.ts?v=1#h` becomes `/app/src/x.ts`; `async` dropped;
   `<anonymous>` for a line without a name; an eval line handled. `tools/checks/no-eval.mjs` reads
   tests as text, so build that line by concatenation: `'    at ' + 'eval' + ' (eval at f (…'`;
3. a multi-line message holding `SELECT … 'a@b.co'` and `    at Alice (x.ts:1:2)`, plus a stack
   line `    at weird`: neither the text nor `Alice` reaches the envelope;
4. scrubbing: an address, a 64-hex token, URL credentials and a `sk_live_…` key in the message, a
   function name and a filename appear nowhere; `fetch https://x.test/a?token=abc&q=Alice failed`
   sends neither `abc` nor `Alice`;
5. `release` from the variable (`vi.stubEnv`), absent when unset or blank;
6. no `server_name`, no `extra.stack`; 7. no `stacktrace` without a stack and for a thrown string.

`packages/server/test/security/F-12-scrub.test.ts` ends with
`expect(envelope).toContain('at somewhere (file.ts:1:1)')`, true only because the raw stack was
sent. Replace that one assertion with one that the frame `{ filename: 'file.ts', function:
'somewhere', lineno: 1, colno: 1 }` is in the event's frames; nothing else in that file changes.

**Test environment:** add `SENTRY_DSN=` to `.env.test` and `.env.test.split`, so no test sends
because of a developer's shell; a test that needs a DSN uses `vi.stubEnv`. In `.env.example` add,
next to `SENTRY_DSN=`, the comment
`# both: set by Vercel on every deployment; the release of an error report. Leave empty locally.`
and `VERCEL_GIT_COMMIT_SHA=` (check `env-example` requires it).

**Live check:** new `packages/server/test/live/sentry.live.test.ts`, shaped like
`packages/server/test/live/fx.live.test.ts` (skipped unless `ERP_LIVE=1`, and `it.skipIf` when
`SENTRY_DSN` is empty): posts one envelope of an error from a named function (message: a test event
of `pnpm test:live sentry`) to `envelopeUrl(dsn).url` and expects 200. No `docs/HUMAN_TODO.md` line
(TOBS06 writes it).

## Read

- `packages/server/src/middleware/report.ts`; `packages/server/src/adapters/scrub.ts`
- `packages/server/test/request-path/errors.test.ts` lines 100 to 145
- `packages/server/test/security/F-12-scrub.test.ts` lines 1 to 40
- `packages/server/test/live/fx.live.test.ts`; `tools/test/live.mjs`
- `.env.example` around `SENTRY_DSN=`; the first lines of `.env.test` and `.env.test.split`

## Owns

- `packages/server/src/middleware/report.ts` and a new parser file beside it
- `packages/server/test/request-path/sentry-envelope.test.ts`, `packages/server/test/live/sentry.live.test.ts` (new)
- `packages/server/test/security/F-12-scrub.test.ts` (the one assertion)
- `.env.example`, `.env.test`, `.env.test.split` (the lines above); `docs/DECISIONS.md` (`- TOBS01:` lines at the end)

## Do not change

- `packages/server/test/request-path/errors.test.ts` and `packages/server/test/connectors/leak.test.ts`:
  they must pass unchanged with the new envelope.
- `packages/jobs/**`, `packages/server-admin/**`, `apps/**`, `packages/server/src/app.ts`,
  `packages/server/src/routes/**`, `packages/server/src/adapters/scrub.ts` (callers are TOBS02 to
  TOBS04; the scrubber is shared); `packages/server/package.json`, `pnpm-lock.yaml`,
  `THIRD_PARTY.md` (no dependency, nothing copied); the frozen contract files, `tools/**`, `e2e/**`.

## Interfaces

- Keeps the signatures of `envelopeUrl`, `envelopeOf`, `reportError`, `type ErrorReporter`.
- Provides: an envelope in which a stack reaches Sentry only as parsed frames after its header, so
  TOBS02's `reportableError` (rebuilt header plus frame lines) sends only its own message and frames.

## Done when

Before any test: `pg_ctlcluster 16 main start`. Run `pnpm verify` and your new test file; leave the
longer combined runs to the gate.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/request-path/sentry-envelope.test.ts` passes (the seven cases)
- The gate's envelope check passes:
  `node -e 'console.log(require("./autobuild/plan.json").steps[0].checks[2])' | sh`
- `.env.test`, `.env.test.split` hold `SENTRY_DSN=`; `.env.example` holds `VERCEL_GIT_COMMIT_SHA=`;
  no `@sentry/` dependency, no DSN in the tree (checks 4, 5 and 7)
- `SENTRY_DSN= pnpm test:live sentry` ends without a failure (the case is skipped)

## Out of scope

- Who calls the reporter: TOBS02 to TOBS04. Breadcrumbs, user context, source maps, sampling,
  throttling (TOBS02). The documents: TOBS06.
