// The entry `@erp/posts/stand-in`: pretended networks for tests, and for the app with `POSTS_FAKE=1`. The
// entry `@erp/posts` never hands it on, so no page loads it.
export {
  createPretendedNetwork,
  type FaultKind,
  type PretendedAccount,
  type PretendedNetwork,
  type PretendedOp,
  type PretendedOptions,
  type StandingPost,
} from './network.ts';
export { pretendedWire } from './wire.ts';
