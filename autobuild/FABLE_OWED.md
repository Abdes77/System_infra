# Fable reviews owed (one list for the whole build)

The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T10P | T10PS03 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T10P | T10PS09 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S17 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |

## Track TOBS (this run; moved into the table above at closing)

The reviews below would have run on Fable. They run on Opus at `high` instead, by an agent that
did not see the work, as the independent reviews of `docs/REQUIREMENTS.md` section 12. Their
commits are filled in at closing.

- TOBS02 (`@erp/jobs` reports: `reportableError`, `throttledReport`, final job failures, stray
  worker errors): Fable was to review the change as tenant isolation (job messages are withheld
  since T02AS17). It checks that no tenant value planted in a failing job's message, code, cause or
  multi-line text reaches a reporter, and that `queue.test.ts` still goes red when `scrub` is
  dropped. Commits: to fill at closing.
- TOBS03 (wiring of the reporter in `registerServerJobs` and `registerStaffJobs`; the T02A
  attack-5 cases of `packages/server/test/isolation/queue.test.ts` extended and made to wait for
  the exit): Fable was to confirm the K1 cases were only strengthened, and that a planted value
  reaches no Sentry body. It also runs `pnpm kpi:k1 --gate`. Commits: to fill at closing.
- TOBS04 (admin API `onError` and oRPC interceptor, both cron routes, sweep failures grouped per
  call): Fable was to confirm that a sweep job's or drain's error quoting tenant data reaches no
  Sentry body, and that the admin interceptor changes no answer and reports no 4xx. Commits: to
  fill at closing.
