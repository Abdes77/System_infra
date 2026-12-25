# Barcode reading package: evidence for Q48.1002, Q48.1003, KIP10 (24 December 2026)

Nothing was installed or changed in /home/user/System_infra. Work folder: `/tmp/claude-0/s/478377362703/scratchpad/reader-research` (scripts in `scripts/`, pictures in `pics/`, `set2/pics/`, `neg/pics/`, raw results in `results-*.json`).

## Recommendation
`@zxing/library` 0.23.0 (Apache-2.0; one dependency, `ts-custom-error` 3.3.1, MIT), WITHOUT `@zxing/browser`, with our own small loop around it (turned attempts, second binarizer, confirmation of one-dimensional reads). It is the only plain-JavaScript candidate that has all seven formats, passes the limits and is not a wrapper around an older copy of itself.

## 1. The policy (read from the files)
- `apps/client`, `apps/admin`, `apps/portal` `vercel.json`, all the same: `script-src 'self'`, `worker-src 'self'`, `connect-src 'self'`, `img-src 'self' data: blob:`. No `unsafe-eval`, no `wasm-unsafe-eval`, no `blob:` worker. So WebAssembly is out, and so is a worker made from a blob.
- `Permissions-Policy: camera=()` in all three today; Q48.1004 has to change the client.
- I found no content policy header in the local servers (search for the header name over ts/mjs/js/json): the policy is only in the vercel files and copies in tests. A local browser test therefore does not prove a package works under the policy unless the test sets the header itself.
- MEASURED: with the client's exact header, Chromium refused `zxing-wasm`: "WebAssembly.instantiate() ... violates ... script-src 'self'".

## 2. Candidates
Read from the registry and the installed files. Size = one esbuild bundle, minified / gzip -9, bytes (measured). grep = on that bundle.

| Package | Version, released | Licence file | Dependencies | min / gzip | Of the 7 formats | eval, new Function, wasm, blob worker, CDN | Verdict |
|---|---|---|---|---|---|---|---|
| @zxing/library, only the needed readers (deep imports) | 0.23.0, 2026-04-29 | Apache-2.0 | ts-custom-error (MIT) | 306,294 / 79,088 | 7 | none | best |
| @zxing/library, package root | same | same | same | 458,813 / 119,387 | 7 | none | fallback way of importing |
| @zxing/browser (camera helpers) | 0.2.1, 2026-07-06 | MIT | peer @zxing/library | 485,135 / 125,332 (includes the library) | 7 | none | not needed: we own the camera |
| html5-qrcode | 2.3.9, 2026-12-06 (2.3.8 was 2023-04-15) | Apache-2.0 | none; carries its own copy of zxing-js in `third_party` | 374,538 / 109,916 | 7 | none | weaker, brings a user interface |
| @ericblade/quagga2 | 1.14.1, 2026-11-29 | MIT | gl-matrix (MIT) | 159,579 / 45,443 | 4 (one-dimensional only) | `new Function` / `Function(` 3 times, blob worker 1 | OUT: hard limit |
| jsqr | 1.4.0, 2021-04-24 | Apache-2.0 | none | 131,084 / 46,382 | QR | none | QR only, old |
| qr (paulmillr) `/decode.js` | 0.7.2, 2026-09-28 | MIT or Apache-2.0 | none | 44,277 / 18,313 | QR | none | best small QR-only one |
| @nuintun/qrcode | 5.1.0, 2026-11-05 | MIT | tslib (0BSD) | 26,481 / 8,985 | QR | none | not measured for reading |
| quirc-mesh | 0.2.0, 2026-05-28 (2 versions) | ISC | none | 29,320 / 11,155 | QR | none | QR only, very young |
| qr-decoder-js | 1.0.8, 2026-11-24 (first 2026-09-08) | jsQR's Apache-2.0 + MIT part; no single licence file | none | 36,167 / 13,057 | QR | none | not measured for reading |
| qr-scanner | 1.4.2, 2022-11-23 | MIT | @types/offscreencanvas | 15,726 + 43,952 / 5,575 + 10,137 | QR | worker, createObjectURL | QR only |
| javascript-barcode-reader | 1.1.0, 2026-11-02 | MIT | jimp ^0.22 (npm audit: 5 moderate in that chain) | not built | one-dimensional | - | OUT: `main` and `module` point to `dist/`, which is not in the package |
| zxing-wasm `/reader` | 3.1.9, 2026-12-11 | MIT | @types/emscripten | 44,902 / 14,658 + wasm 958,792 / 414,302 | 7 | WebAssembly; fetches the wasm from fastly.jsdelivr.net unless overridden | OUT: policy |
| barcode-detector | 3.2.6, 2026-12-11 | MIT | zxing-wasm | 50,703 / 16,321 + the same wasm | 7 | as above | OUT: policy |
| rxing-wasm | 0.5.9, 2026-11-08 | Apache-2.0 | none | wasm 2,418,087 / 956,876 | not checked | WebAssembly | OUT: policy |
| @undecaf/zbar-wasm | 0.11.0, 2024-05-22 | LGPL-2.1 | - | wasm 238,653 | not checked | WebAssembly | OUT: licence and policy |
| @undecaf/barcode-detector-polyfill | 0.9.24, 2026-11-24 | MIT | zbar-wasm (LGPL) | - | - | - | OUT: dependency's licence |
| zbar.wasm | 2.1.1 (npm modified 2022) | LGPL-2.1 (registry field) | - | - | - | - | OUT: licence |

