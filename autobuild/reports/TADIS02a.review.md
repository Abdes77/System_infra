# Review of TADIS02a

Three wrong or incomplete cases corrected, four missing cases added. 256 cases now (were 252).

## Found and changed

1. **`moves-15` expected a lead that must be dropped (serious: the files are frozen, TADIS14a would have been blocked or would
   have weakened the rule).** T1 names the Page anew on 2 April with its leads off and switches them on on 10 April. The case
   wanted the lead of 2 April, 11:00, of a confirmed form. While the key is off no job asks with the Page's token, so there are
   8 days without a proof: a gap by Q41.1615, and `moves-26` drops the same kind of lead after 72 hours. The case now names the
   kind of account and whose form it is; the lead inside the gap is not stored, one of an own form with an own ad is, and so
   is one sent after the proofs began again.
2. **`moves-27` and `moves-28` could not hold as written (serious, TADIS09c).** Both want the sweep to give a route `page` back.
   Q41.1614 forbids that while no port is registered, and `page-proof-42` tests exactly this. Both now say that a port is
   registered and names no holder.
3. **Lines of Q41.1622 without a case (medium).** The spec wants one for each line. Added, all for TADIS10c:
   - `page-proof-49`: a port gives a proof from before the present hold of the route. Nothing older than the hold is taken, also
     not an own form with an own ad (point 4).
   - `moves-36`: two Pages of one tenant, each request with the token of its own Page (point 2).
   - `moves-37`: the account goes to `lost_access` between request and answer while the route stays; beside it one that is
     closing and still takes its leads (point 1).
   - `answers-29`: the confirmation of a form is taken back between request and answer (point 3).

Two lines "TADIS02a (review)" in `docs/DECISIONS.md` give the reasons for `page-proof-49` and `moves-15`.

## For later steps

- TADIS10a: its brief says "after every `until`"; `page-proof-153` counts only the `until` of sign-in proofs. I agree with the
  builder: rule 6 speaks of a sign-in proof, and dropping would lose a lead the next proof covers. The frozen case decides.
- TADIS10c: its brief names "`at` before `held_from`" for accounts only. Q41.1622, 4 has it for the Page too: `page-proof-49`.

## Checked

- Twelve attacks of my own, written down before I read the case files (I had seen the builder's report): the same tenant loses
  and retakes a route during a request; a lead exactly at `from`; the `until` of staff later than the signed one; own form with a
  foreign ad under staff only; a proof older than `after`; a kill between cursor and `held_back_at`; an ad unknown beyond 7 days;
  a proof older than the hold; an answer with another form's lead; `reading` taken back during a request; a hole between two
  chains; no working sign-in. Ten were there; the two missing ones are `page-proof-49` and `answers-29`.
- `page-time.json`: all 56 rows read against rules 2 to 6, then recomputed with a program of my own (not kept): no difference.
- All other cases read against Q41.1601 to Q41.1651, and their `step` against the "Interfaces" of the briefs that run them: no
  wrong `step` found. The points of Q41.1662 and the cases the brief asks for by name are there.
- `cases.ts` and `cases.test.ts`: no change needed. No product code, nothing copied, no row for `THIRD_PARTY.md`.

## Run after the last change

- `pnpm test packages/server/test/advertising/leads/attacks/cases.test.ts`: 7 of 7 passed.
- `tadi-checks.mjs attacks --complete`, `free`, `scope TADIS02a`, `report TADIS02a --no-verify ...`: ok.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No `pnpm verify`, as the brief says. No frozen contract file changed.

Changed after the full run: (no full run in this step)
- `packages/server/test/advertising/leads/attacks/moves.json`
- `packages/server/test/advertising/leads/attacks/page-proof.json`
- `packages/server/test/advertising/leads/attacks/answers.json`
- `docs/DECISIONS.md`
