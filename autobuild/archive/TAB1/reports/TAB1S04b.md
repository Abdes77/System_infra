STATUS: DONE

Built `packages/server/src/experiments/{index,by,errors,kinds,gates}.ts`, the export `./experiments` in
`packages/server/package.json`, and `packages/server/test/experiments/{stand-in-kinds,kinds.test,gates.test}.ts`.

Done when:

- `pnpm test packages/server/test/experiments`: `Test Files 2 passed (2)`, `Tests 47 passed (47)`. It covers each refusal of `defineTestKind` in a test process (throws) and with stubbed hosted variables (left out, reported once, no throw), and both gates for an unknown kind, real-looking kinds (`price`, `automation:inbox.reply`) and the stand-ins.
- `index.ts` exports by name only, no star export, nothing ending in `ForTests`; asserted by the test "exports the public names by name, and importing it opens and registers nothing" (fresh import of `@erp/server/experiments`: no new TCP, pipe or TLS resource, `testKinds()` empty).
- `pnpm check:imports`: `imports ok: 3798 files, 18287 imports`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. One full `pnpm verify` through `tab1-verify.sh`: `VERIFY-END exit 0 in 1631 s`.

Verify: exit 0 in 1631 s
Rule 14: nothing generic (a registry and two gates of this product); the existing `checkTest`, `throttledReport`, `reportableError` and `reportError` are used.

Settled details:
- Gates answer `no_guard` outside a software test even for a kind a test had opened; `passGatesForTests` throws there. Several openings of one kind stack, the latest answers, each undo removes only its own.
- A refused kind throws `ExperimentError('invalid')` with `issues`; outside a software test it is handed back, not registered, and reported once (throttled by key and reason). A kind that cannot be read at all gives the issue path ''.
- A registered kind is frozen in place (the same object is answered).
- `byOfActor` answers `staff` for a non-empty `staffId`, else `{ origin: 'kind' }`.

Deviations: one line outside "Owns": `VITEST=` (empty, with a comment) in `.env.example`, because `check env-example` refuses a variable the code reads and the example does not name.

Skipped: none.

For later steps:
- `new ExperimentError(code, { message?, issues?, detail? })`; `name` is `ExperimentError`.
- `standIns()` returns `{ platform, tenant, noGatePlatform, noGateTenant, watchedByKindPlatform, watchedByKindTenant }`, keys `standin.<home>`, `standin.<home>.no_gate`, `standin.<home>.by_kind`; goals `chosen_1d` (winner) and `complaint_1d` (guard), share after 24 hours, 1 to 30 days; `acts: ['show']`. `useStandInKinds()` is counted: the kinds go when the last user has undone.
- `stand-in-kinds.ts` is imported by relative path (`packages/server/test/experiments/`); `passGatesForTests` and `removeTestKindForTests` come from `src/experiments/{gates,kinds}.ts`, not from the package export.
