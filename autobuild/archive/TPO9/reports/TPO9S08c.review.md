No changes needed.

Checked:
- `instagram.json`: `pictures.altMax` 1,000 with its I2 source (read 2026-12-24, confirmed, no note), as the brief gives it; no other rule value differs. The page itself was not opened again: this machine cannot reach it. `rev` 2 agrees with what TPO9S10's brief lists for a changed number.
- `checkPost` (`src/check/channel.ts`) and the pretended network (`src/stand-in/judge.ts`) read the same number, both count UTF-16 units, and neither judges the alternative text of a video. The builder's finding is right; a test on each side holds it.
- Tests: 1,000 passes and 1,001 gives `too_long` at the medium with `over: 1`; two-unit signs are covered on both sides; the pretended network refuses with `alt_too_long`. The golden rules and the source list were extended, not loosened.
- `otherIds`: optional, readonly, on both forms of `PublishAnswer` and on the `published` form of `LookAnswer`, with the comment the brief asks for. I removed each of the three members in turn: `tsc -p tsconfig.test.json` failed at the matching line of `test/wire.test.ts` each time. `wire.ts` was put back unchanged.
- `packages/posts/test/walk/`, `tpo9-checks.mjs` and `tpo9-src` are untouched, and everything compiles, so the change is additive.
- `docs/DECISIONS.md`: both lines are there, with the reasons and the note for TPO2 and TPO6.
- No frozen contract file changed, no file was copied, no secret, no stub.

Commands run: `npx vitest run packages/posts` (19 files, 3353 tests passed); `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each exit 0). Full `pnpm verify` was not run, as the brief says.

For the orchestrator (not part of the step's work, not changed): `autobuild/plan.json` no longer has step TPO9S09 and names TPO9S08c as the step of KPO3. This step does not build KPO3, and `tools/kpi/posts.mjs` does not exist yet. TPO9S09 has to be back in the plan, with KPO3 and the dependency of TPO9S10 on it, before TPO9S10 runs.