Also seen: `quagga` 0.12.1 (replaced by quagga2), `@cflorioluis/barcodereader` 0.2.1 (Rust to WebAssembly, by its description), Dynamsoft and Scanbot SDKs (commercial products; licence not opened), `datamatrix-decoder` (by its description a decoder for medical Data Matrix; not opened). Eight npm searches (20 results each) showed no other plain-JavaScript package for Data Matrix or PDF417.
Repository lockfile: no reader. Only `qrcode-generator` 2.0.4, a QR writer (packages/print, apps/admin).

`bwip-js` 4.11.4 (2026-08-19, MIT) made the test pictures. All seven formats. Its package also carries `fonts/Inconsolata.otf` under the SIL Open Font License, which is not on our list. If KIP10 needs pictures, committing finished PNG files avoids adding the package.

Vite 8 library build of the same entries (minified by Vite, gzip -9): deep imports 408,725 / 86,945; root 609,747 / 131,406. The real app build was not tried.

## 3. Reading: measured
Real Chromium (headless), page served with the client's exact policy. Every reader was asked for all formats it has. "Wrong" = other text, other format, or a reading where there is no code.
- **Set 1**, 252 pictures: 7 formats x 3 texts x 12 variants (clean; turned 3, 10, 20, 45, 90, 180; blur sigma 1 and 1.6 px; low contrast; noise; mixed), narrowest bar 2 px for one-dimensional and PDF417, 5 px for QR and Data Matrix; plus 30 without a code. Hard on purpose.
- **Set 2**, 168 pictures: 7 x 3 x 8 (clean; turned 5, 15, 90, 180; blur of half a module; low contrast; mixed), narrowest bar 3 px (5 px for QR, Data Matrix); plus 60 without a code.

Ways of calling zxing: **one try** = one attempt. **S1** = 0 and 90 degrees, each with both binarizers. **S3** = 0, 90, 12, -12, 102, 78 degrees with both binarizers, and a one-dimensional reading counts only when the picture turned 4 degrees more or less gives the same text.

Read of 24 per format, set 2 (rest not read; wrong 0 everywhere in this table):

| | QR | Data Matrix | Code 128 | Code 39 | EAN-13 | EAN-8 | PDF417 | total of 168 |
|---|---|---|---|---|---|---|---|---|
| zxing one try | 21 | 20 | 21 | 21 | 21 | 21 | 15 | 140 (83.3 %) |
| zxing S1 | 24 | 24 | 24 | 24 | 24 | 24 | 18 | 162 (96.4 %) |
| **zxing S3** | 24 | 24 | 23 | 24 | 24 | 24 | 24 | **167 (99.4 %)** |
| html5-qrcode | 20 | 17 | 15 | 14 | 15 | 14 | 15 | 110 (65.5 %) |
| quagga2 | - | - | 12 | 23 | 22 | 10 | - | 67 of 96 |
| control: zxing-wasm (Node) | 24 | 24 | 24 | 24 | 24 | 24 | 18 | 162 (96.4 %) |

Read of 36 per format, set 1:

