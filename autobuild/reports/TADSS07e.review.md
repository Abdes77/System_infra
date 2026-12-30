# TADSS07e: review

Review model: Fable

One review over both parts as one change: `transport/read-back.ts` (the read-back of a pause under way) and `transport/figures-read.ts` (the spending figures of an account the workspace holds), their place in `sendForRow`, the four test files, `attacks/door.json`, and the door as it stands now (`index.ts`, `connected.ts`, `request.ts`, `accounts.ts`, `reach.ts`, the journal and the routes). Both parts were read whole.

Changed after the full run: `packages/server/src/advertising/transport/read-back.ts` (Google's read of a campaign: its fields in any order, see problem 1), `packages/server/test/advertising/transport/read-back.test.ts` and `packages/server/test/advertising/transport/figures-read.test.ts` (twelve added tests, nothing removed), `tools/test/count-baseline.json` (the twelve names, 148886 to 148898), `docs/ARCHITECTURE.md` (one sentence), `docs/DECISIONS.md` (one line at the end).

## Problems found

### 1. Serious, repaired: at Google no read-back left at all

The list held Google's read of one campaign word for word as `packages/ads-wire-google/test/fixtures/getObject/build.json` records it. The wire does not write that text: `getObject` puts `campaign.status` last, and the wire's own tests compare a query by its parts and leave the order of the fields free. So the request the real wire builds was refused with `feature_off`, at every stage without the features: a workspace that lost advertising could send a pause at Google and never learn whether it took effect (outcome 1 of the brief). Every test passed, because each one took the recorded text and none asked the wire.

It erred to the closed side: nothing left that should not. The other four wires, and all figures requests of all five, write exactly what their fixtures record; this was tried with every `build*.json` input of `getObject`, `readState`, `readFigures`, `submitReport`, `pollReport` and `downloadReport` against the real `build`.

Changed:

- `read-back.ts`: Google's form is `SELECT <fields> FROM campaign WHERE campaign.id = <id> LIMIT 1`, and the fields must be exactly the eleven of the list, each once, in any order (`GOOGLE_FIELDS`). No field more or fewer, no other separator, table, condition or limit. Everything else of both lists stays word for word.
- `read-back.test.ts`: "holds what its wire itself builds for a campaign" at all five platforms (red at Google before the repair; LinkedIn's `readState` too), and "Google: the fields of the query in any order, each once and no other" (four orders in; a field twice, a metric or another field in place of one, one more, one fewer, none, another separator, an alias, capitals, a line break: out).
- `figures-read.test.ts`: "holds what its wire itself builds for the two levels, and nothing below them" at all five platforms, and Microsoft's poll and download from the wire's own `build`. They pass without a change of code; they are there because the recorded requests alone do not show what a wire writes.
- `docs/DECISIONS.md`: the builder's line said that a wire which changes its request turns the two unit tests red. That holds only since these tests; the new line says so.

### 2. Nothing else

No way was found to get anything out without the features that is not one of the two reads.

## What was tried, as an attacker

- **Another operation, method or body:** both lists compare method, address, query, the names of all headers and the body, whole, anchored at both ends; a body must be the one text `JSON.stringify` writes, so a member twice, a byte-order mark, a line break after it or bytes that are no UTF-8 are out. A `POST` to Meta's `insights`, `googleAds:mutate` and `searchStream`, an override header, `x-restli-method`, a header in two spellings, a query at Google, a member more: `feature_off`, at the pure list and through the door. The door sends with no redirect followed.
- **Another account or workspace:** a change id of another workspace or another account of the same one, another campaign, a row of the workspace with a foreign external id, a route given back and one taken by another workspace: `feature_off`. A foreign account in the path, a header, the query or the list: `wrong_account` with the alarm.
- **The journal in the wrong state:** every state but `sending` and `unknown`, `sending` without `open_step`, a start, a pause that says it raises, a budget, an end day, a cap, no object id, an id that is no UUID: no. The table itself allows `open_step` only in `sending` and `unknown`, and every move out of them but into `unknown` clears it, so the read-back ends when the pause is settled.
- **One purpose with the other's request, both named:** each must pass one purpose whole; a figures request with `readBackOf` and a campaign read with `readsFigures` stay in.
- **Pages:** Google's token is one JSON text and Meta's cursor one value of the address without `&`; TikTok's page is a number. None can add a member.
- **A platform added later:** both lists ask `Object.hasOwn`; Amazon and any unknown name are out. A new fixture of an existing wire that the lists would let through turns the two "holds of all that its wire builds" tests red.
- **Stop, availability, token:** after the proof `closedFor` is asked again with the features alone skipped, so `not_available` and `platform_stopped` stay, also for a stop that comes between the first look and the sending. A run-out token of a connection is `feature_off` and nothing goes to the token endpoint. `sendWireAsPage`, `sendDiscovery` and `sendManager` know neither purpose. All of this is tested at both doors.
- **Closed, deleting:** a closed or unpaid workspace keeps its plan's keys and needs neither purpose. Without the keys the figures follow the route: the kept route of a closed managed account counts, and once a deletion has cleared the routes and the journal nothing leaves.

## The builder's three points

1. **Microsoft's `placesFile` on the list of figures: right as it stands.** Its request and the download of a report have the same form, a `GET` at the file store without header, secret or body, and no page tells their addresses apart; the test names it as the one exception. What the address allows: one read of a file at a host below `blob.core.windows.net`, with any path and query, without a credential of ours, with no redirect followed, and only while the workspace holds the account and a report of that account is under way. It can change nothing at a platform and reads nothing that the address itself does not open to anybody who has it. The door cannot do better without the address of the poll's answer, which nobody stores.
2. **A second, foreign account in the list is held back by `checkAccount` alone: enough, and proved.** It is the same look that keeps tenants apart for every request with our manager's credential. Proved through both doors by A4-24 (`send-wire.test.ts` with a connection, `managed.test.ts` with our credential): the foreign account second and first, at LinkedIn and Microsoft, `wrong_account`, one alarm each, nothing sent. Tried beside it at `checkAccount` itself: three in the list, and the own account in another spelling: refused. The one form it lets pass, the own account twice, is refused by `isFiguresRead` (`figures-read.test.ts`, "its account twice"). So the two looks together leave no form of a list with more than one account.
3. **Sizes:** left. `read-back.ts` has 192 lines after the repair and `figures-read.ts` 269; both are over the target of the brief and neither would become clearer by a cut.

## For later steps

- TADSS22a to 22c: the door does not compare the days of a figures read with the route's `heldSince`, with or without the keys. Which days are the workspace's to read is the reader's rule.
- A poll or a download leaves while any read of the account has a `report_id`, whatever level that report was asked for when the keys were there.

## Checks

- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/attacks`: exit 0, 21 files, 1756 tests (1744 before, 12 added).
- `node autobuild/steps/phases.mjs`: typecheck exit 0, check exit 0; lint was ended by the machine for lack of memory in the side-by-side run (exit 137) and passed alone, `node tools/verify.mjs --only lint`: exit 0.
- `node autobuild/steps/tads-checks.mjs only TADSS07e`, `scope`, `attacks --step TADSS07e`: exit 0.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (4753 cases).
- **The first gate after this review was red on `pnpm kpi:k1 --gate` alone, and not by this change** (`autobuild/logs/TADSS07e.review.1.r1.log`; every other check of that gate was green, the transport and attack tests with 21 files and 1756 tests). At about 08:20 UTC the test run of another agent had migrated the shared local databases to a newer `main`: K1 found 171 tenant tables where this checkout knows 169 (`automation_units` and `portal_links` stand in no migration and no row factory here), 19 test files of `packages/server/test/isolation` could not run, and it counted 242 leaks, none in a file of this step. My own K1 run above ended before that, on 169 of 169 tables.
- The session made all local databases of this checkout anew and repeated both runs on this working tree, unchanged: `tads-checks.mjs tests` on transport and attacks: exit 0, 21 files, 1756 tests; `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 4753 cases, 169 of 169 tables, 354 of 354 procedures, 79 of 79 jobs. I read both logs and the red one; no code was changed for it.
- The removed lines of `send-wire.test.ts` and `managed.test.ts` were read: one each, the import of `createHmac`, which now also imports `randomInt`.
- No full `pnpm verify` (contract section 1); the session's run of 5797 s was on the content before these changes.
- No frozen contract file changed, by the step or by the review. Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row. `autobuild/steps/tads-checks.mjs`, `autobuild/steps/phases.mjs` and `autobuild/specs` were not touched.
