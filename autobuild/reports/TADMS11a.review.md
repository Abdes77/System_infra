# TADMS11a · review

Changed in the lane before the full run: packages/server/src/advertising/managed/details.ts, packages/server/src/advertising/managed/settings.ts, packages/server/test/advertising/managed/details.test.ts, packages/server/test/advertising/managed/settings.test.ts

No migration, no frozen file, nothing copied. The builder's report is corrected where this made it false (address, test counts, `Also changed:`).

## Found and corrected

1. **High: an address put together from two places counted as complete and would have been sent.** A legal entity with the country SE and
   no street, beside a Stripe customer in the US, gave a US street in SE; a tenant that saved the country US over a Swedish entity gave a
   Swedish street in the US. No task would have asked anybody. Now (`samePlace` in `details.ts`) a source whose own address differs from a
   part that is known already adds no part of the address; those members are missing and are asked for. A part the source lacks is
   accepted when a person saved it, so closing the gap that was asked for completes the address. It is not accepted beside a part that
   the entity gave by itself. Capitals and punctuation make no difference. The order per member (Q41.1215) and the legal name are
   unchanged. Tests: eight cases, and one that saves what was missing.
   Three tests of the builder expected such mixtures. They now prove the same order with sources that name one place: "saved before
   entity before Stripe" (all pairs, each member), "Stripe fills only what the entity does not have", "a value that cannot be used".
2. **Medium: `ourAddress` could be stored in a form that Microsoft's wire refuses.** In `settings.ts` (TADMS06a) US and CA now need a
   region (more than the prefix `US-`) and a postal code, and the street must fit 4 lines of 35 characters, split as the wire does it
   (`packages/ads-wire-microsoft/src/manager.ts` on origin/claude/final-build-tadb, read only). Staff cannot store another one; one that is
   stored reads as not set, so `sentAdvertiser` answers null and the task `our_address` comes. Tests for what is refused and taken.

Each new rule was taken out or changed in turn (four changes): tests failed each time, and the files were restored.

## Judged, no change

- **Stripe is asked only when a name or address member is missing: right.** Q41.1215 takes only name and address from Stripe, so a
  request for a missing trade, zone or website could tell nothing.
- **There is no model in the trade check.** The trade is one of the 60 keys the tenant chooses; `tradeState` is a fixed rule. So there is
  no model call, cost or outage, and no text of the customer can steer it. An unknown key, another spelling, null and `other` are held;
  what staff allowed counts for exactly that trade. What it cannot see: a tenant that chooses a free trade untruthfully. Neither the
  spec nor the brief asks for a check of that.
- Stripe that fails or does not answer: one request, 5 s, no second try; the members are missing, nothing is sent, the log holds the
  tenant's own id and the error's class.
- Other tenants: tenant rows through `getTenantDb`, the customer's id and the domains by that tenant's id. M1-12 covers it with an entity, a
  Stripe customer, a domain and a crawl address of the other tenant.
- Values: the audit row, the event and `ValidationError` hold names of members. The length checks equal the table's, so a value does not
  reach a database error that way.
- Writes: `saveDetails` through `commitChange`, with the row locked; `allowTrade` inside the caller's change. Neither writes the other's columns.
- The changed list of trades and `heldTrades` of TADMS06a: the step uses no removed trade and fits.

## Run in lane 8 on the final code

`free`, `contract`, `attacks --step TADMS11a`, `scope`, `report`, `tests` (53 passed), `phases.sh` (typecheck, lint, check): all exit 0.
All of `packages/server/test/advertising`: 15 files, 531 passed.

Not done: the full `pnpm verify` and `verified` (orchestrator); the builder's wider suites outside `test/advertising` were not run again. No
call to Stripe or a platform.

Lines for docs/DECISIONS.md:
- TADMS11a (review): an address is one place. The order stays per member (Q41.1215), but a source whose own address differs from a part that is known already adds no part of the address; the rest is missing and is asked for. A part that the source lacks is accepted when the tenant or staff saved it, not when the legal entity gave it.
- TADMS11a (review): `ourAddress` needs a region and a postal code in the US and Canada and a street that fits 4 lines of 35 characters, as Microsoft's wire does; one that does not is refused, and reads as not set.

Lines for autobuild/FINDINGS.md: none

For later steps:
- TADMS11b: a tenant that changes one part of an address that came from the legal entity makes the other parts missing. Let the form send the five address members together.
- TADMS11b: a short failure of Stripe looks like missing data and can put `advertiser_data`; the next read ends it. Do not send a message to the tenant on the first one.
- TADMS11b: the zone of the legal entity is not compared with a country the tenant saved; show it with its source, because Google's can never be changed.
- TADMS13c: Microsoft's wire takes a legal name of at most 100 characters, `legal_name` may have 200; the refusal comes in `canOpen` (Q41.1217).
- TADMS26: `managedSettings.set` refuses such an `ourAddress` at the path `region` or `street`.
