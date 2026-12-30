# Closing of track TADY: readings and two repairs (30 December 2026)

- Full `pnpm verify` on 5eb2ef88f8 (main 287ac68c80 in it): exit 1 in 5,939 s; 151,963 passed, 92 skipped, 1 failed:
  `packages/ads-wire-google/test/media.test.ts` (stack overflow in main's `test/fields.ts:50`, orders 1040 to 1053).
  Alone it passed, 24 of 24. The run counts as red.
- `pnpm test:e2e` on the same head: 251 passed.
- KAD15 broke off twice. First: the sign-in rate limit answered the webhook 429, because the tool's events named no
  address (TADY-F8). The tool now gives each event an address of its own. Then: `readInvoiceFacts` threw when a draft
  was deleted between reading it and listing its payments. No money was touched; the job failed for that invoice and
  read it again later. Repaired in `sync.ts`, with a test that failed on the old code.
- Independent review of both (by an agent that did not do the work): sound; three small remarks, all taken: only a
  draft counts as gone, a test for the opposite case, and the 150 days in TADY-F8.
- After the repair: tests of `packages/server/test/advertising/funds` 1,616 passed; typecheck, lint, check exit 0.
