# TAS3S03a · What a sound is, and counting seconds

## Outcome

Two tools of the server, without a procedure yet: one reads from the bytes what kind of sound something is and how long it lasts, whatever the caller or a lying header says; the other adds an amount, not only one, to a person's daily sum, right to the last second when forty calls come at once.

## Read

- autobuild/SPEC.md: Q46.72 (kinds and limits), Q46.75 (the day's seconds)
- packages/server/src/adapters/speech.ts (`SoundType`), packages/server/test/voice/fixtures/ (TAS3S01)
- packages/server/src/files/detect.ts lines 1 to 20 and `sniff` (how `file-type` is used)
- packages/server/src/ai-limit.ts, packages/server/src/auth/rate-limit.ts lines 60 to 125; packages/config/src/limits.ts and its test; docs/HOWTO.md "Add a limit key"

## Owns

- packages/server/src/voice/sound.ts; the amount in packages/server/src/ai-limit.ts; packages/config/src/voice-limits.ts and its export
- packages/server/test/voice/{sound,counter}.test.ts, packages/config/test/voice-limits.test.ts
- `music-metadata` 13.6.4 in pnpm-workspace.yaml, packages/server/package.json, pnpm-lock.yaml (tools/checks/pins.mjs only if `pnpm check` asks)

## Interfaces

- **`readSound(bytes) → Promise<{ contentType: SoundType; seconds: number }>`**, else it throws `SoundError` with `code` `sound_kind`, `sound_long` or `sound_empty`. The packages are chosen: `file-type` (installed) names the container; `parseBuffer(bytes, undefined, { duration: true })` of `music-metadata` (MIT; tried here on Chromium's recordings, which
  carry no length: it measures them) gives `hasVideo` and `duration`. `file-type` calls WebM and MP4 `video/…`: with sound and no picture they are sound. A picture track, another kind, an unreadable file: `sound_kind`. No byte or no length: `sound_empty`.
- Limits, exported: 1,500,000 bytes and 120 seconds with one second of grace; more bytes or seconds is `sound_long`. Bytes are checked first. Seconds are rounded up, at least 1.
- **A length that lies:** WebM, OGG, MP4 and MP3 with more than 50,000 bytes per second they claim (400 kbit/s; a browser records 32, the best MP3 has 320) are `sound_kind`. So 1.5 MB must claim at least 30 seconds. The rest is caught by what the provider measures (TAS3S03b).
- **Counting an amount:** `countDailyKey(key, limit, at = new Date(), amount = 1): Promise<boolean>` adds all of `amount` or nothing. Beside it `fillDailyKey(key, limit, amount, at?): Promise<{ added: number; used: number }>` adds as much as still fits (`used` is the sum after it). Amount 1 keeps today's statement and behaviour exactly. Amounts are whole numbers from 1 to 3,600, else `RangeError`.
  Both use one statement on the same shared counter (`$5` true for filling). It was tried here on PostgreSQL 16 with 40 calls at once: 40 × 110 with limit 1,800 gave 16 allowed and 1,760 stored, three times of three; filling gave exactly 1,800; 5 ms for 120:

  ```sql
  with locked as materialized (
    select pg_advisory_xact_lock(hashtextextended('rate-limit:' || $1, 0)) as l),
  used as materialized (
    select coalesce(max(case when (x.v->>'expires_at')::timestamptz > now() then (x.v->>'value')::int else 0 end), 0) as n
      from locked left join lateral (
        select f as v from platform_api.auth_verification_by_identifier('rate-limit:' || $1 || left(locked.l::text, 0), 1, 0) f) x on true),
  room as materialized (
    select n, case when $5 then least($3, greatest($4 - n, 0)) when n + $3 <= $4 then $3 else 0 end as take from used)
  select r.n as used, r.take as added, max(h.count) as total
    from room r left join lateral (
      select c.* from generate_series(1, r.take) g(i),
        lateral platform_api.auth_counter_hit($1 || left('', g.i), $2) c) h on true
   group by r.n, r.take
  ```

  The lock comes first and the read depends on it, so the read sees what the call before it stored; the odd `left(…, 0)` make PostgreSQL run each part in that order and once per second. The lock ends with the statement. No new database function: that would change a frozen contract and the sign-in surface; say under `For the chain session:` that a function adding an amount is the better form if these counters get busy.
- **voice-limits.ts:** `VOICE_USER_DAY_SECONDS = { key: 'voice.user_day_seconds', default: 1800 }` and `voiceDaySecondsOf(limits)`, read like `configLimitsOf`: a positive whole number counts, anything else is the default. It is browser-safe; nothing in the client imports it. Not in the staff plan page (`UI deferred:`).

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S03a: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice packages/config/test`, then the tests of the present callers named below.
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S03a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S03a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S03a.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `sound.test.ts`: every fixture's kind and length; a renamed program, a text, a picture track, cut files, an empty one, 1,500,001 bytes, 121 seconds (taken) and 122 (refused; WAVs made in the test), 200 KB that claim one second; the code of each
- `counter.test.ts`: 40 calls at once of 110 with limit 1,800: 16 allowed **and the value stored is 1,760**; a refused call leaves the stored value as it was, also when it comes at the same moment; 40 fills at once store exactly 1,800 and their `added` sum to it; another key and another day have their own sum; calls with two or three arguments behave as before, on their own row
- `pnpm test packages/server/test/ai packages/server/test/inbox/ai packages/server/test/auth/census.test.ts packages/config/test` passes (the present callers of the counters)
- `pnpm check:licences` exits 0
- the report has the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. The statement works on the shared counters of the sign-in: check the lock key, that no other key can be read or raised, that a refused call stores nothing, and what a caller with amount 1 notices (nothing). Then try sounds that parse for long or lie about their length.
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S03a` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- The procedure, the feature key, quota and usage (TAS3S03b)
