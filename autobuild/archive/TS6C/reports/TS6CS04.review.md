Two problems found and fixed, one small hardening.

## Problems

1. **`staleCopies` could name a database that has a fresh copy (medium, correctness).** It took `latestCopy`, which returns the newest daily
   copy and looks at a monthly one only when no daily copy is left. On the first of a month a run may write the daily copy and fail on the
   monthly one; `backupDatabase` then takes the monthly copy in a later run of that day, hours newer. The brief asks for the newest complete
   copy. `tools/backup/fresh.mjs` now also looks at the newest complete monthly copy, still through `latestCopy`, reading sidecars only.
   New case in `tools/backup/test/fresh.test.ts`.
2. **Part of a password could be printed for a malformed list (low, security).** With `main=postgres://u:x,part=y://@host/a` (a password with
   an unencoded comma, `=` and `://`) the message named entry `"part"`. The builder had closed this only for texts without `://`.
   `parseDatabases` now always gives the number of such an entry. No existing test or runbook line pins the old text. The list is added to
   `sources-malformed:`.
3. **A sidecar holding `null` made `staleCopies` throw a `TypeError` (low),** so no other database was judged. It now counts as a copy without
   a readable time, reported with `takenAt: null`; so does an unreadable time, which was returned as it stood. New case in `fresh.test.ts`.

One line added at the end of `docs/DECISIONS.md` for 1 and 2. No frozen contract file changed.

## What was checked and is right

- Every text that reaches `log` in the three commands goes through a cleaner built from `backupSecrets` before anything is parsed, and rebuilt
  with the `secrets` of `backupSources`. A throwaway probe ran the three commands over 20,000 lists with odd passwords: 4 leaked before fix 2
  (all of that form), none after it.
- An entry with `error`: the others are copied, verified or restored, exit 1, no heartbeat. `backup:verify` cannot compare its scratch database
  with such a source, but still empties only a database without tables or with its own marker.
- `backup:restore` without `BACKUP_DATABASES` goes on with `--name`; a malformed list is still refused.
- `secretsOf` and `BackupError` exist once and are still exported where they were. No import cycle.
- Each tag has a test that proves its sentence. No existing test changed.

## Not changed

- A sidecar that is not JSON at all makes `staleCopies` reject: a loud failure, but the databases after it are not judged. TS6CS12 gives the
  function its command and should turn a rejection into exit 1.

## Commands run

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS04`: ok (new files 0.3 s of 10 s). `report TS6CS04`: ok, run before fix 2.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last change.
- The two new cases of `fresh.test.ts` fail on the builder's `fresh.mjs` and pass now.
- No full `pnpm verify`, as section 4 of `TS6C-common.md` says.
