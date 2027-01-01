# TEVL2S06 review

`E` = `packages/server/test/inbox-eval`. No fault in the behaviour of the port. One missing test and two inaccurate
comments, all repaired in the working tree. No product code changed.

Verify: exit 0 in 2731 s

That is the second run: 97,761 tests passed, 63 skipped, 0 failed. The first run ended `exit 1 in 2430 s` with one red
test outside this track (see "Finding").

## Problems found and changed

1. **Low, missing test. Nothing proved that the extraction gets the scenario's channel** (the brief: "with the
   scenario's channel as `channelKind`"). With a fixed `'whatsapp'` in `E/bot.ts` all 28 cases of `E/leads.test.ts`
   stayed green, although the channel decides which daily allowance the call counts against (`WIDGET_AI_SHARE`). New
   case: "the daily limit > of the website chats counts for the extraction in a website chat only". It is red with that
   change and green without it.
2. **Low, comment. The header of `E/bot.ts` left out two differences from production** that matter to who reads an
   `outcome`:
   - production leaves the lead's status as it is when a later assessment decides none (`valuesFor` of
     `leads/write.ts`); in the port the outcome goes back to null, as the brief defines it;
   - production also assesses what a customer writes after a handover or an end; the driver then asks the bot no more.
3. **Low, comment. `E/scenarios.ts` said that a message after hours is answered without the model.** Since TINB4 the
   model is asked. The review of the merge (`TEVL2mergeTINB4.review.md`, point 3) had left this to this step. The file
   is not under "Owns"; only the comment changed.

## Finding, not repaired (outside this track)

FINDINGS: `packages/server/test/isolation/experiments.test.ts`, case "TAB1 attack 6", can fail in a full run with
`relation "pgboss_t_….bam" does not exist`. Its `placesOf` lists the tables of all schemas and then reads them one by
one, while another suite drops its temporary queue schema. It passed alone (28 of 28) and in the second full run.
Probable repair: skip a table that is gone by the time it is read, for the temporary `pgboss_t_` schemas only.

## Checked

- `E/bot.ts` against `assess` of `leads/job.ts`, `leadHistory` and `extractLeadFacts` of `leads/fields.ts`, `assessLead`
  and `decideTurn`: same order, same two history limits, no call without words, the mark from `decision.notAFit`, a
  budget of its own for the extraction, one action `limit`, every other error passed up. No rule, prompt or merge is
  written a second time.
- Without `leads`, `decideTurn` gets no last argument, there is one model call, and no `facts` or `outcome`.
- Two conversations at once: each model turn has its own store. The seams stay until reply and extraction have ended.
- `E/stand-in.ts`: whole words only, quotes within 300 characters, only keys of `assessedFacts`, `choiceOf` throws for
  unknown words.
- Can the tests fail? Five changes of my own to `E/bot.ts`, one at a time: the mark ignored, a fixed channel, the
  reply's cost left out, the last message left out, the reply's actions lost at the limit. Four turned tests red; the
  fixed channel is point 1.
- `E/bot.test.ts`: only the after-hours case differs, as the brief allows. No other test changed or weakened.
- The table of names matches the code. TINB4's `7c77e4878` is in the branch, and its last step report there is S08c.
- No path of the "Do not change" list and no frozen contract file changed. Nothing was copied, so no `THIRD_PARTY.md`
  row is due.

## Commands, after the repairs

- "Check first": `ok`.
- `pnpm test packages/server/test/inbox-eval/leads.test.ts`: 29 passed.
- `pnpm test packages/server/test/inbox-eval`: 7 files, 285 passed, 12 s.
- `pnpm ai:eval:inbox --task inbox.reply`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Types of `E` with a temporary config (removed again): no error in `E`; the errors it lists are in other test folders.
- The plan's scope check: no path outside the track.
