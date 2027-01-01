Changed outside autobuild/ and docs/: `packages/server/src/sites/consent/routes.ts` and its test `packages/server/test/sites/consent/back.test.ts`.

## Found and changed

1. **Low to medium: a refusal that had been carried out was asked again.** Somebody with a visitor changes an answer, goes back and refuses with the same form: everything is taken back. If that reply is lost, the browser still has the cookie. The same refusal sent again found no visitor and a ticket used for other words, so the answer was the question once more, and both cookies stayed. Nothing of the visit survived, but Q45.303 says the next answer of a cookie whose row is gone ends it and sets the refusal, and the brief says that after a kill between commit and answer the next sending answers "done". Now `store` in routes.ts answers such a refusal with the refusal and writes nothing. Without a cookie the question is still asked again, as the brief wants. New case: back.test.ts "the same when the ticket of that refusal was used for other words before", by hand and with the signal. It fails on the builder's code and passes now.

No frozen contract file and no path under "Do not change" was touched.

## Found and left, for the chain session

- **Low: "only statistics" from a page whose version may no longer be shown gets 400.** Q45.304 says a withdrawal does not ask whether the version still stands; the code asks it for everything but a full refusal. The person reads that it could not be saved, which is true, and a full refusal works. I left it because the list `onConsent` would then run with a page nobody checked. If it is wanted, TWS6 has to cope with that first.
- **Low: a signal sent by the script (`unasked`) against a yes by hand at the same moment.** Whether the yes was given over the signal is read before the lock. If that yes is stored in between, it is taken back. Nothing is kept that should not be, but the person has to say yes again. The script sends one answer at a time (Web Locks, S08).
- **Low: a yes without a cookie, overtaken by a refusal with another ticket**, makes a visitor after the refusal. The builder names it too; the cleaning of S11 is meant for it, and it takes only visitors without a visit, page view, outcome or step.

## Tried or followed, without a finding

- **A surviving trace.** I read each writer of a visitor's id, landing or consent (`recordSiteOutcome`, `changeSiteOutcome`, `insertBeacon`, `add`, `change`) against the lock order. Each takes the visitor's row first or never needs it; the claim of the ticket always comes before the visitor. No product code calls the outcome functions yet, so later callers have to keep the order. `site_steps` has no writer yet; its line comes with S10.
- **Somebody else's consent.** Tenant and site are in every statement of `takeBack`, in the token's HMAC, in the ticket's signature and in the key of the memory. The cases for another visitor, site and tenant (with equal ids and cookie) are real ones.
- **What the person reads.** Door closed, slow or full, a clash, a timeout, a paused site, a company shut out: 403, 503 or the plain 404, and no cookie changes. A connection lost in the middle of a change is a bare error page, which claims nothing.
- **The number 20.** Ending advertising is decided again under the lock, so neither a stale reading nor the number holds it up, and it cannot be repeated without a counted yes in between.
- **Tests of S05 that were changed**: each held what this step replaces; none was weakened.
- **Deviations 1 to 9** of the builder's report: agreed.

## Run, on the final code

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts`: `Test Files 47 passed (47)`, `Tests 935 passed (935)`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- back.test.ts against the builder's routes.ts: 1 failed, 20 passed (the new case).

Only read: the migrations 4506 and 4520 to 4525, the door, `claimCommand`, the page `/_s/c`, the gate of the sites. Not run, as the brief says: `pnpm verify` and the list under "After the review". The builder's 17 deliberate breakages and the KWS9 run were not repeated.

Verify: exit 0, code f53b2dc05e857281, 5600 s, 2027-01-01 13:36 UTC, 1 commands of the brief
