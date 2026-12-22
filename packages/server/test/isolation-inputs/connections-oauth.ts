// Isolation inputs of `connections.oauth.*` (TOAUS04; K1 case 1 of docs/design/part-08.md
// section 5, autobuild/SPEC.md Q37.66): each procedure takes a connection id, and B's connection
// of the fake code-flow connector `oauth_probe` in its place must answer NOT_FOUND, leaving B's
// rows and B's OAuth states (`platform.oauth_states`, in the world's fingerprint) unchanged. A's
// valid `start` stores one state of A and answers the vendor's URL.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'connections.oauth.start': {
    input: (t) => ({ connectionId: t.oauthConnectionId }),
    swap: { oauthConnectionId: 'oauthConnectionId' },
  },
  'connections.oauth.status': {
    input: (t) => ({ connectionId: t.oauthConnectionId }),
    swap: { oauthConnectionId: 'oauthConnectionId' },
  },
};
