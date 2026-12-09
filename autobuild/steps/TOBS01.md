# TOBS01 · Stack frames and release in the Sentry envelope, with its unit tests and a live check

## Outcome

The owner's Sentry project (`vanyre-group/vanyre-server`) receives our errors, but shows no stack
frames: `packages/server/src/middleware/report.ts` puts the stack only into `extra.stack` as text.
After this step `envelopeOf` sends the stack as Sentry's structured frames, and the release (the
git commit) the error happened in, so an issue in Sentry points at a line of our code in a known
build. The reporter keeps building and posting the envelope itself with `fetch` (no Sentry SDK:
its packages fail `pnpm check:licences`, and the spec forbids it). Nothing else in the reporter
changes: `envelopeUrl`, `reportError`, the DSN handling, the headers, the 5-second timeout and the
scrubbing of the message stay exactly as they are.

**The event** built by `envelopeOf(error, requestId, dsn)` becomes:

- `exception.values[0]` = `{ type, value, stacktrace? }`. `type` and `value` as today
  (`err.name`, `scrubSecrets(err.message)`). `stacktrace` = `{ frames }`, present only when at
  least one frame was parsed; an error without a `stack` (or whose stack has no parsable frame)
  gets no `stacktrace` key at all, never an empty list.
- A thrown value that is not an `Error` is still reported as today (type `Error`, value
  `scrubSecrets(String(value))`), but **without** a stacktrace: the `new Error(...)` made inside
  the reporter would only show the reporter's own frames.
- **`extra.stack` is no longer sent** (drop `extra` entirely if nothing else is in it). The frames
  replace it, and the raw stack text starts with the message, which TOBS02 withholds for job
  errors: no line of `err.stack` may reach the envelope except through a parsed frame.
- `release`: `process.env.VERCEL_GIT_COMMIT_SHA`, trimmed, when it is set and not empty; the key
  is absent otherwise. Read at each call, like `SENTRY_DSN`. Add `VERCEL_GIT_COMMIT_SHA=` with a
  one-line comment ("set by Vercel on every deployment; the release of an error report") to
  `.env.example` next to `SENTRY_DSN` (check `env-example` in `pnpm verify` requires it).
- No `server_name` key, ever (it is absent today; a test keeps it so).
- Everything else (`event_id`, `timestamp`, `platform`, `level`, `environment`, `tags.requestId`,
  the envelope header and item header) unchanged.

