PASS: nothing of either side is lost, no check or limit is weakened, and the rows, the send job and the export fit main's rules; one medium finding on the card of `screens.share` does not block, because no code draws a card yet.

# Independent review of the merge of main c235e15c7 (984fc70ab7; parents db48773c64, c235e15c79)

I wrote none of it. The two parents were compared with the merge line by line (175 files of the track, 4,254 of main, 39 of both) before I believed the report.

## Findings

### Medium

- **M1. The card of `screens.share` does not name the option a filter compares with, and is hidden when the option's id is a UUID.** `packages/server/src/assistant/screen-rows.ts:35-38` with the kind `filter` in `names.ts:477`, which knows fields, records, people and units, but no options.
  - Tried with a list of deals filtered by `Stage = lead`: the card says `lead`, where the card of a record says `Lead`.
  - Tried with an option whose id is a UUID: `checkScreen` accepts the screen, the card is `hidden`. Such ids are real: `packages/server/src/intake-setup/match.ts:883` makes them with `newId()`.
  - So in a workspace set up by the intake, a screen filtered by such an option cannot be shared through the assistant. It also misses the rule in `rules/types.ts:21` (an option stands by its name) and the sentence in `docs/DECISIONS.md` ("every id by its name").
  - It fails to the safe side and leaks nothing. `cardOf` has no caller in `src` yet. `offline.workingSetSet` uses the same kind, so the gap is older than this merge. To be closed before the conversation (TAS4) draws cards.

### Low

- **L1. A finding main has closed is open again.** `autobuild/FINDINGS.md:725` keeps our old line of T20C-F13 ("open, as on main") beside main's line 599 ("REPAIRED by chain F repairs 17"). Line 725 should go. It is the only line in the both-changed files that the merge doubled.
- **L2. Three cases of the new account rule have no test through this job.** They are: an address at `sending` when the account closes, a `shut` account, and a trial that has ended. `send.test.ts:897-942` covers the read-only account only. I tried all three in a test since removed, and they hold: the run waits for the lease, then the address is `unconfirmed`, the rest `cancelled`, the sender told.
- **L3. The card shows the addresses as typed, not as mailed.** `[' Guest@example.test', 'guest@example.test']` stands as two addresses; `shareAddresses` makes one mail of it. Nobody gets a mail who is not on the card.
- **L4. An archive keeps addresses and notes longer than the 30 days of `docs/design/part-46.md` (3, 4640).** The row is emptied, an archive made before is not. This is so for every table of the list (`email_messages.recipient`, `comments.body`). Worth one sentence in the text for the customer, no change here.
- **L5. A PDF copy prints unconverted amounts where the screen converts them (`convertMoney`).** The amounts are right, but not those on the screen. Named in the report and left to TAS5S27.

## The five points

1. **Nothing lost.**
   - No file is missing. In the both-changed files every line is accounted for but the intended edits and L1.
   - The dropped exclusions of `assistant.share` in `testing.ts` and `billing/support.ts` are covered by main's `assistant.*`. Counts (74 `keep`, 97 questions) are both sides added.
   - One test is turned round (point 4) and two cases lost their read-only half, which can no longer happen. No other test, limit or check changed its meaning.
2. **Clause 5.8.**
   - Word for word our old 5.7. Every place in code, contract and design that names it says 5.8.
   - The frozen hash is that of the file; the record line names both hashes it merges; `frozen.mjs --reviewed` exits 0.
   - Only the check of the finished step TAS5S11r (`plan.json:1469`) looks for 5.7. Nothing open depends on it; the open briefs were corrected in ee7ceb5f27.
3. **The assistant's rows.**
   - `sharedGet` `never` is right: D4 says `read` "only reads", and F-55 took `me.get` out for the same reason.
   - `share` and `sharedRevoke` `always` are what D4 names.
   - `sharedList` `read` with `overflow` is right. The model sees title, path, times, state, and each address with what became of its mail; no note, no reason. By the rules it may: they are the caller's own, `members.list` and `emailLog.list` are `read` with addresses, and the path opens nothing without signing in. A support session gets neither the list nor the assistant.
   - The card shows every address, the note, the title, the kind, and the screen as `checkScreen` makes it. A type, field or record the caller may not read hides the card. Apart from M1 and L3 the person sees truly what goes to whom.
4. **The account that does not pay.**
   - The rule (`packages/jobs/src/account.ts`) does demand it: no job "sends to customers" for such an account, and a `records` job that does both sides asks `accountOpen` per action. The nearest job, `inbox.send`, `drops` and ends its message as failed with the same code. Asking before each address is stricter than that.
   - The sender is told in the inbox, not why, as for every other end. No share hangs: it ends at once or after a running lease, and the daily job closes the rest.
   - S22 and S26 are still proven: all their other cases stand unedited. With the question taken out, the three new cases turn red.
5. **The export.** All columns of both tables are named, none is a secret, and "what the customer wrote stays in" is the rule of that list. It fits part 46 but for L4.

## What I ran

- The coordinator's full `pnpm verify` on 28d082bc7b: exit 0 (read in its log; 140,663 passed, 84 skipped).
- `ERP_SLOW_TESTS=1` `kill.slow.test.ts`: exit 0, 200 shares, 500 addresses, 5 kills, 0 twice, 0 lost.
- `job-account`, `assistant-actions`, `json-types`, `migrations`, `imports`, `rollup-importers`, `frozen --reviewed`: exit 0.
- Two try-out test files and one mutation of `send.ts`, all put back.
- Not run: browser suites, K2. K1 is the builder's reading (0 leaks, 4,353 cases).
