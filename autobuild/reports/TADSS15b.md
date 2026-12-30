STATUS: DONE

# TADSS15b: writing changes into the journal, and the stop

Verify: exit 0 in 1835 s (GitHub, 9a52dc8b68dd1f4a24dd4dbaf875af09420b2c92, 15 jobs)

Size: 1,327 lines of code (`write.ts` 764, `propose.ts` 121, `stop.ts` 442) + 1,555 of tests, 258 of them the shared set-up. More than the aim; there is no clean cut left between the three files, because each uses the one before.

## Done when

All by `node autobuild/steps/tads-checks.mjs tests` with the three test files: "3 passed (3)", "52 passed (52)", "tads-checks tests: ok".

- **`removeLeaving`** (`stop-in.test.ts`, "removeLeaving"): twice: one row, also on the next day; after `failed`, after a stop cancelled it and after `refused`: a new one; the fifth of a day: none; a campaign of a person (`not_ours`) and of another tenant (`not_found`): refused.
- **Attack case of my own**, group `foreign-ids`: A2-38, a plan, a policy, a test, staff, an undo and the runner ask for `removed` of a campaign and of an ad: refused, nothing written. A2-39, the basis `runner` on anything but a pause of our ad: refused.
- **The same proposal ten times, also at once and after a stop: one row** (`propose.test.ts`, "the same proposal").
- **One case for each kind of the table in contract section 12**, each with a repeat, a second true one and one after a cancelled row (`write.test.ts`, "the runner"; the removal in `stop-in.test.ts`): a cap paid, refunded and paid again to the same sum is three; the limit taken away: a new text; a cap the platform refused, before and after 60 minutes; stop, on, stop before sending, on; a pause of an ad started again in between; W to X to W to X, and no fifth; a budget cut undone and needed again. A pause with the plain day after a `:2` takes no number twice (`propose.test.ts`).
- **`:1`, `:0`, `:100` and a day that is none refused**, for the runner and for a policy; also `:02`, `:2:3` and `:`.
- **Basis `runner`**: a pause of our ad passes; of a person's ad, of a campaign, a start, a budget (up and down), an end day and a cap: refused (A2-39).
- **`pauseCampaign`**: twice: one; of another tenant: refused; beside a start in flight, a waiting budget change, a proposal and a ready end day: all four stay as they are, for four causes.
- **The basis `test`**: bare, `:1`, `:9999` pass; `:0`, `:01`, `:10000`, two colons and 200 characters are refused.
- **One key by twenty callers at once is one row**: `writeChanges`, and `proposeChanges` with one audit row (A3-17).
- **Another tenant's account, object and plan, a key made for another account**: refused (A2-10, A2-11, A2-12, A2-13, and a table of 14 wrong changes in `write.test.ts`).
- **200 and 201 changes; a list whose 150th is bad writes nothing**: A4-12, A2-12.
- **`stop-in.test.ts`**: 0, 1 and 40 campaigns; repeated: nothing written; beside twenty writers; one account, and two in one call; a partial change stays; a system stop ended by its own code, by another (`other_stop`), under a stop by staff, the tenant, `changed_outside` and the watchdog (`other_stop`).
- **`node autobuild/steps/phases.mjs`** on the final code: typecheck, lint and check exit 0 (169, 109 and 228 s).
- **`scope`**, **`attacks --step TADSS15b`** (all ten cases), **`needs tadk tadh`**: ok.

The whole folder `packages/server/test/advertising`, all node projects: 108 of 109 files and 6,140 of 6,141 tests green. The one red was mine: `binding.test.ts` found that `write.ts` wrote the list of platforms out again. It now takes `ADS_PLATFORM_KEYS` of `@erp/db`. After that change I ran `changes/`, `binding`, `locks`, `linear` and `attacks/` again, not the whole folder: green but for `changes/journal.test.ts`, "a random walk", which hit its 5 s beside the three phases; alone it passes. I did not touch that file.

Rule 14: no search; the journal, tenant isolation and the stop are specific to this platform. Used from the repository: `changeKey` and `objectMarker` of `@erp/ads`, `moveChange`, `setBack` and `cancelOpen` of TADSS15a, `lockSettings`, `lockAccounts`, `commitUnless`, `enqueueJob`, `zod`.