| | QR | Data Matrix | Code 128 | Code 39 | EAN-13 | EAN-8 | PDF417 | total of 252 | wrong |
|---|---|---|---|---|---|---|---|---|---|
| zxing one try | 31 | 29 | 24 | 24 | 27 | 27 | 18 | 180 (71.4 %) | 0 |
| zxing S1 | 36 | 32 | 27 | 27 | 30 | 30 | 21 | 203 (80.6 %) | 0 |
| zxing S3 | 36 | 36 | 29 | 30 | 30 | 33 | 27 | 221 (87.7 %) | 0 |
| html5-qrcode | 32 | 24 | 18 | 18 | 21 | 21 | 18 | 152 (60.3 %) | 0 |
| quagga2 | - | - | 31 | 33 | 32 | 19 | - | 115 of 144 | 3, all as EAN-8 (one was a PDF417) |
| jsQR | 33 | - | - | - | - | - | - | 33 of 36 | 1 (empty text on a Code 128) |
| qr (paulmillr) | 36 | - | - | - | - | - | - | 36 of 36 | 0 |
| quirc-mesh | 36 | - | - | - | - | - | - | 36 of 36 | 0 |
| control: zxing-wasm (Node) | 36 | 36 | 26 | 27 | 30 | 30 | 21 | 206 (81.7 %) | 0 |

What zxing does not read:
- One try: low contrast QR and Data Matrix (the second binarizer cures it), one-dimensional codes at 90 degrees, PDF417 from 10 degrees on.
- S3, set 1: blur of 0.8 module in one-dimensional codes and PDF417; 45 degrees in Code 128, Code 39, EAN-13 and PDF417; PDF417 at 20 degrees; one low-contrast Code 128 (lost by the confirmation rule, in both sets). The control loses the blur and most of the angles too.

**Wrong readings are a real risk with more attempts.** An earlier loop (0, 90, 45, 20, -20 degrees, no confirmation) read EAN-8 "00216098" from a picture of random squares: 1 wrong in 282. A separate run on 35 code-less pictures, 630 one-dimensional attempts, gave 2 false EAN-8 (one picture, 98546107); neither passed the confirmation. With confirmation: 0 wrong in 510 pictures.

Time per picture, this machine: one try median 2 to 3 ms, highest 141 ms; S3 median 8 to 14 ms, highest 1.5 s (nothing found, every attempt used). For the camera: one or two attempts per frame, changing the angle from frame to frame. A phone was not measured.

Limits of this measurement:
- Pictures are generated: no perspective, glare, curved surface, uneven light or real camera.
- I made set 2 with wider bars after seeing set 1, and chose S3's angles after set 1. 99.4 % shows the target can be met with fair pictures; it is not a forecast for photographs. With 2 px bars and hard variants the same loop gets 87.7 %, below 95 %.
- The earlier loop had a half-pixel fault of mine at 90 degrees; its counts are left out, except the wrong reading, which stands.
- quagga2 ran with one setting (`locate`, `medium`, `halfSample`); tuning could change its count, not its `new Function`.
- Not tested: GS1 separators in Data Matrix and Code 128, inverted codes, several codes in one picture.

## 4. What pages say (not measured)
- zxing-js README (in the package): "Project in Maintenance Mode Only", "Only bug fixes and minor enhancements will be considered", looking for maintainers. PDF417 uses `BigInt`.
- html5-qrcode README: maintenance mode, "Pull requests also won't be merged"; decoding depends on zxing-js.
- quagga2 README has a section "Handling false positives".
- Scanbot, a competitor, says quagga2 gives false positives with EAN codes and that html5-qrcode stalled in 2023: https://scanbot.io/blog/quagga2-vs-html5-qrcode-scanner/ (the registry shows 2.3.9 since).
- GitHub issue lists were not read: the GitHub API is closed to this session.

## 5. If @zxing/library is taken
- Deep imports such as `@zxing/library/esm/core/qrcode/QRCodeReader` work because the package has no `exports` field; types are beside the files. They are not a promised interface: pin the exact version. If they break, the root import costs about 40 KB gzip more.
- The esm files have no file extensions, so plain Node cannot load the deep paths (tried: ERR_MODULE_NOT_FOUND); a test runner has to bundle them (for Vitest probably `server.deps.inline`; not tried).
- `engines.node` is ">= 24"; the repository says ">=22.12" with `engine-strict=false`, so expect a warning only.
- `RGBLuminanceSource` was given one grey byte per pixel, computed from the canvas.
- Pass the wanted formats as hints; do not switch on formats nobody asked for.
- Do not show an EAN-8 or other one-dimensional reading after a single hit: ask for a second, equal one (next frame, or the turned picture).
- In a browser test, set the policy header, otherwise the test proves nothing about it.
