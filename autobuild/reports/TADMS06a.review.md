# TADMS06a · review

Changed in the lane before the full run: packages/server/src/advertising/managed/rules.ts (comments only), packages/server/src/advertising/managed/settings.ts, packages/server/src/advertising/managed/trades.json, packages/server/test/advertising/managed/settings.test.ts, packages/server/test/advertising/managed/trades.test.ts

No cell of the table changed: all equal Q41.1203 with `later` at LinkedIn. No migration, no frozen file.

## Found and corrected

1. **Medium: an empty `heldTrades` held nothing.** A stored `[]` was accepted and freed all ten held trades, `other` included; a probe of
   29 odd values showed it. The schema now wants at least one trade, so `[]` reads as the default list and staff cannot store it. Tests added
   (`[]`, `['Locksmith']`).
2. **Medium: held trades could be reached under a free entry.** `online_shop` ("Online shop") is a way of selling that any trade could
   stand behind (weapons, alcohol, adult): removed, so 60 trades remain and such a shop chooses what it sells or `other`, which is held.
   "Windows and doors", "Handyman services", "Alarms and security services", "Beauty salon", "Events and entertainment" and "Business
   consulting" were wider names of a held trade; each label now says what is not meant, e.g. "Windows and doors (not garage doors)".
   New test: no free trade names a held one.
3. **Low: comments in `rules.ts` that cited pages which do not say it.** All pages were fetched directly on 24 December and settled so:
   - TikTok `smart_plus`: the page named (1739939020318721) is about creating accounts. Page 1853452461203458 says it: a sales
     representative puts the ad account on the list for managing Upgraded Smart+. Cited now.
   - TikTok `reusable`: page 1739939020318721 says the **opposite** of what the comment suggested: disabling an account frees its place.
     `false` stays, as the spec and 4121 have it (stricter), and is marked as ours.
   - Google `closes`: 7527351 (fetched) says that an admin of the manager cancels a client account in the screens; the API's field list
     says `customer.status` is output only. Both cited; 2424604 is about one's own account and was dropped.
   - Meta `identity`: the Pages guide does not say it. The page of the call does (`end_advertiser` is required and fixed once set), with
     975570072950669 (every advertiser needs a Page). `closes` and `billingBy`: what staff do by hand is marked ours.
   - Microsoft `passesBillingId`: "it has no field" was wrong; the payment method must be null. `billingBy`: the call itself attaches the
     aggregator's invoice, the staff's part is ours. `closes`: that we leave it is ours, because Microsoft has a call `DeleteAccount`.
   - LinkedIn `identity`: `reference` is optional, so asking first is ours. `passesBillingId`: a field `billingReference` exists, only for
     accounts that LinkedIn makes. `billingBy`: the page says who is billed, not that no call exists; now worded so.
   - `reusable` of Meta, Microsoft and LinkedIn: no page says whether a closed account counts; marked ours, no page cited.

## Checked, nothing to change

- Slots and `reusable` against `v_defaults` and `v_reusable` of 4121 and the five names of its check: equal; the test reads them from the
  file.
- The 29 odd values (null, wrong types, other case, `__proto__`, nested lists): `opening` and `deposits` never open, no slot number rises
  above the default, no held trade is lost (after point 1).
- `isHeld`: a key in another case or unknown is held. `tiktokTradeOf` never guesses.
- Microsoft's `Industry` page: 21 values, `Internal` reserved, the other 20 are those of the test and the wire.
- This step does not call `ads_slots_waiting`; `Object.keys(PLATFORM_RULES)` gives exactly the five names.
- Run in lane 7 on the final code: the three test files (49 passed), `free`, `contract`, `scope`, `report`, typecheck, lint, check: all
  exit 0.

Not done: the full `pnpm verify` (orchestrator). No call to any platform's interface; documentation pages only.

Lines for docs/DECISIONS.md:
- TADMS06a (review): `heldTrades` may not be empty; an empty list reads as broken and holds the default trades.
- TADMS06a (review): `trades.json` has no "online shop": it is a way of selling, and a held trade could hide behind it. Free trades near a held one say in their label what is not meant.
- TADMS06a (review): a closed TikTok account keeps counting (`reusable` false) although TikTok's page says that disabling frees its place: stricter, as Q41.1203 and 4121 have it.

Lines for autobuild/FINDINGS.md:
- TADMS06a (review): Microsoft documents a call `DeleteAccount` (learn.microsoft.com, customer-management-service/deleteaccount; Super Admin, needs the account's time stamp). Our wire lacks it, and contract section 6 point 23 leaves Microsoft with the daily look alone. Adding it to the wire would give a closed tenant's account a real last net.
- TADMS06a (review): 4121 falls back to the default for a slot number it cannot read, so a lowered limit that is broken by hand rises to the default (at most 50 at Google). `settingSchemas` keeps such a value out; only a write past it could do this.
- TADMS06a (review): `autobuild/SPEC.md`'s table of the vendors' rules names TikTok's page 1739939020318721 for the approval of Smart+; the page that says it is 1853452461203458.

For later steps:
- TADMS11a, TADMS26: `ourAddress` accepts an empty `region` and `postalCode`; Microsoft's wire refuses that for US and CA, and a street that does not fit 4 lines of 35 characters. Check before sending or storing.
- TADMS15b and every caller of `ads_slot_take`: the function reads `opening` more loosely than `managedSetting` (it ignores a wrong value of another platform). Ask `managedSetting('opening')` too.
- TADMS24: pass only `Object.keys(PLATFORM_RULES)` to `ads_slots_waiting`; it answers 0 for any other name, which would end the staff task.
- TADMS26: a list of `heldTrades` replaces the default whole, so one without `other` frees `other`: show that to staff.
