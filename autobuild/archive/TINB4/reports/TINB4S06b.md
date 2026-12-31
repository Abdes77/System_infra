STATUS: DONE

# TINB4S06b: emergencies in the AI's replies, answered after hours, safety sentence before the disclosure

Verify: exit 0 in 1687 s

## Done when

- **The defect first.** `pnpm test packages/server/test/inbox/ai/emergency.test.ts` with `generate.ts`, `job.ts`,
  `commit.ts` and `guard.ts` as at HEAD: 25 failed, 11 passed. The first one, "silent: the reply goes out, safety
  first, …": `AssertionError: expected [] to have a length of 2 but got +0` (`model.doGenerateCalls`: the model
  was never asked). "one sentence only: behind it" failed on the order of the disclosure.
- **`emergency.test.ts` now: 36 passed**, 10.5 s in the full verify. Through `runReply` with the scripted model:
  - both modes with an emergency: reply queued, held by the AI, notice to the member; equal to the same turn
    under the mode `normal`, which replies at any hour;
  - both modes without one, for five things the model may do (plain reply, handover of normal urgency, not a fit,
    `stop_replying`, a reply the guard would refuse): only the business's result, no hold, no staff notice;
  - an emergency as third message of the closed period, after the closing message and a silent turn;
  - guard refusal; no text; limit used up; call failing on an earlier and on the last attempt; a later attempt
    that succeeds; a second run for the same `seq`; draft mode; a conversation held by a member.
- **Guard cases, same file:** disclosure missing, behind, in front (also as its own message, and written twice);
  one sentence; opening message set; not an emergency (order as before); the channel's length limit.
- **`reply.test.ts`: 38 passed.** Only the two named cases changed: the call counts (0 to 1, 0 to 1, 0 to 2) and
  the words "no model call" in the titles.
- **The plan's checks:** `packages/server/test/inbox/ai` and `packages/server/test/inbox/leads`: 30 files, 690
  tests passed. The rest of the list (with `emergency.test.ts`): 33 files, 656 passed. `pnpm check:no-crm-code`
  ok. The `generateText` grep prints nothing. `pnpm kpi:ai --gate`: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12.
  `verify --only typecheck`, `lint` and `check`: ok.
- **Full `pnpm verify`:** one run, 58,493 passed, 50 skipped, 0 failed. After it only this report was written.

TEVL2's `emergency_safety_first` judges how the reply begins. The guard adds nothing before the model's first
sentence any more, and its own test accepts `Leave the house now. <disclosure>`. The check was read, not run here.

## How it works

- `decideTurn` asks the model after hours too. Emergency = a `handoff_to_human` call with urgency `high`, also a
  second call that raises the urgency, which the tool itself refuses. Without one the fixed result stands; the
  turn row keeps the tokens and the model, since the call was made.
- `stayedSilent` (`commit.ts`, taken out of `checkTurn`) tells whether these messages were asked about.
- `discloseAfterSafety` (`guard.ts`) places the disclosure.

## Deviations

- **A call that breaks off after the model named the emergency** is handed over at once with the customer notice,
  not tried again (after hours only). A later attempt that cannot reach the model would end in the closing
  message. The price: a retry might have given the model's own safety sentence.
- **An emergency without a text to send** gives the customer the existing handover notice in `auto` mode. This
  also changes office hours, where such a turn was handed over without a word (or, for `<after_hours_message/>`,
  with the closing message alone). Outside an emergency nothing changed there.
- **"First sentence":** a greeting ("Hi Dana,") and a one-word sentence ("Stop!") are not taken for the safety
  sentence; the disclosure goes behind the next one.
- **Mode `silent` shows no typing indicator** while the model is asked. Before, it was switched on and off with no
  model call between. The read receipt is as before.
- A moved disclosure has the code `disclosure_added`; there is no new guard code.
- Beyond "Owns": one paragraph in `docs/ARCHITECTURE.md` and two corrected rows in `THIRD_PARTY.md`.
  `pnpm kpi:ai` added its three rows to `docs/KPI_LOG.md`.

Reuse: no search needed; the existing `sentences`, `queueOutbound`, `handOver` and customer notice are used.

## Open

- With the daily limit used up, or the model unreachable to the last attempt, an emergency after hours still gets
  only the closing message or silence, as the brief sets. Staff get no notice in that case, as before.
- When the model fails, the closing message now waits for the job's retries; before, it went out at once.
- After-hours messages now count against the daily AI limit (and the website chats' share of it).
- The closing message counts as the AI's first reply, so a later emergency reply carries no disclosure (known to
  TEVL2).
- Not in this inbox, though in the source: safety instructions per emergency class, `escalate_emergency`, on-call
  contacts, and the follow-up when the office opens.

Skipped: none.