Provides: `writeChanges(tx, { changes, state: 'ready' | 'proposed', by?, now, planId? }): Promise<WrittenChange[]>`, `runnerBasis(tx, { accountId, action, day, cause, now }): Promise<{ kind: 'runner'; day } | null>`, `parseChanges`, `changesAudit(changes, written)`, `refuseChange`, `onlyCloses(action)` (`changes/write.ts`); `proposeChanges(db, actor, changes, { planId? }): Promise<WrittenChange[]>`, `PROPOSE_LIMIT` (`changes/propose.ts`); `stopIn(tx, StopInput): Promise<Stopped>`, `endSystemStop(tx, { accountId, cause, by, now }): Promise<'ended' | 'other_stop' | 'not_stopped'>`, `pauseCampaign(tx, { objectId, cause, reason, now }): Promise<WrittenChange>`, `removeLeaving(tx, { objectId, removalId, now }): Promise<WrittenChange | null>`, `changedBy(stopped)`, `stopAudit(input, stopped)`, `STOPPED_BY_STAFF`, `STOPPED_BY_TENANT` (`changes/stop.ts`)

- `WrittenChange` is `{ id, key, state, outcome: 'written' | 'set_back' | 'renewed' | 'there' }`, in the order given.
- `StopInput`: `{ cause, by: 'staff' | 'tenant' | 'system' | 'safety', reason?, now }` with `{ level: 'tenant', person? }` or `{ level: 'account', accountId: string | string[] }`.
- **For TADSS19d and 23**: several accounts are stopped with one `stopIn`, `accountId` a list, never one call each. A stop of the tenant has the cause `stopped` alone.
- **For TADSS20a and 20b**: `runnerBasis` answers null when the day has no number left (4 for a budget or an end day of one object): then the pause. The `cause` must also stand in `reason.figures.cause`; `writeChanges` refuses a change of the runner without it.
- **For TADSS23b**: `ads_accounts.stop_cause` is `stopped_by_staff` or `stopped_by_tenant` for a person's stop. A campaign with an open pause gets no second one, so its row keeps the first `cause` and `reason.code`: a pause that never ends by itself (`last_day`, `no_end_day`, `not_confirmed`), asked for while a `cap_full` is still open, leaves no trace in the journal. The start must ask for these states anew.
- **For TADM**: one stop per account is kept. When a person's stop took the place of `system_<code>` and is ended, nothing says that the access is still gone: ask again for the stop.
- **For the caller of `stopIn`, `pauseCampaign`, `removeLeaving`, `writeChanges`**: they take the tenant's lock themselves, so the caller may hold nothing that comes after it (TADSS15d, 16, 16b, 17b: `lockSettings` first).

Deviations:

- `runnerBasis` takes `now` beside what section 12 names: the 60 minutes of a refused cap need it.
- `writeChanges`: `by` may be left out; then each change is judged by the kind of its basis, as `proposeChanges` needs it.
- `proposeChanges` has a fourth argument, `{ planId }`: an ad of a test under a group of a plan does not say its plan, and a parent of an unknown plan is refused.
- `proposeChanges` takes the basis `staff` only from an actor with a `staffId`: it passes the modes.
- The runner never sets a row back, although `setBack` allows it: with one key per wish and day, a job that runs again and again would send what was refused.
- "A row with that key is not written again" has one exception: a create of a newer plan version has the key of the older one, and a row that has not left takes over the newer content (`renewed`) and loses its approval. Else the campaign would be made with the old budget.
- A create whose marker stands under another key of the account, not ended without effect, is answered with that row: one object, whatever causes ask for it.
- The brief's order of strength has no place for the tenant's stop: below `changed_outside`, above a system's.
- `stopIn` has an optional `reason`, which TADSS19d and 24b need, and `pauseCampaign` refuses a person's campaign.
- Outside "Owns": `test/advertising/changes/setup.ts` (shared by the tests), cases in `locks.test.ts` and `linear.test.ts`, two attack cases and their lines in `cases.test.ts`, `docs/ARCHITECTURE.md`, 14 lines in `docs/DECISIONS.md`.

Count baseline: written for `write`, `propose`, `stop-in`, `locks`, `linear` and `attacks/cases` and the two unchanged files of `changes/`; no name is gone. The whole comparison comes with the full run.

Skipped: none
