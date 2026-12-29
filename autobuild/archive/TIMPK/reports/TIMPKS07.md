STATUS: DONE

# TIMPKS07 · The fourteen transforms

Built `packages/intake/src/transforms.ts` (`applyTransform`, `findOption`, the types `TransformContext` and `TransformResult`; not exported from `src/index.ts`), `test/transforms-run.ts` (the cases), `test/transforms.test.ts` (happy-dom), `test/transforms.node.test.ts` (node), and twelve `TIMPKS07` lines in `docs/DECISIONS.md`. `src/shapes.ts` needed no addition.

## Done when

1. `pnpm verify` exits 0. Run once in the background to its end: `verify: pnpm test ok in 1509.3 s`, `verify: ok in 1509.5 s`, `exit 0`.

Verify: exit 0
Verify time: 1510 s

2. Same cases in both environments, titles start with the kind. The step's two label checks: `315 tests passed, every label counted` for each file. Per kind: text 7, name_part 24, email 13, url 22, phone 22, number 23, money 51 (15 titled `agree:` or `disagree:`), date 47 (one-letter months under `MMM` and `MMMM`), dateTime 42, boolean 6, choice 25, multiChoice 13, reference 5, user 14. Currencies with 0 (JPY), 2 and 3 (KWD) digits; exact halves of both signs for each.
3. `TZ=America/Sao_Paulo` and `TZ=Pacific/Apia` before `pnpm exec vitest run packages/intake/test/transforms`: `630 passed (630)` each.
4. `grep` finds `normalizeEmailKey` and `normalizePhoneKey` in one test file, `packages/server/test/inbox/leads-resolve.test.ts`. Its texts are the cases titled `the inbox: …`, with the same answers.

Other checks of the step: typecheck, lint and check each `verify: ok`; `pnpm test packages/intake/` `15 passed (15)` files (run before the last small edit of the date reader; the full verify ran after it); the esbuild browser bundle is silent; the four files exist.

Extra proof, run once and not kept: 100,000 random texts each for email and phone against the rules of the two inbox functions, no difference; 440,000 random wall times in 11 zones, never the second of two instants. Kept as a test: every date shape is read as the detection reads it.

Used: nothing new. The installed packages do the generic parts: `libphonenumber-js` (phones), `date-fns` with `@date-fns/utc` (parsing), `@date-fns/tz` (`tzOffset`), `@erp/money` (`currencyDigits`, `roundHalfAway`, `isTimeZone`). No registry search was needed, no file copied.

UI deferred: none (logic only).

Deviations:
- T8 names `locale: enUS`. It is not passed: `enUS` is only exported from `date-fns/locale`, which the frozen `test/imports.test.ts` refuses. It is the default of `date-fns`, and nothing in the repository changes that default.
- T10 `z(t) = tzOffset(zone, t)`: `@date-fns/tz` 1.5.0 loses the sign of offsets between -1:00 and 0:00 (Monrovia until 1972), so the sign is put back with `Intl`. A case pins it.
- Stricter than the brief, where a value would be wrong silently, each with a decision line:
  - url: an e-mail address, `mailto:`, a scheme without `//`, and bare numbers that a URL reads as an IP address (`5`, `12.5`, `05.06.2024`) are `invalid_url`. The 2,000 limit counts the added `https://`.
  - dates: digits without signs must be as many as the pattern has (`2024115`), `yy` needs two digits, and `a` needs AM or PM (`date-fns` reads `9:00 at night` as nine in the morning).
- Wider than "at the end" in T8: a fraction is also taken off before AM or PM, because TIMPKS03 detects it there. An offset or fraction is taken off only when the text has more rows of digits than the pattern.
- `findOption`'s index is a `WeakMap` keyed by the transform's `map`, not by the transform, since the function receives the map. It is still built once.

For TIMPKS08: a transform's format, zone and map are read as fixed after its first use. The issue's text is trimmed.

Skipped: none.
