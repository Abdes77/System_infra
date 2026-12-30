# T15U: hand-over, chain A, 30 December 2026, 12:10 UTC

- Session `016VpDmo9WGWiaf1V2PbLP4o`, branch `claude/final-build-t15u-f-a`, draft pull request 306. Push only there.
- Closed: 11 of 20 steps, up to T15US07. **T15US08** is on the branch, reviewed; its whole GitHub run is that of `9191736fb7` (with main `37dc321c4c`).
- **Ahead of the branch**, each built and independently reviewed, as patches in `autobuild/wip/T15U` (README there): T15US09, 10, 11, 12; T15US13 built, in review; T15US14 being built.
- **How a step lands:** `ab.mjs takeover --lean`, `next`; apply the step's patch with its report AND its `.review.md` (a changed contract wants the review in the same commit); `ab.mjs gate` with **no other heavy run on the machine** (K1 beside another suite gives false time-outs);
  the gate pushes; every job of the pull request's run green; `ab.mjs next` (the review; it deletes the `.review.md`: put it back) with the line `Verify: GitHub, every job green on <40-digit sha>`; `ab.mjs gate`.
  When a merge of main lies between `next` and `gate`, do `takeover` and `next` again first: else the tool's guard takes main's archiving of other tracks' `plan.json` for a deletion of ours.
- GitHub runs nothing on a pull request that conflicts with main: merge main first (small lists; DECISIONS both sides). Commits that only save notes carry `[skip ci]`.
- **Owed before closing:** an independent review of the merges c504fa1d67 (bundle 14) and 37dc321c4c (TADY) and later ones; the one Fable review of the whole track (permissions, isolation, money; `autobuild/COORDINATION.md` section 13); K1 takes about 260 s against 240 s in `accept:run` (T15US15 finds room, no limit raised).
- Open findings: T15U-F1 and F2 (T15I), F10 (keeper).
- Chain C's T15R and chain A's T15N wait for this track (T15US05, 07, 09).
