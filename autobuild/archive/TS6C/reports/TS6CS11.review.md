# TS6CS11: review

## Found and repaired

1. **SHOULD: a real deadlock between the look, a sign-up and a second closer.** The builder called it conceivable
   and not reproduced; it is reproduced now, with staff as the second closer. The placement trigger waits for its
   candidate (`for share`); when that one was closed meanwhile, the sign-up keeps the row lock although the row no
   longer fits, and asks for the next candidate in order of tenants, not of ids. The look holds that one and waits for
   the first. PostgreSQL ends one of the two after 1 s, which could be the sign-up. The second closer can also be
   another look, and one call judges two databases at once.
   Repaired in `packages/server-admin/src/databases/capacity.ts`: the look waits at most 500 ms for a row lock,
   gives its locks back and tries again, three times at most (`55P03`, `40P01`, as `logs-switch.ts` does).
   Test: "a sign-up that holds a row staff just closed ...". With a long wait and no retry it fails.
2. **SHOULD: a full shared database that does not answer kept taking new tenants.** It was judged only after a
   successful size read, but its tenants are counted on the platform. It is now judged after a failed read too, once
   in the hour, by its tenants and its last known size. Without an admin credential it stays left out, as the brief says.
   Test: "capacity-full-tenants: a shared database whose size read fails ...". It fails on the builder's code.
3. **MINOR: a key ring that does not parse wrote one console line per database in every call.** The report was
   throttled, the line was not. Now one line per call; asserted in the existing key ring case, which fails on the
   builder's code.

Two lines in `docs/DECISIONS.md` record 1 and 2. No frozen contract file was changed by the step or by this review.

## The brief's question: staff, a new tenant and the look in the same second

- What stands in the row: the look reads `accepts_new`, state, limits and size again under its lock, so a change staff
  committed first is respected. If staff open a database after the look, it stays open until the next hour; still 90 % full,
  it is then closed again unless it is the last open one (recorded by the builder).
- The tenant count is read once at the start of a call, so a tenant placed in that second counts an hour later.
- Deadlock: see 1. The sign-up now goes through and the look tries again. If three attempts are not enough, the
  look reports it and judges the database at the next hour.

## Checked, no change needed

- Hour cursor, order, cut-off, failed ones last, at least one database per call, two at once; the time stored is the read's.
- "Last open one" and "90 % full" are written once and shared with the alert rule; the rule reads platform tables only.
- Nothing sets `accepts_new` to true; a dedicated database is never closed.
- The reserve of 3 s, the seam, and every test that calls the cron route: each has a list of databases or `capacityTick: false`.
- No URL, key or raw error text in a log line or report. No copied code, no duplicate implementation.
- `alert-last-open:` stands in `capacity.test.ts` instead of test/fleet, for its scratch platform: accepted.

## Left as it is

- Which databases failed in the hour is kept in process memory, as the brief allows. When each call runs in a new process
  with its deadline spent, a never measured database that hangs is tried first every time.

## Commands

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS11`: ok, new test files 1.3 s (limit 10 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `vitest run packages/server-admin/test`: 1260 passed, 7 skipped, 0 failed.
- No full `pnpm verify`, as section 4 of `TS6C-common.md` says.
