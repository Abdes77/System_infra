# TPO10: hand-over, 25 December 2026 (chain F, branch claude/final-build-tpo10-f)

Chain session: `session_016RdqYhGuzd8qWTWriut11c`. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`.

**Done and reviewed (8 of 17):** S01a, S01b, S02, S03, S04, S05, S07, S07b. Everything else is in `autobuild/state.json`.
**Next:** TPO10S08 (repairs from the second reading of Instagram, look, change, delete; Opus, high; not begun), then S08b (the account guard), S09 to S15.
**To go on:** same session: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`. Another session: `node autobuild/ab.mjs takeover --lean` first. If a step was running when the account stopped, its unfinished work is in the working tree of that container only; `start` issues the step again.

**Merged:** TPO9's finished head 31a198e21, which holds main fccd63fb6, with TPO9's archive as it is.
**Not merged:** later commits of `main`. It is merged once more at closing.

**Traps**
- Never change `packages/posts` here; findings for TPO9 go to the chain session.
- Every step protects `autobuild/steps/tpo10-checks.mjs`, and a gate issues the next step at once. To change a later brief: `pause`, then the last gate of the step, then edit, `replan`, commit, `resume`.
- One full `pnpm verify` takes 40 to 45 minutes here; plan a build step with its review at about 75 minutes.
- S08b is reviewed on Fable at high (tenant isolation) while the account's weekly Fable usage is under 70 %; else on Opus at high, with a line in `autobuild/FABLE_OWED.md`.
- The briefs of S08 to S15 were read several times against the code and Meta's pages (`autobuild/PLAN_REVIEW.md`, the later sections). The most important live question is `ig_publish_twice`.

**To put into S08b's brief when S08 closes** (`pause` before S08's last gate; S08 was issued already when a reader found these, so its brief stays as issued; exact wording in `autobuild/reports/TPO10.briefs-after-S08.patch`). Drop what S08 did by itself:
- S08b, "Every request the wires really write": but for `accounts`, `granted` and `fb.reel.upload`, which stay null (as written the line cannot be met). Its old test of a body of bytes sends `content-type` too.
- `keepingDraft` of `src/instagram/post.ts` goes; a `refused` in answer to a publishing stays `refused` with `sentAt` too. `upload_failed` stays `refused`, like `failed`.
- The look at a Reel without a `draftId` asks for `t.externalId` when it is of digits; without either a `TypeError`, and a line for TPO2.
- `lookOnce` of the histories in `test/facebook/reel.test.ts` asks by the real `look` and `readLook`.
- Floors in `tpo10-checks.mjs`: `facebook/post` 72, `facebook/reel` 232, `accounts` 44, `errors` 166.