**Frame parsing** of `err.stack` (Node's V8 format; one line per frame, newest first):

- Only lines of the form `    at <function> (<location>)` or `    at <location>`, where
  `<location>` ends in `:<line>:<column>`, are frames. Every other line (the message lines at the
  top, `at Array.map (<anonymous>)`, `at new Promise (<anonymous>)` and any line without both
  numbers) is skipped, never sent in any form. An `eval at …` location: take the outermost
  `<file>:<line>:<column>` that ends the line, or skip the line; never send the text between.
- `function`: the name as written, without a leading `async ` (keep `new Foo`, `Object.<anonymous>`,
  `Foo.bar [as baz]`); `<anonymous>` when the line has no name. `filename`: the location without
  `:<line>:<column>`; a `file://` URL becomes its path (`fileURLToPath`, or the path part when that
  throws); everything from the first `?` or `#` on is removed (no query values in paths). Both go
  through `scrubSecrets`. `lineno`, `colno`: integers.
- `in_app`: `false` when the filename contains `/node_modules/` or starts with `node:` (Node's
  internals), `true` otherwise. (The spec names only `node_modules`; Node's internals are not our
  code either: write this in `docs/DECISIONS.md`.)
- Order: oldest first, as Sentry expects, so the frame that threw is the **last** one.
- At most 50 frames (keep the 50 newest).

Put the parser in `report.ts` or in a new file beside it (for example
`packages/server/src/middleware/stack.ts`); only `report.ts` may call `fetch` (it is the entry of
`tools/checks/egress-allow.json`, and `pnpm check` fails a `fetch` anywhere else).

**Rule 14 of `autobuild/RULES.md` applies** (the parser is not specific to this product): look
first for an installed package, then for a maintained one on npm (for example
`stacktrace-parser`, MIT), then for a file on GitHub, under the licences rule 14 allows; never
`@sentry/*` as a dependency (the spec), nothing from n8n or the projects of `docs/SPEC.md`
section 4. A copied file keeps its copyright notice and gets its row in `THIRD_PARTY.md`; an
installed package needs `pnpm check:licences` to pass. A dozen lines of your own regular
expression are fine when nothing fits. Say in the report what you searched and what you used.

**Tests** (new file `packages/server/test/request-path/sentry-envelope.test.ts`; parse the third
line of the envelope as the event):

1. frames are parsed and ordered: an error made in a named inner function called by a named outer
   one has both, the inner one last, each with `filename`, `function`, `lineno`, `colno`, `in_app`;
2. a hand-written stack (`error.stack = 'Error: x\n    at a (/app/node_modules/lib/i.js:1:2)\n …'`)
   gives `in_app` false for `node_modules` and `node:internal/…`, true for `/app/src/x.ts`; a
   `file:///app/src/x.ts?v=1#h` location becomes `/app/src/x.ts`; an `async` prefix is dropped;
   a line without a name gives `<anonymous>`;
3. unparsable lines are skipped: a stack whose message spans several lines and holds text such as
   `SELECT … WHERE email = 'a@b.co'` and a line `    at weird` sends none of that text;
4. scrubbing: an address, a 64-hex token, URL credentials and a `sk_live_…` key in the message,
   in a function name and in a filename appear nowhere in the envelope;
5. `release` equals the variable when set (`vi.stubEnv`), is absent when unset or blank;
6. no `server_name`; no `extra.stack`;
7. an error without a stack (`stack` set to `undefined`) and a thrown string: no `stacktrace`.

`packages/server/test/security/F-12-scrub.test.ts` ends with
`expect(envelope).toContain('at somewhere (file.ts:1:1)')`, which held only because the raw
stack was sent. Replace that single assertion with one that the frame
`{ filename: 'file.ts', function: 'somewhere', lineno: 1, colno: 1 }` is in the event's frames
(it still proves that what is not secret stays); change nothing else in that file and say why
in the report. The existing tests of `errors.test.ts` must keep passing unchanged.

**Live check**: new `packages/server/test/live/sentry.live.test.ts`, in the shape of
`packages/server/test/live/fx.live.test.ts` (skipped unless `ERP_LIVE=1`; `pnpm test:live sentry`
sets it). With `SENTRY_DSN` from the environment it posts one envelope of an error made in a named
function (the message says it is a test event of `pnpm test:live sentry`) to
`envelopeUrl(dsn).url` with `fetch` and expects status 200. It skips itself (`it.skipIf`) when
`SENTRY_DSN` is empty. This machine has no DSN and cannot reach Sentry: the gate skips it; do not
add a `docs/HUMAN_TODO.md` line (TOBS05 does).

## Read

- `packages/server/src/middleware/report.ts` (all of it, 60 lines)
- `packages/server/src/adapters/scrub.ts` (`scrubSecrets`)
- `packages/server/test/request-path/errors.test.ts` lines 100 to 145 (the reporter's tests today)
- `packages/server/test/security/F-12-scrub.test.ts` lines 1 to 40
- `packages/server/test/live/fx.live.test.ts` (shape of a live test); `tools/test/live.mjs`
- `.env.example` around `SENTRY_DSN=`

## Owns

- `packages/server/src/middleware/report.ts`, and a new parser file beside it if you make one
- `packages/server/test/request-path/sentry-envelope.test.ts` (new)
- `packages/server/test/live/sentry.live.test.ts` (new)
- `packages/server/test/security/F-12-scrub.test.ts`: the one assertion named above
- `.env.example`: the one line above
- `packages/server/package.json` and `pnpm-lock.yaml` only if you add a parser package;
  `THIRD_PARTY.md` only for a copied file
- `docs/DECISIONS.md`: lines `- TOBS01: …` at the very end (at least the `node:` frames)

## Do not change

- `packages/jobs/**`, `packages/server-admin/**`, `apps/**`, `packages/server/src/app.ts`,
  `packages/server/src/routes/**`, `packages/server/src/adapters/scrub.ts`: the callers are TOBS02
  and TOBS03; the scrubber is shared and stays as it is.
- The frozen contract files (`docs/contracts/**`, `packages/*/test/contract/**`,
  `tools/contract-*.json`), `tools/**`, `e2e/**`: the track changes no contract and no check.

## Interfaces

- Keeps: `envelopeUrl(dsn)`, `envelopeOf(error, requestId, dsn): string`,
  `reportError: ErrorReporter`, `type ErrorReporter = (error, { requestId }) => void | Promise<void>`
  with the same signatures.
- Provides to TOBS02 and TOBS03: an envelope in which an error's stack reaches Sentry only as
  parsed frames, so a caller may hand over an `Error` whose stack header was rebuilt (TOBS02's
  `reportableError`) and nothing but its frames and its `message` is sent.

## Done when

Before any test: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/request-path packages/server/test/security/F-12-scrub.test.ts`
  passes, with the seven cases above in `sentry-envelope.test.ts`
- The gate's envelope check passes:
  `node -e 'console.log(require("./autobuild/plan.json").steps[0].checks[1])' | sh`
  (an error from a named inner function: frames, inner last, `release` from the variable, no
  `server_name`, no `extra.stack`, address scrubbed; without the variable no `release`; without a
  stack no `stacktrace`)
- No `@sentry/` dependency in any `package.json`; no DSN in the tree (checks 3 and 4 of this step)
- `pnpm test:live sentry` without `SENTRY_DSN` ends without a failure (the case is skipped)

## Out of scope

- Who calls the reporter (the admin API, the cron routes, the job runner, the workers): TOBS02 and
  TOBS03.
- Breadcrumbs, user context, source maps, sampling, the Sentry SDK; any change to `reportError`'s
  sending or to `scrubSecrets`.
- The documents: TOBS05.
