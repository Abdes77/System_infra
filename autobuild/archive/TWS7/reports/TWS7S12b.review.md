Two problems found and fixed.

Verify: exit 0 in 1160 s

That is one full `pnpm verify` after the last change (needed because files outside `packages/site` changed): Test Files 1597 passed | 26 skipped (1623); Tests 63168 passed | 48 skipped (63216).

## Found and changed

1. **Medium: the early reading never ended when the Chromium of Lighthouse crashed or was killed.** The clean-up in `tools/kpi/sites/lib.mjs` looked only at `exitCode`, which stays null for a process that ended by a signal, and then waited for a `close` that had already come. The server stayed open, and SIGTERM did not end the command either, because its handler waits for the same clean-up. Reproduced by killing that Chromium: the command hung until it was killed with SIGKILL. This broke "no server or browser is left running, also after an error".
   Now `endLauncher` also looks at `signalCode`, and it removes the profile folder of a browser that ended by itself. Four tests in `tools/kpi/test/sites.test.ts`. Tried with a real Chromium killed while idle and at two moments of a Lighthouse run: each ended with its error, and nothing was left behind.

2. **Low to medium: the showcase did not show every value of a loader.** `packages/site/src/examples/showcase.ts` said it did, but a part with one sample and one variant got only the first value of `DATA_SAMPLES`. `profile.current` has two, the second without opening hours, telephone and e-mail, so KWS2 could have passed without reading that state. Now the first content is shown once more for each value that remains; parts whose values were all seen already keep the same sections. One test in `packages/site/test/showcase.test.ts`.

## Checked, no change needed

- The commands of "Done when", run again after the changes: `--only KWS2 --frame` exit 0 (50 pages, 28 s); `--only KWS2 --gate` exit 1 with "no part", and the checksums of `autobuild/kpi.json` and `docs/KPI_LOG.md` are unchanged; `quick.mjs` gives a score for each of the three front pages (its 19 page lines were counted before the changes); `pnpm install --frozen-lockfile` exit 0; `verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0.
- SIGINT of `quick.mjs` after 1, 5 and 8 s: exit 130, no Chromium and no profile folder left.
- KWS2 over the nine test parts instead of `PARTS` (a trial by hand, not committed): 110 pages, 61 s, 13 violations, as the builder reported; those I looked at are `target-size` in the test part `reach` in `ar`.
- The list of rules KWS2 switches on, against the rules of the installed axe-core 4.14.1: complete but for `color-contrast-enhanced` and the deprecated ones, as the decision says.
- The judge, the choice of files, recording and gate, the headers of the server against the brief, the pins, and that `lighthouse` is only a development dependency of the root.

## For TWS7S10

- Over the test parts axe left 427 `color-contrast` results undecided (81 for the frame alone). They do not fail KWS2, so a contrast that is really too low could stand among them. Neither the builder nor I looked into the causes.

No frozen contract file was changed. No file was copied from elsewhere.
