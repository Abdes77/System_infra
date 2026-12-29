STATUS: DONE

Verify: exit 0 in 1631 s

Built: `readSound` and `SoundError` (`packages/server/src/voice/sound.ts`), the amount of `countDailyKey` and the new `fillDailyKey` (`packages/server/src/ai-limit.ts`), `VOICE_USER_DAY_SECONDS` and `voiceDaySecondsOf` (`packages/config/src/voice-limits.ts`), and `music-metadata` 13.6.4. Nothing calls them yet.

**The sound is not read with `parseBuffer`, as the brief says, but with `parseBlob` of the same package** (first point under Deviations): `parseBuffer` let one 1.5 MB file stop the whole server for 5 to 6 seconds.

## Done when

- **`sound.test.ts`** passes, in `pnpm test packages/server/test/voice packages/config/test/voice-limits.test.ts`: 4 files, 83 tests. It covers:
  - Kind and length of the six sound fixtures (each about 1.5 s, counted as 2), a recording without a length (measured: 7 s), and WAVs of 0.01, 3 and 3.001 s (1, 3 and 4).
  - `sound_kind`: two renamed programs, a text, zeros, FLAC, AVI, `picture.webm`, sound with a picture track, a WebM without a track, an MP4 whose only track is a picture.
  - Cut files, with the code of each. After 8 bytes all are `sound_kind`; after 40 bytes too, except the WAV (`sound_empty`). An MP4 cut anywhere is `sound_kind`, half an OGG is `sound_empty`, half a WAV is half as long.
  - `sound_empty`: no byte, or no length.
  - `sound_long`: 1,500,001 bytes (1,500,000 are read), a WAV of 122 s and one of 121.01 s (121 s are taken), a header that claims two hours.
  - A lying length: 200 KB that claim one second are `sound_kind`. For WebM, OGG, MP3 and MP4 claiming 2 s, 100,000 bytes are taken and 100,001 are not. 1.5 MB that claim 29 s are refused, 30 s are taken.
- **`counter.test.ts`** passes, in the same run:
  - 40 calls at once of 110 with limit 1,800: 16 allowed, 1,760 stored.
  - Refused calls leave the value as it was: 20 at once on a stored 60, and 29 that do not fit at the same moment as one that does (stored exactly 100). A refused first call stores no row.
  - 40 fills at once store exactly 1,800 and their `added` sum to it; also when fills and counts are mixed.
  - Another key and another day have their own sum; keys that look alike (`%`, a quote, upper case) do not touch each other.
  - Two or three arguments: same answers, same row id and identifier as before, a refused call still counted. 40 at once with limit 16: 16 allowed, 40 stored.
  - Amounts 0, -1, 1.5, 3,601, NaN and Infinity are a `RangeError` and store nothing.
- **`pnpm test packages/server/test/ai packages/server/test/inbox/ai packages/server/test/auth/census.test.ts packages/config/test`**: 75 files, 2,012 tests passed.
- **`pnpm check:licences`**: exit 0, `licences ok: 816 packages`.
- **Verify**: the line at the top. 1,582 test files passed and 26 skipped. `--only typecheck`, `--only lint` and `--only check` each passed before it; `check` first failed at `pins` and passed once the pin was added. No code or test changed after the full run.

Tried outside the tests, with scripts that are deleted again: 17,500 fixtures with random bytes changed gave only valid answers or a `SoundError`, none slower than 12 ms. Six more hostile files of up to 1.5 MB (OGG page marks, MP4 fragments, ID3 tags, ID3 frames, compressed ID3 frames, WAV chunks) ended within 1.8 s; the longest stop of the process was 0.2 s (ID3 frames).

Deviations:
- **`parseBlob` over a small `Blob` of our own instead of `parseBuffer`.** `parseBuffer` never pauses: empty WebM elements kept the process busy for 2.7 s, an MP3 header followed by `0xff` for 5 to 6 s. Now other requests get their turn about every 10 ms (longest stop seen on these two files: 77 ms), and the parser is ended after 2 s of its own work with `sound_kind`. Time spent waiting for other requests does not count, so 40 recordings of 120 s at once are all taken. The fixtures and a 120 s recording give the same kinds and lengths either way; a 120 s recording takes about 0.1 s.
- **Bytes per second are measured against the rounded-up seconds**, the number that is counted. Otherwise a very short sound would be refused for the size of its header.
- **A file without a sound track is `sound_kind`** even when its header names a length. The brief names only the picture track.
- **The statement has casts, and `used` is the sum after the call** in SQL already. The lock key, the order and the two functions are the brief's.
- **Outside "Owns"**: `tools/checks/pins.mjs` (`pnpm check` asked for it) and one line in `packages/server/test/auth/census.json`, which lists the calls that reach the sign-in tables (`countAmount`).

Still possible, and left to the provider's measurement as the brief says:
- Up to 50,000 bytes for each second claimed are believed: a WebM or MP3 of 45 KB can claim 1 s and hold about 11 s at 32 kbit/s. A cut WebM or MP3 keeps the length its header names.
- A WAV can name too few samples in its `fact` chunk, and WAV has no rule for bytes per second.

Skipped: none.

UI deferred: the limit `voice.user_day_seconds` (default 1,800) in the plan tab of the staff app (`apps/admin/src/views/tenants/plan.tsx`), raised per workspace with `overrides.setLimit`.

Existing code (rule 14): `file-type` was installed; `music-metadata` (MIT) was named by the brief, so nothing else was searched. No file was copied.

For the chain session:
- A database function that adds an amount in one step is the better form if these counters get busy. The present statement calls `auth_counter_hit` once per second added and holds a lock on the key meanwhile. It was not built because it changes a frozen contract and the sign-in surface.
- **TAS3S03b: `countDailyKey` with amount 1 is not exact.** It keeps today's behaviour: no lock, and a refused call is counted, so a one-second sound at the limit stores 1,801. Use `fillDailyKey(key, limit, 1)` for a single second.
