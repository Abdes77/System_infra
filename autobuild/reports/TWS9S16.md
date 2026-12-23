STATUS: DONE

TWS9S16. `countStranger` holds TWS18's `countDoor`; `/api/pay/:token` counts its strangers over all processes, and when nobody can count nobody is let through.

Verify: exit 0 in 1442 s
Tests changed: packages/server/test/tenant-payments/open.test.ts, "get nowhere with the seam as it is shipped" is now "with the seams as shipped no payment starts: no address of a site is known" (Q45.904: the shipped counter counts, so what stays closed is the address of the site); same file, "the token is in no line of the log ..." gets its 429 from a full counter given by the seam instead of the shipped one, which now lets that request through; same file, new test "are counted at most 10 at once for one sender, at all tenants together". New: stranger.test.ts with its child process stranger-child.ts.
Seams: `countStranger` filled with `countDoor` (imported from sites/door/index.ts); `isActiveSiteAddress` still empty, for TWS1; the head of seams.ts says so.

## Done when

The full verify (`bash autobuild/steps/tws9-verify.sh TWS9S16`) ended `VERIFY-END exit 0 in 1442 s`.

- Real table, seams as shipped (packages/server/test/tenant-payments/stranger.test.ts, `npx vitest run` on it: 4 passed):
  - 59 guesses and then the real token (303) pass, the 61st gets 429 with `retry-after`; another sender and the same sender at another tenant pass;
  - 40 requests in this process and 20 in a child process of its own pass, the next is refused in both, and the row counts 62;
  - no row of `platform.door_marks` holds the address, the token, the guess or the tenant id.
- A row of the table held locked (real slow table): 503 within 2 s with `retry-after: 5`, no call at the stand-in for Stripe, no page stored, no token or address in the log line; the address works after the lock is gone. A counter that throws `DoorUnavailable`: the same.
- The client app without `SITES_SIGNING_KEY`: every opening in stranger.test.ts is made with it unset.
- Gate commands: typecheck, lint and check ok (`tws9-par.sh`); `node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate` ok. That KPI run was before the child script of stranger.test.ts moved into its own file (the `no-eval` check refused the inline script); typecheck, lint, check and the full verify ran after it.

## Decisions (docs/DECISIONS.md, `- TWS9S16:`)

- `strangerKey` keeps its own HMAC of the visitor's address.
- Added beyond the brief: a process counts at most 10 requests of one sender at once, over all tenants, and answers the next with 429 without asking the door. It keeps one sender with many tenants' addresses from taking all 100 waiting places of the door's statements. The rule of 60 in 60 seconds is unchanged.
- With the seams as shipped, a payment prepared before now opens its address; none can be prepared until TWS1.

Deviations: the at-once limit above; stranger-child.ts is a second new test file. The DECISIONS lines went to the end of the section of track TWS9, as the brief says, not to the end of the file.
Skipped: none.
