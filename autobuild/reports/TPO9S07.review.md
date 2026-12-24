# Review of TPO9S07: Slots

Two faults and one weak spot in the code, and one gap in the tests, all fixed in the working tree. Run against the old source, the new tests fail for faults 1 and 2 (3 failed); all pass now.

1. **Medium: a zone that does not exist was accepted, with the wrong sign.** `GMT+10`, `GMT-14`, `Etc/GMT+13` and `Etc/GMT+14` are unknown to `Intl`, but `tzOffset` then guesses from the digits: `GMT+10` gave 10 hours ahead, while `Etc/GMT+10` is 10 hours behind. The brief asks for a TypeError. `offsetOf` in `src/time.ts` now lets through only `Etc/GMT-10` to `-14` and `Etc/GMT+10` to `+12`.
2. **Small: a slot was lost without need in the spring night of Nuuk and Scoresbysund.** A slot left out for the 3 hours still counted among the 3 of its wall day, so the last slot of that Sunday went too, with only 2 others on the day. `slotsBetween` now counts only slots that keep the 3 hours. Whether a slot stays still does not depend on where the span begins.
3. **Small, not seen failing here: an empty `timeZone`.** The package keeps answers by offset text. Where the runtime writes UTC as `GMT` without digits, `''` would be answered with 0 once UTC had been asked. This machine (Node 22.24, ICU 78) writes `GMT+00:00` and refused it already. `''` is now refused outright; its test also passes on the old source here.
4. **Tests:** nothing proved that slots are spread evenly over the days and lie in equal pieces of the window. The 10,000 generated plans now check both, in weeks without a change of clocks.

One line was added to `docs/DECISIONS.md` for 1 and 2.

Checked besides:
- A separate script outside the repository: every zone of `Intl`, each change of offset from 2011 to 2029, 16,392 plans. No two slots within 3 hours, never 4 on a wall day, and a cut near the change gives the same as the whole. This includes Apia's skipped day.
- Gaps, times shown twice, the 21 hours, the errors by member name, the exports and the dependency list, by reading.
- No placeholder, no copied file, no frozen contract file changed, no edit outside the step's paths.

Known, not changed: `@date-fns/tz` 1.5.0 reads an offset between 0 and -1 hour with the wrong sign (Monrovia before 1972). No zone has such an offset today.

Commands, all exit 0:
- `node autobuild/steps/tpo9-checks.mjs step TPO9S07`: `tpo9 step TPO9S07: ok`
- `pnpm install --frozen-lockfile`
- `pnpm test tools/checks`: 420 passed (vitest also prints that Vite servers keep it from exiting, as in the builder's report)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `npx vitest run packages/posts`: 15 files, 1,253 tests passed. Package tests: 11.3 s

Full `pnpm verify` was not run: the brief leaves it to TPO9S02 and TPO9S10.
