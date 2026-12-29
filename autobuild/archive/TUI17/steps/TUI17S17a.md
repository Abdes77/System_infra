# TUI17S17a · A seeded workspace and the gallery pages

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S19.

## Outcome

After `pnpm seed` the workspace acme has a working inbox and schedule with believable, made-up leads, one of them with a long
conversation, and the gallery has a page for each of the three blocks. The browser tests of S17b stand on it.

## Read

- `tools/seed/index.mjs` lines 36 to 60, 95 to 180, 326 to 392 and 406 to 455; `tools/seed/crm-seed.test.ts`; `tools/seed/gallery.mjs` lines 94 to 170; `tools/seed/gallery.test.ts`
- `docs/BLOCKS.md` lines 127 to 138; `e2e/fixtures/gallery/README.md`; `e2e/README.md` lines 1 to 45
- `packages/api-contract/src/contract/inbox.ts`: `grep -n "bind:\|create:\|receive:"` and the lines around the hits; `packages/server/src/procedures/inbox.ts` and `schedule.ts` for the functions behind them; `packages/server/test/inbox/support.ts` lines 195 to 290 (`inboxTenant`, `addChannel`)

## Owns

- `tools/seed/index.mjs`: one block for acme (its feature overrides, the call) and the types the generic seed leaves out; `tools/seed/inbox-demo.mjs`, `tools/seed/inbox-demo.test.ts` (new); `tools/seed/crm-seed.test.ts` and `gallery.test.ts` where they list what is there
- `e2e/fixtures/gallery/{inboxLeads,inboxConversation,meetings}.json` (new); the row of acme in `e2e/README.md`

## Do not change

- `packages/**`, `templates/**`, `e2e/**` but the four files above, `playwright*.ts`. The seed of globex and the gallery's own workspace stay as they are but for the three pages.

## Interfaces

- acme gets by override `inbox.core`, `inbox.test`, `inbox.ai.reply`, `schedule.core`, `calendar.view`, merged as its neighbours do.
- **The generic seed fills every record type with ten invented records whose times are in 2030**: leads and bookings like that would stand above every real one for years, and conversations without a channel cannot be answered. For acme it leaves out `lead`, `inbox_conversation`, `inbox_message` and `schedule_booking`; `inbox-demo.mjs` makes them. A type with a **required** reference to one of them still finds a record (look at `seedOrder`; a test proves that every other type has its ten). globex keeps what it has.
- `inbox-demo.mjs`: binds inbox and schedule, creates one test channel, and makes about eight leads with messages (made-up names, addresses at `example.com`, several languages, one name in right-to-left script): unread and read, assigned and not, one draft of the AI, one failed message. **One lead has more than 50 messages** (60). Times are in the past hours and days, counted back from now. Hours on every weekday in a zone other than UTC; two coming meetings.
- It goes through the server's own functions (`commitChange`, the ingest path or the record store), never raw SQL on tenant rows; it may run twice and then makes nothing new; it never runs outside a local or test database (as the seed's other parts guard it).
- Gallery pages: settings each block accepts; the gallery's workspace has none of the new features, so its pages show what a block without its feature shows (nothing).

## Done when

- `pg_ctlcluster 16 main start; pnpm db:setup && pnpm seed && pnpm seed` ends well and the second run makes nothing new
- `pnpm test tools/seed packages/blocks/test/standard.test.ts` passes, with `tools/seed/inbox-demo.test.ts`: no seeded lead or booking of acme is in 2030 or later than the coming weeks, the four types come from the demo only, the long conversation has more than 50 messages, the second run adds nothing
- `pnpm test:e2e e2e/crm.spec.ts e2e/home.spec.ts e2e/navigation.spec.ts` passes (they read acme)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; no server is left running

## Out of scope

- Browser tests, scans, pictures (S17b).
