# TWS18S11b · A ticket opens one endpoint, once: usedBy, command and the repeat

## First: the work exists

TWS18S11 built all of this and proved it (full verify exit 0 on its final tree); it was blocked only because its gate held the check `ticket`, which belongs to TWS18S13b since TWS7S09 was merged early. So **build nothing again**:

1. `git apply --binary /tmp/claude-0/s/133005106824/scratchpad/s11.patch` (when it is missing: the patch of TWS18S11 under autobuild/failed/). It brings the code, the tests, the documents, autobuild/reports/TWS18S11.md and its verify record. Leave these two as they are, but for the first line of the report, which becomes `STATUS: DONE`, and one sentence below it: the check `ticket` moved to TWS18S13b.
2. `node autobuild/steps/tws18-checks.mjs verified TWS18S11` must be ok: the record belongs to the content of the tree. Then run the commands of "Done when" except the full verify (and without `ticket`). Something red: `STATUS: BLOCKED` with the output; repair nothing.
3. Write autobuild/reports/TWS18S11b.md: the commands with their results and the `Verify:` line of the record, named as TWS18S11's run.

The brief that was built, for the reviewer:


## Outcome

A ticket names the endpoint it opens. At every endpoint it works once: the door notes its id last of all, or the caller's own row does (form, booking, order). A second sending is asked again with a fresh ticket that carries the first one's id as `command`, so nobody is locked out by a crash and a double press counts once.

## Read

- autobuild/SPEC.md: the contract of the door, Q45.1801 to Q45.1803; autobuild/specs/TWS12/SPEC.md, Q45.1205 (a caller that notes by `command_id`); autobuild/PLAN_REVIEW.md, "Replan for order 41"
- packages/server/src/sites/door/{index,ticket,proof}.ts, browser/ticket.ts; `door_use` in packages/db/src/platform-api.ts; packages/db/src/command-log.ts lines 1 to 60; `TENANT_TABLES` in packages/db/src/tenant-tables.ts
- packages/server/test/sites/door/{support.ts,door.test.ts,ticket.test.ts,browser.test.ts,review.test.ts}, packages/server/test/isolation/sites-door.test.ts; tools/kpi/sites/{kws9-door,kws9-hour,kws9-robots}.ts; autobuild/steps/TWS18-verify.md

## Owns

