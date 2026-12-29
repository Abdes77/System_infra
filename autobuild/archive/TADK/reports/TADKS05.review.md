No changes needed.

Checks: exit 0
(`pnpm test packages/ads/`: 8 files, 1,155 tests; `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`: each exit 0. No full verify, as TADK-common.md says. The builder's log of its full run,
`.tmp/tadk/run.log`, ends with "verify: ok in 1453.4 s", exit 0.)

Gate commands: `spot keys landing`, `signatures changeKey objectMarker parseLanding landingUrl` and
`exports TADKS05` all pass.

Worked out from the text of Q41.107, without the package and without the `hashed` texts of the fixture
(a Python script with hashlib and base64 that builds each canonical text from the account, basis and action):
- all 25 change keys and all 6 markers of `test/fixtures/keys.json` agree, and so does every `hashed` text
- campaign `c1` of plan-1, versions 1 and 2: both 86217304d596...; the same campaign for a test: 209d62bb0f1c...
- ad `c1/g1/a1` from a plan: b1acfbeca01c...; asked for by staff (whole basis): 5da91a25ca61...
- markers: `c1` qj5yzfjbvbh4, `c1/g1` iuwpntltvygu, `c1/g1/a1` sx3ntmz2tz4i and with a new text t7fpc4ckupcm,
  `f1` 3g2k2vzfg5gb

Read against Q41.133 and design 14.5, and tried by hand:
- `parseLanding`: size counted in bytes, names without case, first value that is not empty, a long click id
  dropped, a long UTM value cut, control characters, order of the click ids, `utm_source` only with `paid`
- `landingUrl`: tab inside a name, `??utm_source`, a lone `&`, a removed name before a trailing `&`, `%00` in a
  name, a lone surrogate: the rest stays, a second run gives the same bytes, and the new values are read back
- `landingUrl` keeps a space or line end at the end of an address as it is, so it becomes part of the page's
  address. That is the rule ("keeps every other byte"), and `checkPlan` refuses such an address (`url`)

Also checked:
- the exported shapes against design 14.5; only `planPath` and `adContentHash` are extra, and they are internal
- the tests assert what "Done when" asks for: every kind of action and basis, 1,000 texts, 1,000 hostile
  addresses, and 1,000 generated addresses for `landingUrl`
- the three TADKS05 lines of docs/DECISIONS.md fit the spec
- no `Mended:`, `Fixture corrected:` or `Reference corrected:` line in this step
- nothing copied, no new package, no frozen contract file changed, no file outside "Owns" but the report
  and the orchestrator's state
