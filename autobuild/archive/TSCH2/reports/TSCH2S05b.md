STATUS: DONE

Verify: exit 0 in 1468 s

1,507 test files passed, 28 skipped; 57,763 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`). After it only the timing line in `autobuild/FINDINGS.md` and this report were written.

New test time: 6.3 s

(vitest JSON reporter, `packages/server/test/schedule/ai-tools.test.ts`, 19 cases, in a run of the two folders below. Budget about 15 s.)

## Done when

- **Full verify:** the line above.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** each `verify: ok`. The first `check` was red: `no-crm-code` refuses the word "contact" in a string, and two result texts had it. They were reworded, and `check` and the full verify ran after that.
- **`packages/server/test/schedule` and `packages/server/test/inbox/ai`:** `Test Files 31 passed (31)`, `Tests 610 passed (610)`, all 19 `TSCH2-KS3` cases among them. This run used `npx vitest run` with the JSON reporter, before the rewording of the two texts; the full verify ran the same files after it.
- **Greps:** no `generateText` or `streamText` in `src/schedule` or `src/inbox/ai/tools`; no `bookSlot`, `cancelBooking`, `scheduleRecords` or `scheduleSlots` in `src/inbox/ai/tools`.
- **`pnpm check:imports`, `pnpm check:no-crm-code`:** `imports ok: 3623 files, 17660 imports`, `no-crm-code ok: 1438 files`.
- **Decision line:** `TSCH2S05b: reuse existing …` is in `docs/DECISIONS.md` (count 1).

## What was built

- `packages/server/src/inbox/ai/tools/providers.ts`: `TurnToolProvider`, the list `TURN_TOOL_PROVIDERS`, and `providedTools`, which merges the providers' tools and throws on a name given twice.
- `packages/server/src/inbox/ai/tools/schedule.ts`: the provider `schedule` with `offer_times`, `book_meeting` and `cancel_meeting`, each one call of `booking-callers.ts` and its answer in words.
- `inbox/ai/reply/generate.ts`: `ReplyContext` has the conversation id and the lead; `decideTurn` has one more argument, `{ db, features }`, passes the providers' tools as `extra`, and takes a booking back when the guard refuses the reply.
- `inbox/ai/reply/job.ts`: hands over `ctx.db` and the features of the runtime row it already read. The route is passed as before.
- `inbox/locales/en.json`: the meeting title and two sentences for the handover notice.
- `THIRD_PARTY.md`: one row. `docs/DECISIONS.md`: seven lines.

## For the reviewer to know

- **How a booking is taken back.** A tool adds a function to `turn.onReplyRefused`; `decideTurn` runs these only when the guard refuses. The schedule's function cancels by the id of the booking this turn made. The notice names the meeting only when that cancel really happened.
- **If that cancel itself throws,** the run fails and is tried again. The next run sees the booking as an earlier one ("already booked"), so a second refused reply would leave it. No test covers this.
- **A turn that dies after `book_meeting`** (a model error or timeout) keeps the booking, and the next run is told "already booked". After the last attempt the conversation is handed over and the customer has not been told of the meeting.
- **A reply the guard passes but that sends nothing** (`<no_reply/>`) after a booking also keeps it. The prompt part (TSCH2S05c) should tell the model to confirm a booking.
- **The job's wiring is not run with these tools here.** The cases call `decideTurn` directly, so the new fields of `readContext` and the runtime features in `runReply` are only type-checked for this use; TSCH2S05c owns the reply-job run. The existing reply-job tests pass.

## Searched (rules 14 and 15)

No package search: the AI SDK is already used and nothing else here is generic. Ported from the owner's repository: the descriptions, inputs and result wording of the three tools. Reused: `turnTools`, `inboxModelTurn`, `booking-callers.ts`, `readScheduleBinding`, and the text `lead.unknown`.

Deviations:

- **Unexpected errors fail the run.** The AI SDK turns an error thrown in a tool into a message for the model, so nobody else would see it. The tool gives the model a fixed sentence and `decideTurn` throws the real error after the model is done.
- **Calls of one step run in order.** The SDK starts them at once; the provider runs them one after another, so "cancel, then get times" in one step always works.
- **Descriptions changed from the source.** A customer who wants another time cancels first (the source moves the meeting), and the routing decision is left out.
- **The `reason` of `cancel_meeting` is not kept,** because `cancelBookings` takes none; its description no longer says it is for the team.
- **Long names:** a lead's name is cut to 200 characters, as the module refuses longer ones and a channel can give up to 500.

Flakes and timings: no test failed in the full run. It took longer than 1,000 s: finding `TSCH2-05b-1` in `autobuild/FINDINGS.md`.

Skipped: none. No live check belongs to this step, and no screen was left out: the brief asks for none.
