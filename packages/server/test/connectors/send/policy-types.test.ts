// What a caller may set of the gate's policy (autobuild/SPEC.md Q58.101, step TPO1S01b), as types:
// `pnpm typecheck` reads this file (`packages/server/tsconfig.json`). A new member of `EgressPolicy`
// would be one of `BodyPolicy` too, and go over what the sender sets: the day there is one, this does
// not compile, and it is decided in `POLICY_OF_SENDER` whose it is.
import { expectTypeOf, it } from 'vitest';
import type { BodyPolicy } from '../../../src/connectors/send/outcome.ts';

it('a caller sets one member of the gate’s policy', () => {
  expectTypeOf<keyof BodyPolicy>().toEqualTypeOf<'maxRequestBytes'>();
});
