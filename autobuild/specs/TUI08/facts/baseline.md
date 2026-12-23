# Baseline `pnpm verify` before any code of this track (commit 507155d4 plus documents, 23 December 2026)

Exit 1 after 3,119 s in a 4-CPU container, agents reading beside it: 72,427 passed, 50 skipped, 4 failed.
Three at the 5 s limit: `packages/permissions/test/matrix/delegation.test.ts` ("nearly every role is covered"),
`packages/server/test/inbox/send/window.test.ts` (KINB5 "through the job"),
`packages/ads-wire-tiktok/test/harden/answers.test.ts` ("createAdGroup").
One that asserts a duration: `packages/ads-wire-tiktok/test/harden/files.test.ts` ("a file of 8 MB of leads is read in less than a second").
Each file run alone, three times, same commit and container (a planning agent reading beside it):
- `delegation.test.ts` 3 of 3; ads-wire-tiktok `answers.test.ts` 3 of 3.
- `window.test.ts` 2 of 3 (the same case, over 5 s once).
- ads-wire-tiktok `files.test.ts` 2 of 3 (another case of the 8 MB group: 1,085 ms against "less than a second").
So the last two are red now and then without this track's code even alone. They are not "3 of 3 alone": a report that
meets them says exactly that and points here; the closing of the track still needs exit 0.
