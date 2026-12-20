# TOBS01 review

## Problems found

1. **Serious (availability): `stripQueries` took quadratic time.** Its pattern
   `([A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s?#]*)[?#]\S*` was retried at every position. Measured on the
   step's code: a 200 kB message of `a` took about 20 s, `a://` repeated about 5 s, `ab://x/` about
   10 s. A 2 MB message would take many minutes. Every error message goes through it, and an error
   message can hold a whole request body (F-09); `scrub.ts` was made linear for this reason
   (F-12 test "2 MB text ... linear time"). This would have blocked the server's event loop.
   **Changed:** `stripQueries` in `packages/server/src/middleware/stack.ts` now splits the text
   into runs of non-space characters. For each run it cuts at the first `?` or `#` after the run's
   first `<scheme>://`, where the scheme must contain a letter. This is a linear scan, and the
   results are the same as before (for example, `x1https://…?q` keeps `x1https://…`, and a `?`
   before the URL stays). **Test:** "builds the envelope of a 2 MB message in linear time"
   (5 shapes, under 2 s each), with checks that the results did not change.
2. **Serious (privacy): the header cut could begin inside the message.** When the stack did not
   start with `name: message` (for example, `name` changed after the stack was taken), the fallback
   dropped lines only up to the *first* line that held the message's last line. A short last line
   (`S`) also appears in `Error: SELECT`, so the lines of a multi-line message that came after it
   became frames. Reproduced with the step's code: `    at Alice (x.ts:1:2)` from the message was
   sent as the frame `{ filename: 'x.ts', function: 'Alice' }`. This is exactly the case the brief
   forbids. **Changed:** the search for that line now starts at the message's own line count minus
   one, because the header has at least as many lines as the message. **Test:** "never sends a
   message line when the header does not start with the name".
3. **Minor (test honesty):** case 4 checked only `abc&` because the random event id can contain
   `abc`. **Changed:** it now also asserts that the event's `value` contains no `abc`.

## Checked, no change needed

- Event shape: `type`/`value`; `stacktrace` only when frames were parsed; no stacktrace for a thrown
  non-Error; `extra` gone; `release` trimmed and read on each call; no `server_name`. Signatures
  of `envelopeUrl`, `envelopeOf`, `reportError` and `ErrorReporter` are unchanged; sending (DSN,
  headers, 5 s timeout) is unchanged.
- Frame rules: `async ` dropped, `<anonymous>`, `file://` and `?`/`#` removed from filenames, eval
  locations, `in_app` for `node_modules` and `node:`, oldest first, at most the 50 newest. Function
  names and filenames go through `scrubSecrets` and `stripQueries`.
- `stripQueries` lives in the new `stack.ts` beside `report.ts` (the brief allows a parser file
  there), not in the shared `scrub.ts`. Only `report.ts` calls `fetch` in `src`.
- The `F-12-scrub.test.ts` diff changes only the one assertion. `errors.test.ts` and
  `leak.test.ts` are unchanged and pass. The `.env*` lines and the three `- TOBS01:` decisions at
  the end of `docs/DECISIONS.md` are present. The live test is shaped like `fx.live.test.ts`.
- No dependency was added, nothing was copied, and `THIRD_PARTY.md` is untouched (rule 14: the
  parser is the step's own code). No frozen contract file (`packages/*/test/contract/**`,
  `docs/contracts/**`) was changed.

## Commands run

- `pnpm test packages/server/test/request-path/sentry-envelope.test.ts` (with F-12): 14 tests passed.
- Gate check `steps[0].checks[2]`: exit 0.
- `pnpm test packages/server/test/request-path packages/server/test/security/F-12-scrub.test.ts packages/server/test/connectors/leak.test.ts`: 8 files, 73 tests passed.
- `SENTRY_DSN= pnpm test:live sentry`: 1 skipped, no failure.
- `pnpm verify`: exit 0 ("verify: ok").