- packages/server/src/sites/door/**, packages/server/test/sites/door/**, packages/server/test/isolation/sites-door.test.ts (`ticket.ts` stays at packages/server/src/sites/door/browser/ until S13b); tools/kpi/sites/kws9*, tools/kpi/test/kws9.test.ts; docs/DECISIONS.md (end)

## Interfaces

```ts
export interface DoorRule { /* as S10, and */ usedBy: 'door' | 'caller' }
export interface Ticket extends TicketPlace { id: string; command: string; door: string; digest: string }
export type Confirm = { ok: false; status: 200; code: 'confirm'; ticket: string; repeat: boolean; place: TicketPlace; body: FormValues };
export function makeTicket(site: SiteRef, place: TicketPlace, door: string, deps?: DoorDeps): string | null;
export function ticketAnswer(request: Request, site: SiteRef, deps?: DoorDeps): Response; // GET /_s/ticket?for=&version=&page=&section=
// packages/server/src/sites/door/rules.ts, exported too: one line an endpoint, by the track that builds it, in the order of the name
export const DOOR_RULES: readonly DoorRule[] = [];
export const CALLER_KEEPS: Readonly<Record<string, string>> = { booking: 'command_log', form: 'command_log', order: 'command_log' }; // the tenant table that keeps ticket.command
```

1. **Ticket** `v2`: kind, id, `command`, `door`, issue time, place; tenant and site in the signature only. No `v1` is taken. At another endpoint it is no ticket, answered as one of another site is (`confirm` with a fresh one, `repeat: false`, nothing counted). `ticketAnswer` gives 400 for a missing or unknown `for`.
2. **Order at the end of `openDoor`**: lane and site counted, sum proven, and only then, just before `ok`, `door_use(id, issue time + 25 hours)` for `usedBy: 'door'`. So a challenge, `too_many` and a slow database cost nobody a ticket. False: `confirm` with `repeat: true`. For `caller` the door asks and notes nothing. `door_use` counts into the 1.5 s of S10; when its answer is lost the ticket may be used although nothing was done: the next sending gets `repeat` and
   goes through, which is why the note may come before the effect.
3. **The ticket of a repeat** a new id and its own issue time, good for 24 hours; `command`, `door`, place and kind of the used one. **`command` other than the id means: do not wait.** Both are inside the signature, and only the door makes such a ticket, in answer to one that has waited; so there is no flag to steal. A chain of repeats may be long and does no harm: every link was paid for with a counted sending, and all share one `command`, so it never buys a second effect.
   The kind stays, so a script goes on proving sums and is not marked suspect; a proof is bound to the id, so a link needs its own. **An expired ticket** that is validly signed for this site and endpoint gives its `command` on too: the answer is as for no ticket (`confirm`, `repeat: false`, `plain`, the place sent beside it, else `refused`), only the fresh ticket carries it. So a page left open over night does not note twice.
4. **`command`** is the ticket's own id everywhere else: fetched, `plain`, the `plain` twin of a ticket under 2 seconds (same id, one use), and `askAgain`. `askAgain` answers *other words* with a ticket used by a caller: that is a new sending and must not get the first answer, so it carries nothing on, and it waits.
5. **`digest` and `askAgain` stay**, as an offer to the three `caller` rules: with `ticket.command` alone the second words of a person who went back and corrected would get the first answer and be lost (finding 2 of the first plan review, probe P2). `claimCommand` with `{ commandId: ticket.command, object: { kind: 'site.sending', id: siteId:digest } }`. The spec's fields come first; a caller that ignores `digest` has what the spec says.
6. **Rules**: `openDoor` throws `TypeError` for a rule whose name is not in `DOOR_RULES` or whose `usedBy` differs from the line there, and for `caller` without a line in `CALLER_KEEPS`; tests and the measurement hand their rules in by `DoorDeps`. The numbers may differ from the line (Q45.808 passes `proofAfter: 0`).
7. **The script** (`doorClient` gets `door`): `for` in the address of tickets. On `confirm` with `repeat: true` it sends once more by itself, at once, with the ticket of the answer, solving a sum again when asked; a second `repeat` is told as an answer `{ state: 'refused', code: 'confirm' }`, not as `plain`. On `repeat: false` as before. Other words after an answer or a lost one get a ticket of their own, as before. At most 3 kB gzip.
8. **Drivers.** `packages/server/test/sites/door/drivers.ts`: one a rule name, small, `{ rule, open(): Promise<{ site; place; send(request): Promise<Response>; effects(): Promise<number>; close() }> }`: `send` calls the track's **real** endpoint, `effects` counts from its rows what was done or noted. TWS18 has no endpoint, so it ships the two samples (`sample-door`, noting by `ticket.command`; `sample-caller`, with `claimCommand`). `rules.test.ts` and KWS9 (d) run over all of them and **fail for a name in `DOOR_RULES` without a driver**, or with
   one whose rule differs from the line. So a track that adds an endpoint has it tested for twice without another file to know.
9. The head of `index.ts` says what a caller owes now: a `door` endpoint does the same thing twice without harm, or notes once by `ticket.command`; a `caller` endpoint keeps `ticket.command` in the change that stores.

**Old cases that change, because the design did.** Nothing else in them may; say each in the report.

| Where | Was | Is | Why that is no weakening |
| --- | --- | --- | --- |
| review.test.ts P1 | `v2` among the wrong versions, `with(0, 'plain')` | `v1` and `v3`; the new places in the payload; one more try: a ticket of another endpoint | one more thing is refused |
| review.test.ts P2, isolation `receive` | `commandId: ticket.id` | `ticket.command`, `usedBy: 'caller'` | the same single use, now also across a repeat; all counts of stored rows stay |
| review.test.ts P3, P4 | `?version=…`, payload of six | `?for=…&version=…`, payload of eight, `repeat` in the JSON answer | the ten answers still equal each other to the byte, the fresh ticket's text aside; in the two expired cases `command` in it is the old ticket's, which its sender knew |
| review.test.ts P6 "solved once passes … as far as the lane goes" | one ticket three times | stays for `caller`; for `door` a new case: once, then `confirm` | stricter |
| ticket.test.ts, browser.test.ts | `makeTicket(site, place, deps)` | with `door` | signature only |

## Done when

- `node autobuild/steps/tws18-checks.mjs tests packages/server/test/sites/door ticket.test.ts door.test.ts browser.test.ts proof.test.ts rules.test.ts review.test.ts` passes. `rules.test.ts` sends, **through every driver**, the same ticket twice, eight times at once, and to every other endpoint: one effect, nobody locked out; and proves with a made-up line that a missing driver is red;
  every table of `CALLER_KEEPS` is in `TENANT_TABLES`. Cases for: a challenge answered with the same ticket at a `door` endpoint; `too_many`, `proof_needed` and `DoorUnavailable` leave the ticket unused; a use whose answer is lost, then the repeat; a chain of ten repeats has one `command` and ten counted sendings; a repeat sent at once passes, a fetched ticket and the twin of a young one do not; an expired ticket gives its `command` on at its own site and endpoint and nowhere else, and one report pressed again after 25 hours is one report.
- `pnpm test packages/server/test/isolation/sites-door.test.ts` passes, with a second caller `usedBy: 'door'` that notes by `ticket.command` in the tenant: a double press, eight at once and a crash between ticket and effect leave exactly one row, at A and not at B; `node autobuild/steps/tws18-checks.mjs kept` exits 0.
- `KWS_STEP=TWS18S11 node tools/kpi/sites.mjs --only KWS9 --gate` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.
- docs/DECISIONS.md has a line `- TWS18S11: ...` for each choice below, corrected where you built otherwise.

## Lines for docs/DECISIONS.md

- `command` other than the id, both signed, is what spares a ticket the 2 seconds; an expired ticket hands its `command` on (point 3).
- `digest`, `askAgain`, `place`, `body` and `repeat` go beyond the spec's contract and why (points 5 and 7); this replaces the line of TWS18S01 on single use by the caller alone.
- `CALLER_KEEPS` names `command_log` (14 days, longer than any ticket): `claimCommand` keeps the id there today; a track with a unique column of its own changes its line.
- admitted: at a `door` endpoint that notes by `command`, other words sent without script on the page of a repeat count as the first ones, and so do those sent with an expired ticket that was used.

## Out of scope

Routes and pages (TWS1, TWS8, TWS12), KWS9 (d) and (e) (S13), documents (S15).
