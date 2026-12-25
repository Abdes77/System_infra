# TPO9S10: Acceptance

## Gate

`node autobuild/steps/tpo9-checks.mjs verify TPO9S10`, `node autobuild/steps/tpo9-checks.mjs docs`, `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, `node tools/kpi/posts.mjs --only KPO3 --gate`, `pnpm test tools/kpi/test/posts.test.ts`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

**The builder does the one full `pnpm verify`, last.** It takes 1,050 to 1,950 s here, more than one shell call may last. Run it like this and change no file but your report afterwards:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/tpo9-verify.log 2>&1; echo "exit $? in $(($(date +%s) - S)) s" >> .tmp/tpo9-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/tpo9-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0

Start no other `tools/verify.mjs` beside it. Never raise a limit, skip, retry or loosen a test (`docs/HOWTO.md`, "Keep pnpm verify under its limit"). Report line, at the start of a line: `Verify: exit 0 in <n> s`.

**The reviewer does not repeat it.** If the review changes code, run the commands of the gate and say so in the review report.

## Outcome

The track is proven as a whole, its reading is recorded, and the documents say what is there and how a network is added.

## Read

- `packages/posts/src/index.ts`, `src/wire.ts`, `src/target.ts`, `src/stand-in/index.ts` (describe the code, not the design)
- `git log --format='%h %s' --grep=TPO9S` for the commits; then `git log -p <commit of TPO9S01>..HEAD -- packages/posts/src/{rules,doc,states,plan,wire}.ts` and `git diff <commit of TPO9S01> -- docs/DECISIONS.md`
- `autobuild/SPEC.md` "Requirements" and "Decisions taken by default"
- `docs/HOWTO.md` "Move the LinkedIn wire to a new monthly version" (form); `docs/ARCHITECTURE.md` sections 1 and 2 (rows and import list of `packages/automations`); the last section of `docs/BUILD_REPORT.md`

## Owns

`docs/HOWTO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (added lines and sections only); `docs/KPI_LOG.md` and `autobuild/kpi.json` (written by the KPI command). A fault you find in `packages/posts/src` is repaired there with its test and named in the report; then `--plant all --gate` is run again.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## The documents

- `docs/HOWTO.md`, `## Add a network for posts`, short and in order: the page read first and its facts with date and `confirmed`; the name in `NETWORKS`; the rule file and what the schema asks; the golden test; the pretended network (nothing to write unless it has a way of its own); the wire as a package of its own with its lines in `.dependency-cruiser.cjs` and `tools/checks/layout.mjs`, proven by recorded answers first and, if it writes `handle`, `fault` and `standing` for the real form, by `@erp/posts/stand-in/contract`; `posts/wires.ts` (TPO1); KPO3. Also how a number is changed: file, `read`, `confirmed`, `rev`, golden test, KPO3.
- `docs/ARCHITECTURE.md`: a row of `packages/posts` in the table of section 1 (pure, browser and server; no app or package imports it yet), the line `posts         -> (none)` in the import list, its rule in section 2; a section `## Posts on channels: the pure package (track TPO9)` with the parts and every exported function by name, the three entries, how a `PostWire` is used step by step (prepare until null, publish once, look by steps), who seals `addresses`, what `unclear` means, the two tables of TPO9S04 (arrows; what an answer means for a target), and why the stand-in shares no code with the check.
- `docs/BUILD_REPORT.md`: `## Final build, track TPO9` in the form of the last track.
- `docs/DECISIONS.md`: the defaults of the spec are all there; add what is missing. No line twice.

## Done when

- The commands of the gate exit 0; the full `pnpm verify` ran once to its end with exit 0.
- `node tools/kpi/posts.mjs --only KPO3 --gate --record --step TPO9S10` exits 0.
- Every requirement Q58.901 to Q58.908 stands in the report with the test that proves it.
- A line `Types since TPO9S01:` lists every change of `src/{rules,doc,states,plan,wire}.ts` since that step's commit and says whether it only adds; TPO10, TPO11 and TPO12 read it.
- `git diff --name-status origin/main...HEAD` and the working tree show only paths the spec owns, documents, the shared lists and `autobuild/`; nothing of another track is deleted.
- A line `Deploy: nothing`, with its reason (no migration, variable, procedure or page; nothing imports the package yet).

## Steps added after this brief was written

TPO9S08c, TPO9S09b, TPO9S09c and TPO9S09d were added later (`tpo9-checks.mjs` does not know them; its check is `step TPO9S08b`). The
documents and the report cover them too: `otherIds` and the lines of `src/{rules,doc,states,plan,wire}.ts` they touched; in
`docs/ARCHITECTURE.md` what `wireCases` holds a wire to since TPO9S09c, and what it does not (last section of
`autobuild/reports/TPO9S09c.review.md`); in `docs/HOWTO.md` that a stage tells links, files and offer answers.
What only a live account can settle (an offer's button at Google; the byte count of a YouTube description, for TPO16) stands in the report
under `Not verified`.

## Out of scope

The merge, `pnpm test:e2e` (the session does it at the closing), any wire.
