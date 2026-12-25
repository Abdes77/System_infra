One problem found and fixed. The step's "Done when" items hold.

Verify: exit 0 in 1712 s

This was the second full run after the fix. The first ended with exit 1 after 1876 s: one test of 62,390, `packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 on every procedure except those marked lockExempt", passed its 5 s limit. It calls every procedure in turn and does not use this step's code. Alone it passed, and in the second run too. Nothing was changed between the two runs.

## Fixed

- **A 65 KB file could take 280 MB of memory (medium, denial of service).** `packages/server/src/voice/sound.ts` left the parser's own memory limit of 64 MB in place. An MP3 with a compressed ID3 tag that unpacks to 60 MB took 282 MB, stopped the process for 0.4 s, and was then taken as a sound of 2 seconds. 22 such tags in 1.3 MB took 421 MB.
  - `readSound` now sets `maxMemoryAllocation` to 1,500,000 bytes, the size of the largest file it reads. The first file now takes about 1 MB more memory and 16 to 34 ms instead of 832 ms, and is still read as a sound. An MP3 with an 80 KB cover picture is still taken.
  - New test in `packages/server/test/voice/sound.test.ts`: "a small file whose tag unpacks to 60 MB is read without unpacking it". It counts the unpacked bytes. Without the fix it fails with 60,000,000.
  - One line added to `docs/DECISIONS.md`.

## Not fixed

- **A WAV with 800 small compressed tags still takes about 270 MB** until the 2 s limit ends it with `sound_kind`. The parser's limit is per tag, and it has no option to skip tags or to limit them together. A lower limit per tag would not help and would refuse honest files with a cover picture. TAS3S08 (hostile sound) should decide whether this needs more.
- **An OGG with a second part of video after its sound is taken as sound.** Only the first part is counted. A picture track beside the sound is refused (tried). An MP3 or OGG with other bytes behind it is also taken; the limit of 50,000 bytes per second applies to it.

## Checked

- **The counter.**
  - The lock key is `rate-limit:` and the full key, and no other code uses it. The row is read by equality and written through `auth_counter_hit`, so no other key can be read or raised.
  - The read after the lock sees the stored value of the call before it. A refused call stores nothing.
  - Callers with two or three arguments run the same statement as before, on the same row.
- **Speed of the counter.** 40 fills at once with limit 1,800 took 74 to 143 ms, and one call of 3,600 took 0.2 s. The time grows faster than the sum when large amounts come at once: 14,400 seconds in calls of 3,600 took 2 s, and 100 calls of 3,600 with a limit of 1,000,000 did not finish in 2 minutes.
- **Hostile sounds.** About 30 files made for this, up to 1.5 MB (ASF, PNG, ZIP, GZIP, ID3, MP3, MP4, OGG, WAV, WebM). With the fix none stopped the process for more than 22 ms, and all ended within 2.3 s.
- **Limits, errors, configuration.** The codes match the brief. `SoundError` carries nothing of the sound. `voiceDaySecondsOf` reads like `configLimitsOf`.
- **The builder's deviations** (`parseBlob`, seconds rounded up, no sound track is `sound_kind`) are sound and recorded.
- **Tests, duplicates, licences.** The tests assert real behaviour. There is no second implementation, no copied file and no change to a frozen contract file.

## Run by the reviewer

- `pnpm test packages/server/test/voice packages/server/test/ai packages/server/test/inbox/ai packages/server/test/auth/census.test.ts packages/config/test`: 78 files, 2,084 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok. `pnpm check:licences`: exit 0, 816 packages.
- The full `pnpm verify`, as above. My scripts for the hostile files and timings are deleted. The log of the failed first run is `.tmp/tas3/verify-TAS3S03a-review-run1.txt`.

## For the chain session

- **TAS3S03b:** its brief counts the day's seconds with `countDailyKey`. For a sound of 1 second that is the old count of calls: no lock, and a refused call is counted. 100 single counts at the same moment as 100 fills of 50, limit 1,800, allowed 1,801 seconds and stored 1,867. Use `fillDailyKey(key, limit, 1)` there, as the builder's report says.
- If a workspace's `voice.user_day_seconds` is raised to several hours, the database function that adds an amount in one step is worth building.
