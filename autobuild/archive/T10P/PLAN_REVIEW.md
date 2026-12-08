# Plan review of track T10P

The planning agent wrote the plan; three critics read it (completeness and architecture, step
design, model and cost). The coordinator verified the lock-down findings by experiment with the
pre-installed Chromium. Round 1 below; all findings were applied. `node autobuild/ab.mjs
validate`: valid, 12 steps, no errors, four warnings answered at the end.

## Rule for the track session: Fable only where the plan names it

Fable builds nothing in this track. It runs only the two independent reviews the plan names:
T10PS03 and T10PS09, at `high`. `ab.mjs` can still print Fable on its own, because its retry
ladder moves attempt 4 and rescues to the strongest tier, and review try 3 to the strongest
model. The track session follows this rule:

- **Builds and rescues:** any build or rescue retry that the tool prints on `fable` is started
  on `opus` at `high`.
- **Reviews:** any review try that the tool prints on `fable` is started on `opus` at `high`,
  for every step except T10PS03 and T10PS09. Those two keep `fable` at `high`, never above.
- **Models list:** `fable` stays in `plan.models`, because the two reviews need it.

## Round 1

### A. The lock-down wall

1. **MUST, T10PS08: aborting in the route handler does not stop every request.** Done. The
   experiment showed that `<link rel=prefetch>` and `rel=prerender` reached a canary without
   passing the handler, and an aborted navigation still opened a TCP connection.
   - The stand-in now launches with a dead proxy merged into `browserUse()`:
     `proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>' }`.
   - The route handler stays, to record. It answers main-frame navigations with
     `route.fulfill({ status: 204 })`, which keeps the page (aborting gave an empty error-page
     PDF), and aborts the rest.
   - `/__blocked` also returns a running `total`.
   - The brief asks for a `docs/DECISIONS.md` line on this deviation from design 2.10 and 4.1.
   - The gate checks that the proxy, `isNavigationRequest` and `total` are in `renderer.mjs`.
   - Effort is raised to `high` (item 14).
2. **MUST, T10PS09: the hostile document and the canary.** Done.
   - The document gains `prerender`, `preload`, `modulepreload`, `preconnect`, `dns-prefetch`,
     `icon`, `manifest`, `<a ping>`, `srcset`, `<svg><image href>`, `<video poster>`/`<track>`,
     `<form action>` and `<base href>`.
   - The canary counts TCP connections (`server.on('connection')`), and KP2 is that number.
   - Header and footer: the test asserts 0 connections, that the PDF arrives, and that it holds
     the header and footer text. The non-empty `/__blocked` proof comes from a body probe in
     the same document. `hostile.mjs` notes that Chromium requests nothing for header and
     footer templates.
   - Tests read `total` before and after the render.
   - Gate checks: the new ways out are present in `hostile.mjs`, the spec uses
     `on('connection')`, and there are at least six tests.
3. **MUST, T10PS03: the escape oracle.** Done.
   - Fixed-value members (`align`, `style`, `paper.size`, `orientation`, `mime`, flags) come
     from literal tables and are never interpolated.
   - The corpus also goes into those members (cast past the types) and into header and footer
     trees.
   - Every attribute value except `alt` and `aria-label`, and the `<style>` text, must be
     byte-equal to the harmless baseline.
   - The text rule now reads: "appears as text after removing what `escapeHtml` drops and
     normalising CR LF, for text members only". For `accent`, `lang`, `alt` and svg attributes,
     only the element and attribute lists and the address rule apply.
   - The corpus gains `expression(` and the `}` and `;` breakers.
