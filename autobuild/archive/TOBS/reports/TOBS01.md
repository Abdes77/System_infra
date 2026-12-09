STATUS: DONE

- `pnpm verify`: exit 0 ("verify: ok", 502 files passed).
- `pnpm test packages/server/test/request-path ... F-12-scrub ... leak.test.ts`: 8 files, 71 tests passed (includes the seven cases of sentry-envelope.test.ts; errors.test.ts and leak.test.ts unchanged).
- Gate envelope check (plan.json steps[0].checks[2]): exit 0.
- `.env.test`, `.env.test.split` hold `SENTRY_DSN=`; `.env.example` holds the comment and `VERCEL_GIT_COMMIT_SHA=`. No dependency added, no DSN in tree.
- `SENTRY_DSN= pnpm test:live sentry`: 1 skipped, no failure.

Searched (rule 14): nothing installed parses V8 stacks; `stacktrace-parser` (MIT) would, but a new dependency is not this track's. Parser written in new `packages/server/src/middleware/stack.ts`; nothing copied; THIRD_PARTY.md untouched.

Deviations: the event `value` also drops message lines that look like stack lines (`    at Alice (x.ts:1:2)`), so the gate check (Alice must not reach the envelope) holds; recorded in DECISIONS. Eval lines yield the trailing location (`<anonymous>`).

Skipped: live post to Sentry needs ERP_LIVE=1 and SENTRY_DSN; no HUMAN_TODO line (TOBS06 writes it).
