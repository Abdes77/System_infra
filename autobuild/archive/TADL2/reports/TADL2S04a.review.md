# TADL2S04a: review

Reviewed `8ce82edad..c61fb2d0d` against the brief, Q41.1503, Q41.1504 and LinkedIn's pages. The speaker reads all 72
fixtures as it should. It was kinder than LinkedIn in two places, one part of what it hears was not proved, and one
sentence of the builder's report says too much.

## Found and changed

1. **Medium, kinder than LinkedIn.** A language to reach was heard without its URN: `interfaceLocales: ["en_US"]` came
   back as `en`. A wire that lost `urn:li:locale:` would not have been found. `hear` now refuses it.
2. **Low, kinder than LinkedIn.** `locale: { "country": ["US"] }` was heard as `US`, because a list was turned into text.
   Both members of `locale` must be texts now.
3. **Medium, not proved.** No test and no part of the check found a speaker that leaves an id out of `objectIds`, except
   the Page. New test "names every object of a request, in the order of the cases": the ids of every fixture that has
   some, in full and in order, written by hand from the roles of `cases/order.json`. The speaker was right.
4. **Medium, a claim that does not hold.** The report says nothing of a body goes unnoticed but the texts and page sizes
   it names. Two more things do, and `Heard` has no member for either:
   - the currency of `setBudget`, `setBid`, `setGroupTotal`, and of a `createAdGroup` whose two amounts agree in a wrong one
     (LinkedIn: `CURRENCY_MISMATCH`)
   - the time of the day at which a new group or LinkedIn campaign starts

   The test did not see it: its other value for `USD` was a word that is no currency. It now also tries another real
   currency, an hour later, a value in a list and a text without its URN. The first two of these are excepted by name in
   `NO_MEMBER`, for the members above only. `docs/DECISIONS.md` has the line.

With the speaker as the builder left it, the new tests of 1 and 2 fail (tried); with the repair all pass.

Changed after the full run: `packages/server/test/advertising/platforms/linkedin/speaker/hear.ts`,
`packages/server/test/advertising/platforms/linkedin/hear.test.ts`, `docs/DECISIONS.md` (one line)

## For TADL2S04b and TADR

A run through the speaker cannot find a wrong currency in a change. Only the wire's fixtures hold it, until `Heard` or the
frame has a place for it (`ctx.currency` against the amounts of the request).

## Is it kinder than LinkedIn?

Pages opened for this review, all `li-lms-2026-11`: campaign groups, campaigns (all but its last 2,329 characters),
creatives, lead sync schema, conversions API schema, organization access control. Compared with them: creating a group; its
status; its total; its search; the batch update; creating a LinkedIn campaign; its budget; starting it again with
`runSchedule` and `status`; `createInline`; the list, change and deletion of creatives with their needed `X-RestLi-Method`;
the lead form; a conversion rule and its events; the request for a Page's role. Beyond 1 and 2 nothing kinder was found.

- `state: PUBLISHED` on a new form is taken although the page calls `state` read only. This is question 2 of the research
  document, still open for the live check; the builder names it too.
- What needs LinkedIn's own state or a clock (a start that has passed, the smallest budget, a draft group) cannot be
  refused by reading one request.

Changed one at a time in every fixture: each member of a body to null, empty, in a list, doubled, reversed, in other
capitals, with a blank or a line break, without its URN; numbers by 1 and by an hour; the currency; each parameter and
header likewise. Unnoticed were 1, 2, what 4 names, the free texts of the form, and the order of lists where order means
nothing. No change made the speaker fail in any way but by its own refusal.

## Does an entry of the lists hide a mistake of the wire?

- `unheard.json`: no entry does. The wire gives the same request for another value of each path, or takes one value only
  and throws (`campaignKind`, `kind`, `localServices`, `notify`). `consent` is only `granted` or `unknown`; the wire's note
  leaves the decision to TADC.
- `changed.json`: the ten rules work from the input and `ctx` alone. The rule for results was compared with the wire's
  `checkOne`: the same reasons to leave a result out, written separately.
- `alike.json`: each group is one request of the real wire (tested). `max_clicks` without a limit for the goal `leads` is
  sent as `MAX_LEAD`; the wire's table of bids (Q41.1017) says so.

The entries beyond the brief are needed: those inputs do not arrive as they are.

## Run

- `pnpm test packages/server/test/advertising/platforms/linkedin`: 2 files, 280 tests, passed, exit 0, twice after the last
  change of code. One earlier run printed "close timed out after 10000ms" after its tests; it did not come back.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tadl2-checks.mjs` `free`, `scope`, `fixtures TADL2S04a`, `clean`, `verified`, `report`: ok
- types of the tests, with a config below `.tmp/` (removed again): no error
- The full `pnpm verify` was not run (contract, section 1).

No file was copied, no dependency added, no frozen contract file changed.