4. **SHOULD, T10PS09: the built path through the stand-in.** Done. Test 3 sends a
   `buildDocument` over the hostile corpus through the stand-in (the corpus's placeholder
   address is replaced by the canary's) and expects 0 connections and no new `/__blocked`
   entry. The floor moves from 101 to 102 (six new tests).
5. **SHOULD, T10PS03: header and footer styling.** Done. Header and footer use inline styles
   only, and no class other than `pageNumber` and `totalPages`. A test checks this.
6. **SHOULD, T10PS08 and T10PS11: the Dockerfile flags and the owner's check.** Done.
   - The Dockerfile adds `--chromium-proxy-server=http://127.0.0.1:9`,
     `--api-disable-download-from=true`, `--webhook-disable=true` and
     `--libreoffice-disable-routes=true`.
   - The tag regex is `(8|9)\.[0-9]+\.[0-9]+`. The brief says to pick the newest 8.x.y known to
     exist, and 9.x only if a 9 release and its flags are known.
   - The live check (T10PS12) includes prefetch, prerender and meta refresh.
   - The HUMAN_TODO line "check the tag exists, and the flags and fields against the pinned
     version" is now unconditional, so T10PS11's gate asks for at least four section-9 items.

### B. Other build steps

7. **SHOULD, T10PS01: move the logical-CSS extension.** Done. The extension of
   `logical-css.mjs` and its `print-css` fixture move from T10PS03 into T10PS01, together with
   the `check:selftest` grep. T10PS03 only states that the rule applies, and its protect list
   now covers all of `tools/checks`.
8. **SHOULD, T10PS04: QR vectors.** Done. The vectors come from
   `QRCode.create([{ data: <utf8 bytes>, mode: 'byte' }], { errorCorrectionLevel: 'M', version,
   maskPattern })`, with the version and mask read from `qrcode-generator`'s matrix. UTF-8 is
   passed as a byte string to `addData(…, 'Byte')`; the brief forbids overriding the global
   `stringToBytes`.
9. **SHOULD, T10PS03 and T10PS09: `samples.ts` must not import blocks.** Done. The MVP `detail`
   sample is a literal `DocNode` copied from the expected value in `detail.test.ts`. The live
   MVP output is built only in `html.test.ts`. The gate refuses an import from `blocks/` in
   `samples.ts`.
10. **SHOULD, T10PS05: e-mail and spreadsheet.** Done.
    - E-mail gets T10PS03's oracle: the corpus goes into every text member, the preheader,
      `lang`, `alt` and the fixed-value members.
    - The brief has a "For the reviewer" section, and the review is opus at `high`.
    - Spreadsheet: sheet names and column titles are XML-escaped (`R&D`), and money `digits` is
      clamped to an integer from 0 to 6.
    - Spreadsheet tests send the corpus through cells, titles and sheet names; every part must
      parse and every value must read back.
11. **SHOULD, T10PS02: prove every field type is covered.** Done. A check greps each of the 14
    `FIELD_TYPE_KEYS` in `fields.ts` and `ar-XB` in `format.test.ts`. Effort is lowered to
    `medium`.
12. **SHOULD, T10PS06: the walk's cases and the feature-key check.** Done.
    - The brief has a table: for hidden, feature off, migration failure, `print` throws, `print`
      returns null, and a type without a definition, it says what happens to the node, its
      children and the notice. There is one test per row, and DECISIONS lines where a row goes
      beyond the design.
    - `feature-keys.mjs` now finds `definePrint({…})` calls, with the self-test fixture
      `print-unknown-feature`. Its protect list was narrowed to `index.json`, `lib.mjs` and
      `selftest.mjs`, and the gate greps the self-test line.
13. **SHOULD, T10PS07: adapter rules and tests.** Done.
    - `PDF_RENDERER_URL=fake` counts only in `APP_ENV` development or test; otherwise the mode
      is `null`.
    - Requests use `redirect: 'error'` and a 50 MB answer cap. A caller's abort gives
      `renderer_failed`.
    - Tests: the fake answers `pdfa: false` even when asked; `FAKE_PDF_DIR` comes from
      `mkdtemp`; `tools/db/global-setup.mjs` prunes the fake folder (now in Owns).
    - The egress-allow instruction is removed: it is now a "Do not change" item and the merge's
      job (CHAIN rule 10).
    - One end-to-end case runs `definePrint` → `buildTree` → `buildDocument` → `renderPdf`
      (fake) → `pdfText` and `readFakePdfs`, so T10PS06 is added to `depends_on`.
14. **SHOULD, T10PS08: prove the API gets the renderer address.** Done. The stack check reads
    `/proc/<pid on 3100>/environ` for `PDF_RENDERER_URL=http://127.0.0.1:3120` before it stops
    the stack. Effort is `high`.
15. **SHOULD, T10PS09: narrow the reviewed step.** Done.
    - `pdf.live.test.ts` is also gated on `ERP_LIVE === '1'`. `ERP_LIVE=` is added to
      `.env.example`, because check `env-example` requires it.
    - `samples.mjs` and the live test move into the new step T10PS12 (sonnet at `high`, opus
      review at `medium`, no browser suite), placed after T10PS09.
    - T10PS09's check is `pnpm test:e2e e2e/print/`. `--floor --raise` and the `minPassed`
      check (at least 102) move into T10PS10.
    - The reviewer sections of T10PS03 and T10PS09 read snapshots, `hostile.json` and
      `pnpm-lock.yaml` only with `grep` or `head`. The mutation trial runs only
      `lockdown.spec.ts` and then restores `renderer.mjs`.
16. **SHOULD, T10PS10: KP1 verdict, durations, waiting.** Done.
    - The KP1 verdict word must equal `pass` in `KP1.json`, and the gate compares them.
      T10PS11 takes KP1 and KP2 from `.tmp/print-kpi/*.json`.
    - Durations are corrected: verify about 180 s, e2e about 590 s, a11y about 80 s, k6 about
      35 s, k1 and k2 about 20 s each.
    - Check timeouts are now 2700 s and 600 s.
    - T10PS09 and T10PS10 wait in bounded `timeout 540` loops and read only `tail -n 30`.
17. **SHOULD, T10PS11: the added-lines check.** Done. It uses `git diff --numstat` with the sum
    of removed lines equal to 0.

### C. Models

18. **SHOULD: review effort.** Done. Reviews are opus at `high` on T10PS01, T10PS05, T10PS06
    and T10PS07, and stay at `medium` on T10PS02, T10PS04 and T10PS11.
19. **SHOULD, T10PS03 and T10PS09: the isolation link.** Done. Their `why` now says that one
    renderer serves every tenant, that an escape or an outgoing request can reach another
    tenant's data or platform credentials, and that design section 5 lists it under isolation.
20. **MUST: the rule for Fable printed by the tool.** Written above, under "Rule for the track
    session".
21. **MUST: answer the validator warnings.** Answered below.

## Deviations from the spec's step outline

- **T10PS04 before T10PS03:** T10PS03 depends on it.
- **T10PS05 depends on T10PS03:** the e-mail reuses the reviewed `escapeHtml` and corpus.
- **T10PS07 depends on T10PS06:** for the end-to-end case.
- **New step T10PS12** (samples and the live check), split off T10PS09.
- **Floor raise in T10PS10:** the floor is raised there, not in T10PS09.
- **Efforts:**
  - T10PS02 is `medium` (spec: `high`).
  - T10PS08 is `high` (spec: `medium`).
  - Reviews of T10PS01, T10PS05, T10PS06 and T10PS07 are `high` (spec: `medium`).
- **Logical-CSS extension in T10PS01**, not T10PS03.

## Validator warnings

- **No step of kind `harden`:** the security work of this track is the renderer's two walls.
  T10PS03 (escaping, CSP, SVG allow-list) and T10PS09 (no request leaves the renderer) are
  reviewed independently by Fable at `high`. The track touches no tenant data, sign-in or
  permissions.
- **The last step is kind `docs`, not `accept`:** `autobuild/CHAIN.md` (track session, step 3)
  orders the acceptance run before the refresh of the documents, which are written from its
  readings. The acceptance step is T10PS10.
- **Milestone M1 has 6 steps and no `integrate` step:** every step has its own review, and
  T10PS03's Fable review reads the HTML builder together with the SVG serializer. The seams
  between the walk, the builder and the renderer are covered by the end-to-end case of T10PS07
  (`definePrint` → `buildTree` → `buildDocument` → `renderPdf` → `pdfText`).
- **Milestone M2 has 4 steps and no `integrate` step:** the browser suite of T10PS09 runs
  adapter, stand-in and stack together. T10PS10 runs the whole suite, verify and the KPIs once
  more and repairs seams within its rules.
