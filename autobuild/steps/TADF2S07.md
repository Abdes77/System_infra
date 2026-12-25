# TADF2S07 · [after TADR] The limit of an account in the core

Brief to be corrected from TADF2S05a: only what `main` lacks is built.

## Outcome

At Meta no managed campaign starts without a working limit on its account, only the newest limit counts, an account whose count starts anew each month gets a lower limit within a day, and an account whose share of the money is used up is paused instead of getting a limit of a few cents. Money path. TADF2S05a says whether this is cut in two (the order of a limit and a start; the used-up share).

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1548 Q41.1519.3 Q41.1519.4`
- `packages/server/src/advertising/changes/{claim,order}.ts`, `plans/{launch,end-days}.ts` and their tests; `limits/ads-needs.ts` (`shareLeft`), `pauseCampaign` in `changes/`, `watch/resume.ts`; `packages/server/src/advertising/platforms/meta/cap.ts`

## Owns

- `packages/server/src/advertising/changes/order.ts`, `packages/server/src/advertising/changes/claim.ts`, `packages/server/src/advertising/changes/verdict.ts` (or the file TADF2S05a names for a start whose check failed)
- `packages/server/src/advertising/plans/launch.ts`, `packages/server/src/advertising/plans/end-days.ts`, `packages/server/src/advertising/plans/share-used.ts` (new: the one function below)
- `packages/server/src/advertising/watch/resume.ts` (one line of its table)
- `packages/server/test/advertising/changes/order-cap.test.ts`, `packages/server/test/advertising/changes/claim-cap.test.ts`, `packages/server/test/advertising/plans/cap.test.ts`, `packages/server/test/advertising/plans/share-used.test.ts`

## Settled

- Points 7, 8 and 10 of Q41.1548, with the rules below, which go beyond the spec. An edit stands behind `platform === 'meta'`, except point 7 (only the newest open cap), which holds for every platform with a cap; a case shows that Google and Microsoft behave as before.
- **A cap that failed does not end a launch.** At Meta a managed `set_status` `active` stays `waiting` (`parent`) until the account has an **applied** cap and none is open, and 15 minutes after its first. The spec only waits while one is open: after a failed one the start would run into `check_cap` and end `failed` for good.
- **A limit that is too high at the start** (`check_cap` says no: money was spent or taken back since) is no end either: in the same transaction the start goes back to `waiting` (`parent`) and a new `set_account_cap` is proposed, unless the share is used up (next rule). It then waits for a cap that was applied **after** that check, not for any older one. At most two such proposals for an account and day; after that the start waits for the daily job. `check_end_days` that says no
  still ends `failed`.
- **The share is used up** (a decision of the chain session): less than one whole unit of the account's currency is left by `shareLeft` of now, 0 included, at a managed account at Meta. One function, `shareUsedUp(tx, { accountId, now })`, under the core's lock:
  - No limit is proposed. The limit that stands there stays, also one of 500.00, so the pause is what protects the money: `pauseCampaign` for **every campaign of ours in the account that may be active**, cause `system_share_used`, reason `share_used`. It goes out as every safety pause: before all other work, without a mode or a fresh read, tried again every minute until it is
    confirmed, alarm `pause_failed` after the third try.
  - Two callers. The job in `end-days.ts`, at the place where it would propose a limit (daily, and when money arrives or is taken back). And the place that ends a `set_account_cap` as `failed` with `share_used_up` (the binding refused it when it was sent): in the same transaction. There the share is asked once more: when one whole unit or more is left again (the change was
    written for less), nothing is paused and a new limit is proposed. A share that is null pauses nobody and proposes nothing: that is the watchdog's `blind`.
  - `pauseCampaign`, not `stopIn`: a stop would cancel the open starts of a launch, and they only have to wait.
  - Starts are held without a rule of their own: `check_cap` says no with less than one whole unit (`mayStartUnder`), and the start waits for a newer cap.
  - **The next limit** is proposed by the same job as soon as one whole unit or more is left, by the ordinary rule of 5 %; after such a pause it does not wait for the next day and counts as one of the two extra proposals.
  - **What ends the pause:** one line in the table of `watch/resume.ts` for `system_share_used`: a limit was applied since the pause, none is open, and one whole unit or more is left. Then the watchdog proposes `set_status` `active` with basis `runner` like for every other cause: the guard judges it, `check_end_days` and `check_cap` run, at most one start by itself in 6 hours. No launch, no
    end of another cause and no arriving money starts the campaign past that.
- **What is cancelled.** A newer cap cancels older ones that were not sent; one older than 24 hours is cancelled, **with the alarm `cap_failed`**, because 17/1885172 (class `quota`) is only ever tried again by the core and never ends as `failed` by the binding. Never cancelled: one in `sending` or `unknown`, and one whose journal holds the step `cap`: its looks
  back, up to 15 minutes, must end. The new one waits for it.
- The cases (test names with their expected state) are written before the code. A pause, a lower budget and a nearer end day never wait for a cap.
- `shareLeft` is taken as the core gives it, with the dearest location fee held back (TADF2S05a, point 10); nothing is reckoned here.
- **"One whole unit" in this brief is `leastShareMinor` of `P/cap.ts`:** one whole unit, in PKR two rupees. The pause and the refusal of the binding go by the same number, else a limit is proposed and refused again and again while the campaigns run on.
- **A second limit on one day needs a key of its own.** A runner's change has the key of account, day and action, so the second one with the same `moreMinor` is the first one again and is never written; the paused account would wait for the next day. S07 uses what TADF2S05a, point 9 names (ask 16) and invents no key: `BLOCKED` when there is none. The same holds for a second start of one campaign on one day. What TADF2S05a, point 15 gives this step of TADK's points stands in its corrected brief: a limit that is refused as a cut becomes a pause; a start sent later than 60 minutes after its verdict is judged anew, the wait for a limit included.
- The rows are locked in the core's order; no request while a transaction is open.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S07.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S07 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Rule 14:`, `Provides:`, `Lines in files of other tracks:`
- a launch without an applied cap proposes one; the start waits while one is open, after a **failed** one, after a cancelled one, and for 15 minutes after the account's first; it goes on by itself when the next cap is applied
- a start under a limit that is too high: a new cap, then the start; the third time in a day it waits for the daily job; two workers at once
- three open caps: one is claimed, the others are cancelled; one with `cap` in its journal stays and the newest waits; one older than 24 hours is cancelled with its alarm
- the count starts anew on the 1st: the daily job reads the account first and sets a lower cap; over 30 days with money every day at most 8 requests that set a cap leave in a day, repeats after a lost answer apart (Meta allows 10)
- **0.40 left, a campaign running, an old limit of 500.00:** no request that sets a limit leaves, the pause is the first request of the account and is confirmed, a start that is waiting stays waiting, a launch adds one that waits. Then the share is 1.00: the limit is sent (spent plus 1.00), and only after it is applied the judged start. The same with 0 left, step for step; with 0.99 and with
  1.00 left; when the share falls between proposing and sending; when the pause fails twice; a campaign paused for `funds` as well; a campaign a person paused stays paused; two workers; Google and Microsoft as before
- **50.00, 0.40 and 50.00 left on one day:** the first limit, the pause, then a **second** limit with the same `moreMinor` that is written, sent and applied, and the judged start on the same day; the fourth such turn waits for the daily job; the same wish written twice at the same moment is still one change. PKR: 1 rupee left pauses and proposes nothing, 2 rupees ask for 1
- `pnpm test packages/server/test/advertising` passes; `node tools/kpi/ads-server.mjs --only KAD2 --gate` and `--only KAD3 --gate` run in full; `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S07` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The requests that set a limit (S10).

## Review

By an agent that did not see the work. Start a campaign with an open, an old, a failed and a cancelled cap, in every order, with two workers; and get one running, or left running, in an account with 0.40 left and an old limit of 500.00.
