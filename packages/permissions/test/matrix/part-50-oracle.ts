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
//   - a support session may what the person may whose session it is;
//   - a checklist has no rights of its own (part 50, 7): whoever may read the record it hangs on
//     reads it (`on`, `get`), whoever may change that record starts one (`start`), and for whoever
//     may not read the record nothing is there. No grant of a builder is asked;
//   - so with its photos (autobuild/SPEC.md Q50.108): who may read looks at them (`photoLinks`),
//     who may change sets one aside (`setPhotoAside`);
//   - whoever may change the record fills a checklist in (`save`), and so does whoever may only read
//     it when the checklist was given to them. That gives them nothing else;
//   - so only who may change the record decides between two answers (`choose`), opens a complete
//     checklist again (`reopen`) and removes a draft (`removeDraft`; SPEC Q50.106, Q50.109). A
//     support session is a person here, so it opens one again as its person does;
//   - whoever manages the members (the grant `manageMembers`) and may read one of its records erases a
//     checklist (`erase`), a locked one too (SPEC Q50.111). To change the record is not asked for and
//     does not replace the grant; without the grant they are refused before the checklist is looked at.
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

// ---------- checklists, by the right on the record ----------

export const RECORD_PROCEDURES = [
  ...(['on', 'get', 'photoLinks', 'start', 'save', 'setPhotoAside'] as const),
  ...(['choose', 'reopen', 'removeDraft'] as const),
] as const;
export type RecordProcedure = (typeof RECORD_PROCEDURES)[number];
export const changesRecord = (procedure: RecordProcedure): boolean =>
  !(['on', 'get', 'photoLinks'] as RecordProcedure[]).includes(procedure);
/**
 * What the role may do with the record: change it (and read it), read it, or neither. `given` reads
 * it and is the person the checklist was given to.
 */
export const RIGHTS = ['change', 'given', 'read', 'none'] as const;
export type RightOf = (typeof RIGHTS)[number];
export interface RecordCase extends Setting {
  procedure: RecordProcedure;
  right: RightOf;
  session: SessionKind;
}

export const recordCasesOf = (setting: Setting): RecordCase[] =>
  RECORD_PROCEDURES.flatMap((procedure) =>
    RIGHTS.flatMap((right) =>
      SESSIONS.map((session) => ({ ...setting, procedure, right, session })),
    ),
  );

export function expectedOnRecord(c: RecordCase): TemplateOutcome {
  if (c.stage === 'shut') return 'TENANT_LOCKED';
  if (c.stage === 'restricted' && changesRecord(c.procedure)) return 'TENANT_READ_ONLY';
  if (c.feature === 'off' || c.right === 'none') return 'NOT_FOUND';
  if (c.procedure === 'save' && c.right === 'given') return 'ok';
  if (changesRecord(c.procedure) && c.right !== 'change') return 'FORBIDDEN';
  return 'ok';
}

// ---------- erasing ----------

/** The grant and the right on the record: `manager_…` has `manageMembers`. */
export const ERASERS = ['manager_change', 'manager_read', 'manager_none', 'change'] as const;
export type EraserOf = (typeof ERASERS)[number];
export interface EraseCase extends Setting {
  who: EraserOf;
  locked: boolean;
  session: SessionKind;
}

export const eraseCasesOf = (setting: Setting): EraseCase[] =>
  ERASERS.flatMap((who) =>
    [false, true].flatMap((locked) =>
      SESSIONS.map((session) => ({ ...setting, who, locked, session })),
    ),
  );

export function expectedErase(c: EraseCase): TemplateOutcome {
  if (c.stage === 'shut') return 'TENANT_LOCKED';
  if (c.stage === 'restricted') return 'TENANT_READ_ONLY';
  if (c.feature === 'off') return 'NOT_FOUND';
  if (c.who === 'change') return 'FORBIDDEN';
  return c.who === 'manager_none' ? 'NOT_FOUND' : 'ok';
}
