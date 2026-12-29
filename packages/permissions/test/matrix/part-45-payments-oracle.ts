// The cases of the permission matrix of tenant payments (track TWS9; docs/design/part-45.md
// section 13; autobuild/SPEC.md Q45.902, Q45.907, Q45.909; KPI K2 beside the frozen
// `../contract/matrix.test.ts`) and what each of them must answer. Written from the rules as they
// are stated, not from the contract, the request path or the handlers, and it imports nothing:
//
//   - all four procedures need the grant `customize`; no other grant of a builder replaces it;
//   - `account.get`, `connect` and `disconnect` belong to the feature `payments.tenant`: without it
//     they are not there; a refund does not ask for it, since who paid may still be owed money;
//   - a workspace that does not pay the platform is read-only first (`restricted`) and then shut,
//     which comes before every other question; a refund goes on in both;
//   - a support session sees the state of the account and changes nothing;
//   - connecting an account and giving money back need a sign-in of the last 15 minutes; looking and
//     disconnecting do not.
export const PROCEDURES = ['get', 'connect', 'disconnect', 'refund'] as const;
export type PaymentsProcedure = (typeof PROCEDURES)[number];
/** `builder`: every grant there is but `customize`. */
export const GRANTS = ['customize', 'builder', 'none'] as const;
export type GrantOf = (typeof GRANTS)[number];
export const SIGN_INS = ['fresh', 'old'] as const;
export const SESSIONS = ['member', 'support'] as const;
export type SessionKind = (typeof SESSIONS)[number];
export const FEATURE = ['on', 'off'] as const;
export const STAGES = ['open', 'restricted', 'shut'] as const;

/** A workspace at one moment, and how long ago its people signed in. */
export interface Setting {
  stage: (typeof STAGES)[number];
  feature: (typeof FEATURE)[number];
  signIn: (typeof SIGN_INS)[number];
}
export interface PaymentsCase extends Setting {
  procedure: PaymentsProcedure;
  grant: GrantOf;
  session: SessionKind;
}
/** `ok`, or the code of the refusal. */
export type PaymentsOutcome =
  | 'ok'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'SIGNIN_REQUIRED'
  | 'TENANT_READ_ONLY'
  | 'TENANT_LOCKED';

export const SETTINGS: readonly Setting[] = STAGES.flatMap((stage) =>
  FEATURE.flatMap((feature) => SIGN_INS.map((signIn) => ({ stage, feature, signIn }))),
);

export const casesOf = (setting: Setting): PaymentsCase[] =>
  PROCEDURES.flatMap((procedure) =>
    GRANTS.flatMap((grant) =>
      SESSIONS.map((session) => ({ ...setting, procedure, grant, session })),
    ),
  );

export function expectedAnswer(c: PaymentsCase): PaymentsOutcome {
  if (c.procedure !== 'refund') {
    if (c.stage === 'shut') return 'TENANT_LOCKED';
    if (c.stage === 'restricted' && c.procedure !== 'get') return 'TENANT_READ_ONLY';
    if (c.feature === 'off') return 'NOT_FOUND';
  }
  if (c.grant !== 'customize') return 'FORBIDDEN';
  if (c.procedure === 'get') return 'ok';
  if (c.session === 'support') return 'FORBIDDEN';
  if (c.signIn === 'old' && c.procedure !== 'disconnect') return 'SIGNIN_REQUIRED';
  return 'ok';
}
