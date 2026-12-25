# TADHS13 review: pacing, stops and the alarm rule

Verify: not run, nothing changed

No changes needed.

`.tmp/verify-TADHS13.log` (the builder's full run, before the merge of main) ends with `exit 0`. On the present tree,
with main merged in, I ran: the first "Done when" command (21 files, 547 tests passed), and
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each exit 0).

## The builder's deviation: accepted

**Meta and Microsoft: right.** The brief clears the streak after any answer that is no `rate`, but `noteAnswer` sees
status and headers only. `rate` in the body of a 400 or 500 is found later, by the wire's `parse`. Clearing on that 400
would start every `noteRate` stop at 60 seconds and break the doubling of Q41.422. The cost of the builder's rule is small: after
answers that are refused for another reason the streak stays until the next 2xx.

**TikTok: an open gap against Q41.422, not a deviation from the brief.** The brief's own rule has the same gap, because
TikTok says `rate` (40100) in a 200. It cannot be closed in this step: status and headers do not show it, `noteRate`'s form
is fixed by Q41.415, and the frozen functions of 4100 cannot put a cleared streak back. Effect: a throttled TikTok account
is tried again every 60 seconds instead of ever later. No other account is affected. The remedy is in TADT, see below.

The other choices (a required account key, asking everything again after a wait, notes that never throw, the usage hold that
leaves no streak) fit the spec; each has its line in `docs/DECISIONS.md`.

## What I checked

- `pacing.ts` against Q41.422, the brief and the SQL of migration 4100: rates, shares, order of hold, app and object,
  the 2 seconds in all, both forms of `retry-after`, the 24 hours, the usage header (percentages, minutes), the scope.
- Races: answers under way together count as one stop; a late 2xx resets the streak but never shortens a running stop.
- Logs and errors: no tenant id, account id or header value.
- `ads-rules.ts`: today and yesterday in UTC, `ctx.tenantIds`, closed params, no platform account id. The log name in the
  text (`ads.wrong_account`) is the one TADHS14a's brief sets.
- `alert-rules.test.ts`: the pinned list and the count of units (5 to 6) grew by the new rule; nothing was loosened.
- Test strength: six faults put into `pacing.ts` one at a time (clear on any status, clear always, safety treated as normal,
  80 % included, null without the scope, no tenant share) each turned at least one test red. The file was restored and compared.
  The run without the scope left one row (`meta`, `111`) in `platform.ads_holds` of the local test database; I deleted that row only.
- No file under `packages/*/test/contract/` or `docs/contracts/` changed; the golden JSON did not change.

## For later steps

- **TADF and TADS, important:** `packages/ads-wire-meta/src/errors.ts` gives code 613/1487632 (one ad set's budget changed too
  often) class `rate` with a wait of 1 hour. Passed to `noteRate`, that stops the **whole account for an hour, safety calls
  included**, so an ad could not be paused in that time. 613/4841018 (one object, 30 seconds) does the same for 30 seconds.
  The caller should not pass these two object limits to `noteRate`.
- **TADT:** give `retryAfterMs` for 40100. The research names 5 minutes after a per-minute limit
  (`docs/research/advertising-apis-social.md`, line 167). A named wait is kept as it is, so the missing doubling matters less.
- **TADHS14a:** the repeat after a `401` runs `takeSlot` again. For a change of one Meta object the bucket of 30 seconds is
  already taken by the first try, so the repeat would nearly always answer `paced`. Pass `object: null` on the repeat.
- **TADHS14a and the wires:** as the builder says, `noteRate` with null after a `429` can lengthen a short `retry-after` to our own
  60 seconds or more; pass the wait the answer named.
- **TADHS18:** `docs/RUNBOOK.md`, "What each alert means and what to do", lists every alert of the fleet but not
  `ads_wrong_account`. The brief of TADHS18 does not name that file; add the entry there.
