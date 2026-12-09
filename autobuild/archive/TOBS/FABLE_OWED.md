# Fable reviews owed, track TOBS

The reviews below would have run on Fable. They run on Opus at `high` instead, by an agent that
did not see the work, as the independent reviews of `docs/REQUIREMENTS.md` section 12. 

- TOBS02 (`@erp/jobs` reports: `reportableError`, `throttledReport`, final job failures, stray
  worker errors): Fable was to review the change as tenant isolation (job messages are withheld
  since T02AS17). It checks that no tenant value planted in a failing job's message, code, cause or
  multi-line text reaches a reporter, and that `queue.test.ts` still goes red when `scrub` is
  dropped. Commits: 33d00d7, 906c48a.
- TOBS03 (wiring of the reporter in `registerServerJobs` and `registerStaffJobs`; the T02A
  attack-5 cases of `packages/server/test/isolation/queue.test.ts` extended and made to wait for
  the exit): Fable was to confirm the K1 cases were only strengthened, and that a planted value
  reaches no Sentry body. It also runs `pnpm kpi:k1 --gate`. Commits: 4267236, 87adecb.
- TOBS04 (admin API `onError` and oRPC interceptor, both cron routes, sweep failures grouped per
  call): Fable was to confirm that a sweep job's or drain's error quoting tenant data reaches no
  Sentry body, and that the admin interceptor changes no answer and reports no 4xx. Commits: e2530c6, ad58c31.
