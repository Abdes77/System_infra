# TOBXS04 review

No changes needed.

What I checked (diff 5d6100d..1df521a):

- **Correctness, `health/facts.ts`:**
  - `gatherReadinessFacts` never rejects.
  - The role check runs under the deadline, so `UnsafeDbRoleError` gives `role-unsafe` and any other error or the deadline gives `unavailable`. `pingDb` uses its own limit. When `database` is not `ok`, no queue is opened.
  - `migrationsPending` is `null`, with the comment.
  - Queue facts come only from existing `@erp/db/queue` code: `dispatchConfigured`, `dispatchDatabaseIds` and `openQueue({databaseId, env})`. They read `stats()` and `failures.list({state:'open', limit:100})`; 100 is `MAX_PAGE`, and the list is ordered `failed_at desc`, so the page holds the newest failures.
  - Lag is the largest of `due.oldestSeconds` and the four client queues; `staff` and `dead` are left out. Dead jobs count rows from the last hour whose queue is not `staff`, summed over the databases.
  - Every database is read under `Promise.allSettled`. Any rejection or deadline gives `null` for both facts and is logged once through `scrubError`.
  - Queue close: I traced each order in which the deadline and the opener can finish. The queue is closed exactly once: at the deadline if it is already open, otherwise when a late opener resolves. A late rejection is never left unhandled.
  - `missingConfiguration` applies only in production, through the exported `refusalApplies` (the optional `env` parameter keeps existing callers identical; recorded in DECISIONS). The names are logged and never returned in a response. `packages/server` contains no `_DATABASE_URL` string.
- **Route:** name `health-ready`, stage `open`.
  - One `createReadinessCache` per app.
  - Codes are added only when `secretMatches(givenSecret(...))` passes; that is the constant-time comparison in `cron.ts`, which is unchanged. An unset or empty `CRON_SECRET` lets no caller see the codes.
  - Every answer is `no-store`, with keys `status` then `codes`.
  - Nothing connects at import. `/api/health` is untouched, and `settingsRefusal` still runs first in `app.ts`.
- **Reuse:** none of the database check, queue count, token comparison or production predicate is implemented a second time. `addOverviews` is not imported. No existing deadline helper exists in `packages/*/src`.
- **Security:** an anonymous caller learns only ready or not ready. An unauthenticated caller can trigger at most one evaluation per app every 15 s. The K1 case checks hosts A, B and unknown, signed in or not, with and without the token. It checks that answers hold no ids, emails or sentinels of A or B, no secret and no setting name, and set no cookie.
- **Tests:** they assert real behaviour, and every brief item is covered:
  - one test per code, with and without the token;
  - wrong, empty and unset tokens;
  - 20 concurrent calls gather once, and a new gather starts at 15 s;
  - the 50 ms deadlines, and the late opener being closed;
  - the real gather, and `unsafeDbEnv('superuser')`;
  - production with a blank `AUTH_SECRET`.

  No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- **Commands run:**
  - `pnpm test packages/server/test/health packages/server/test/request-path/health.test.ts`: 41 passed.
  - `pnpm test:contract packages/server/test/isolation/health-ready.test.ts`: 1 passed.
  - `pnpm verify`: exit 0 (`verify: ok in 683.8 s`).

Minor note, not changed: if 100 or more open failures from the last hour sit in the `staff` queue, they can fill the one page and hide client failures. The brief accepts one page explicitly.
