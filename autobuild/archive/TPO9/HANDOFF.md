# Hand-over of track TPO9, 24 December 2026, 07:35 UTC

Paused with chain A (the account's 80 % rule) until 29 December 2026, 16:00 UTC, unless another chain takes the track.

**Done and reviewed:** S01 to S08c, 12 of 14 steps, all pushed. Nothing is unreviewed and nothing unfinished lies in the tree.

**Next:** TPO9S09 (KPO3, Opus high). It is issued in `state.json` as attempt 2, but no agent has ever worked on it. Then TPO9S10 (acceptance), then the closing of `CHAIN.md`, step 6.

**To continue**
- The same session: `node autobuild/ab.mjs resume`, then `start`. Its check-in (`trig_0182Ee8Z37NrpFx92M8V5PLs`) is switched off: switch it on again.
- Another chain: a copy of the branch, `claim ... --branch <copy>`, `node autobuild/ab.mjs takeover`, then `resume`.
- A new container needs `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start` and `pnpm db:setup`.

**What to know**
- TPO9S08c was added for track TPO10 (Instagram `altMax` 1000, optional `otherIds`). The plan could only be changed between steps: `ab.mjs replan` refuses while a step is issued, and the gate restores `plan.json` when it differs from the version at `next`. The plan in the tree is whole; KPO3 belongs to S09.
- `tpo9-checks.mjs` does not know S08c; its check is `step TPO9S08b`. S10's report covers S08c as well.
- For S09: known differences between the check and the pretended networks are listed in `autobuild/reports/TPO9S08a.review.md` ("Left as they are, for TPO9S09") and in the review reports of S03a and S06a.
- Full `pnpm verify`: exit 0 at S02 (1,921 s), in the reviews of S03b and S06a. The runs in the reviews of S08a and S08b were stopped at about 30 minutes, unfinished, with no failure up to then. S10 has to run it to its end; allow 35 minutes.
- `main` has not been merged since the start of the branch (a72ccf2f); `main` was cc4631227 on 24 December.
- TPO10 builds on this branch: never rewrite pushed commits, and send it (session_016VpDmn92U1FVqSbP4nSQy6) any commit of S09 that changes the check or the pretended networks. Types change only by addition.
- For the pull request: X counts a few texts higher than our rule does (S03a review, for example `example.com.Then`); phone formats still missed are in the S06a review; the count of a YouTube description may be in bytes, to be settled by TPO16 (S02 review).
- **To repair before S10's full run** (found by TPO10): `packages/posts/test/slots.test.ts`, "10,000 generated plans over three weeks", set 1 timed out once at 5,000 ms beside typecheck and lint; alone a set takes 2.1 to 2.7 s. Split the 10,000 plans into more, smaller sets: the same plans in total, no raised timeout. The brief of S10 does not name it, and a brief cannot be changed while S09 is issued (the gate would count it as tampering), so add it through `replan` between the two steps, or give it to the builder of the closing repairs.
