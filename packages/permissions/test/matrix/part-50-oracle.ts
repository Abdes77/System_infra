// The cases of the permission matrix of checklists (track TPREP1; docs/design/part-50.md 6.1;
// autobuild/SPEC.md Q50.103; KPI K2 beside the frozen `../contract/matrix.test.ts`) and what each
// of them must answer. Written from the rules as they are stated, not from the contract, the request
// path or the handlers, and it imports nothing:
//
//   - any member reads the templates (`list`, `get`);
//   - writing a draft, publishing, archiving and taking the origin's document need the grant
//     `customize`; no other grant of a builder replaces it;
//   - without the feature `checklists.core` none of the procedures is there;
//   - a workspace that does not pay the platform is read-only first (`restricted`) and then shut,
//     which comes before every other question;
//   - a support session may what the person may whose session it is.
export const READS = ['list', 'get'] as const;
export const CHANGES = ['save', 'publish', 'archive', 'takeOrigin'] as const;
export type TemplateRead = (typeof READS)[number];
export type TemplateChange = (typeof CHANGES)[number];
export type TemplateProcedure = TemplateRead | TemplateChange;
/** `builder`: every grant there is but `customize`. */
export const GRANTS = ['customize', 'builder', 'none'] as const;
export type GrantOf = (typeof GRANTS)[number];
export const SESSIONS = ['member', 'support'] as const;
export type SessionKind = (typeof SESSIONS)[number];
export const FEATURE = ['on', 'off'] as const;
export const STAGES = ['open', 'restricted', 'shut'] as const;

/** A workspace at one moment. */
export interface Setting {
  stage: (typeof STAGES)[number];
  feature: (typeof FEATURE)[number];
}
export interface TemplateCase extends Setting {
  procedure: TemplateProcedure;
  grant: GrantOf;
  session: SessionKind;
}
/** `ok`, or the code of the refusal. */
export type TemplateOutcome =
  | 'ok'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'TENANT_READ_ONLY'
  | 'TENANT_LOCKED';

export const SETTINGS: readonly Setting[] = STAGES.flatMap((stage) =>
  FEATURE.map((feature) => ({ stage, feature })),
);

export const casesOf = (setting: Setting): TemplateCase[] =>
  [...READS, ...CHANGES].flatMap((procedure) =>
    GRANTS.flatMap((grant) =>
      SESSIONS.map((session) => ({ ...setting, procedure, grant, session })),
    ),
  );

export const isChange = (procedure: TemplateProcedure): procedure is TemplateChange =>
  (CHANGES as readonly string[]).includes(procedure);

export function expectedAnswer(c: TemplateCase): TemplateOutcome {
  if (c.stage === 'shut') return 'TENANT_LOCKED';
  if (c.stage === 'restricted' && isChange(c.procedure)) return 'TENANT_READ_ONLY';
  if (c.feature === 'off') return 'NOT_FOUND';
  if (isChange(c.procedure) && c.grant !== 'customize') return 'FORBIDDEN';
  return 'ok';
}
