// `checklists`: checklists on any record (docs/design/part-50.md 6.1, track TPREP1), feature
// `checklists.core`. `checklists.templates.*` are the templates a checklist is started from: any
// member reads them, an administrator (grant `customize`) writes a draft, publishes it as a version
// that never changes, archives a template and takes the document of its origin as a draft.
//
// `doc` is the document of `@erp/preparation` (`ChecklistDoc`) as plain JSON: the server judges it
// with `parseChecklistDoc` and answers with the place of each fault (`doc.sections.0.items.1.key`).
// An id of another workspace is `NOT_FOUND`, a stale `expectedVersion` `CONFLICT` with the reason
// `version`: the client reads the template again. No answer holds a person's id.
//
// Everything else (`checklists.on` to `.erase`) goes by the rights on the records a checklist
// hangs on: whoever may read one of them reads the checklist, whoever may change one changes it; to
// fill it in (`.save`) read is enough for whom it was given to. A record or checklist one may not
// read is `NOT_FOUND`, as one that is not there; `FORBIDDEN` comes only to who may read. `can`
// says what the caller may do; a client works out no right of its own.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema, localizedTextSchema } from '../schemas/config.ts';
import { fileLinkSchema, fileStatusSchema } from '../schemas/files.ts';

const member = { feature: 'checklists.core', scope: 'tenant' } as const;
const admin = { ...member, grant: 'customize' } as const;

/** The most record types, and the most classes, one template names. */
export const CHECKLIST_OFFER_MAX = 100;
/** Characters of a class key and of an origin key. */
export const CHECKLIST_CLASS_KEY_MAX = 100;
export const CHECKLIST_ORIGIN_KEY_MAX = 200;

/** The most photos one call of `checklists.photoLinks` asks for. */
export const CHECKLIST_PHOTO_LINKS_MAX = 60;

/** A template without its document. */
export const checklistTemplateSchema = z.object({
  /** Null for a template of an origin that nobody used or changed yet: `originKey` names it. */
  id: z.string().nullable(),
  originKey: z.string().nullable(),
  name: localizedTextSchema,
  /** The record types it is offered for; none: every type. */
  typeIds: z.array(z.string()),
  /** The classes it is offered for; none: every class. */
  classKeys: z.array(z.string()),
  /** `origin`: it came with the platform, a pack or a module; `own`: written here. */
  from: z.enum(['own', 'origin']),
  /** A template of an origin of which the company has published a version of its own. */
  changed: z.boolean(),
  /** The origin has another document than the one this template last took from it. */
  newerOrigin: z.boolean(),
  /** For `expectedVersion`; null for one that is not written yet. */
  version: z.number().int().nullable(),
  /** The published version that new checklists take; null before the first one. */
  live: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  /** There is a draft that is not published. */
  draft: z.boolean(),
  archived: z.boolean(),
});

const change = z.object({
  commandId: z.string(),
  id: z.string(),
  expectedVersion: z.number().int().min(1),
});
const originKey = z.string().min(1).max(CHECKLIST_ORIGIN_KEY_MAX);

// ---------- checklists ----------

/** A record a checklist hangs on. */
export const checklistSubjectSchema = z.object({ typeId: z.string(), id: z.string() });

/** One member per action of the screens. */
export const checklistCanSchema = z.object({
  fill: z.boolean(),
  choose: z.boolean(),
  complete: z.boolean(),
  reopen: z.boolean(),
  setPhotoAside: z.boolean(),
  removeDraft: z.boolean(),
  erase: z.boolean(),
  report: z.boolean(),
  start: z.boolean(),
});
/** `support`: a support session, for which what needs a person of the company is not there. */
const blocked = z.enum(['support']).nullable();

/** A checklist in the list of a record. */
export const checklistHeadSchema = z.object({
  id: z.string(),
  title: z.string(),
  state: z.enum(['draft', 'complete']),
  /** Nobody changes it any more. */
  locked: z.boolean(),
  /** So many of the `asked` points have an answer. */
  answered: z.number().int(),
  asked: z.number().int(),
  /** The name of who completed it, or started it while it is a draft; null for a former member. */
  who: z.string().nullable(),
  when: z.string(),
});

const answerState = z.enum(['ok', 'remark', 'fail', 'not_applicable']).nullable();
const answerSchema = z.object({
  state: answerState,
  /** The key of an option, a decimal number, a text or a day. */
  value: z.string().nullable(),
  note: z.string().nullable(),
  /** A name; null for an answer through a link and for a former member. */
  by: z.string().nullable(),
  at: z.string(),
});

const itemSchema = z.object({
  key: z.string(),
  kind: z.enum(['check', 'choice', 'number', 'text', 'date', 'photo']),
  label: localizedTextSchema,
  required: z.boolean(),
  answer: answerSchema
    .extend({
      /** The `base` of a save by who saw this answer. */
      version: z.number().int(),
      /** The other answer while two people disagree. */
      rival: answerSchema.nullable(),
    })
    .nullable(),
  photos: z.array(
    z.object({
      id: z.string(),
      fileId: z.string(),
      takenAt: z.string().nullable(),
      addedAt: z.string(),
      from: z.enum(['staff', 'link']),
      scan: fileStatusSchema,
      /** The reason it was set aside. */
      setAside: z.string().nullable(),
    }),
  ),
});

/** A whole checklist. */
export const checklistSchema = z.object({
  id: z.string(),
  templateId: z.string(),
  templateVersionId: z.string(),
  title: z.string(),
  /** The records it hangs on that the caller may read. */
  subjects: z.array(checklistSubjectSchema),
  /** How many more there are. */
  hiddenSubjects: z.number().int(),
  complete: z.boolean(),
  locked: z.boolean(),
  version: z.number().int(),
  sections: z.array(
    z.object({ key: z.string(), label: localizedTextSchema, items: z.array(itemSchema) }),
  ),
  /** The document it was started from (`ChecklistDoc`), with the rules of each point. */
  doc: jsonObjectSchema,
});

export const checklists = {
  /** The checklists of a record, the newest first. */
  on: procedure({ ...member, effect: 'read' })
    .input(z.object({ subject: checklistSubjectSchema }))
    .output(
      z.object({
        checklists: z.array(checklistHeadSchema.extend({ can: checklistCanSchema })),
        /** What the caller may do on the record itself. */
        can: checklistCanSchema.pick({ start: true }),
        blocked,
      }),
    ),

  /**
   * One checklist, and why it was opened again (`reopenings`, the newest 100, the newest first; `by` is
   * a name, null for who is no member any more); with `historyOf`, the key of a point, also the
   * earlier answers of that point, the newest 100 (`unknown_item` for a key that is none).
   */
  get: procedure({ ...member, effect: 'read' })
    .input(z.object({ id: z.string(), historyOf: z.string().optional() }))
    .output(
      z.object({
        checklist: checklistSchema,
        can: checklistCanSchema,
        blocked,
        /** Null when it was not asked for. */
        history: z
          .array(answerSchema.extend({ why: z.enum(['replaced', 'not_chosen', 'third']) }))
          .nullable(),
        reopenings: z.array(
          z.object({ reason: z.string(), by: z.string().nullable(), at: z.string() }),
        ),
      }),
    ),

  /**
   * Starts a checklist on a record the caller may change. The client makes `id`: the same id again
   * for the same record and template answers `repeated`, for others `NOT_FOUND`. A template by id or
   * by origin must be offered for the record (`not_offered`); an exact published version may
   * always be started.
   */
  start: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        template: z.union([
          z.strictObject({ templateId: z.string() }),
          z.strictObject({ versionId: z.string() }),
          z.strictObject({ originKey }),
        ]),
        subject: checklistSubjectSchema,
      }),
    )
    .output(z.object({ id: z.string(), repeated: z.boolean() })),

  /**
   * Saves answers and photos, at most 100 of each and 256 kB together (`too_large`). `base` is the
   * version of the answer the caller saw, null or 0 for none. The outcome of each answer: `stored`;
   * `same` as the stored one, which the caller had not seen (with the `base` of the stored one it is
   * `stored` again); `rival` beside the answer of somebody else, until one is chosen;
   * `kept_in_history`. `version` is that of the stored answer now: after `rival` and
   * `kept_in_history` it is an answer the caller has not seen, so read the checklist before that
   * point is saved again. One answer or photo that does not fit refuses the whole call, as do
   * `locked` and `complete`.
   *
   * `complete` is refused with `reason` and `missing`; what was saved in the call stays saved. The
   * same `commandId` again writes nothing and answers the state as it is now, `repeated`: an answer
   * that is `kept_in_history` there is neither the stored one nor the rival, and is sent again as a
   * new command.
   */
  save: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        answers: z.array(
          z.object({
            itemKey: z.string(),
            base: z.number().int().min(0).nullable(),
            state: answerState,
            value: z.string().nullable(),
            note: z.string().nullable(),
            /** By the clock of the device; a time that is still to come counts as now. */
            answeredAt: z.string(),
          }),
        ),
        photos: z.array(
          z.object({
            /** Made by the client: the same id again is the same photo. */
            id: z.string(),
            itemKey: z.string(),
            fileId: z.string(),
            takenAt: z.string().nullable(),
          }),
        ),
        complete: z.boolean().optional(),
      }),
    )
    .output(
      z.object({
        /** Of the checklist. */
        version: z.number().int(),
        complete: z.boolean(),
        items: z.array(
          z.object({
            itemKey: z.string(),
            /** 0: the point has no answer. */
            version: z.number().int(),
            outcome: z.enum(['stored', 'same', 'rival', 'kept_in_history']),
          }),
        ),
        /** What stands between the checklist and "complete", in the order of its document. */
        missing: z.array(
          z.object({
            itemKey: z.string(),
            missing: z.enum(['answer', 'note', 'photo', 'two_answers']),
          }),
        ),
        reason: z.enum(['missing', 'two_answers']).nullable(),
        repeated: z.boolean(),
      }),
    ),

  /**
   * An address of 60 seconds for each of these photos of one checklist, in the order asked. A photo
   * that is not shown has the reason instead: `unknown` no photo of this checklist, `scanning` its
   * file is still being checked, `refused` the check refused it or its bytes are gone,
   * `no_photos_here` the workspace has no `files.attachments` or no file store.
   */
  photoLinks: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        id: z.string(),
        photoIds: z.array(z.string()).max(CHECKLIST_PHOTO_LINKS_MAX),
      }),
    )
    .output(
      z.object({
        photos: z.array(
          z.union([
            fileLinkSchema,
            z.object({ reason: z.enum(['unknown', 'scanning', 'refused', 'no_photos_here']) }),
          ]),
        ),
      }),
    ),

  /**
   * Sets a photo aside with a reason, 1 to 2,000 characters: it stays, is marked and counts no more.
   * For who may change the checklist, until it is locked (`locked`). One that is set aside already
   * keeps its first reason, which the answer holds.
   */
  setPhotoAside: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        photoId: z.string(),
        reason: z.string(),
      }),
    )
    .output(z.object({ photoId: z.string(), setAside: z.string() })),

  /**
   * Decides between the two answers of a point: `take` is the one that stands from then on, the other
   * is an earlier answer. For who may change the checklist, while it is a draft (`complete`,
   * `locked`). `expectedVersion` is the version of the answer as it was shown: `CONFLICT` with the
   * reason `version` when either of the two is another one by now, `no_second_answer` for a point
   * without two. Answers the version of the checklist and of the answer, as `.save` does; a
   * repeated command those of now.
   */
  choose: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        itemKey: z.string(),
        take: z.enum(['stored', 'rival']),
        expectedVersion: z.number().int().min(1),
      }),
    )
    .output(
      z.object({
        version: z.number().int(),
        itemKey: z.string(),
        answerVersion: z.number().int(),
      }),
    ),

  /**
   * Opens a complete checklist again, with a reason of 1 to 500 characters (`empty`, `too_long`,
   * `characters`), which `.get` answers from then on: it is a draft then. For
   * a person who may change it, never for an API key (`FORBIDDEN`). `expectedVersion` is the version
   * of the checklist, a stale one is `CONFLICT` with the reason `version`. Refused with `locked`,
   * `draft`, and `belongs_to_step` while what was finished with it is not opened itself. A repeated
   * command answers the state of now.
   */
  reopen: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        reason: z.string(),
        expectedVersion: z.number().int().min(1),
      }),
    )
    .output(z.object({ version: z.number().int(), complete: z.boolean() })),

  /**
   * Removes a draft with its answers and photos, for good. For who may change it, while everything on
   * it is from themself (`not_only_yours`: an answer or photo of somebody else, of a link or of an
   * API key, or somebody else's reason) and nothing that runs or is finished has it (`belongs_to_step`). `complete` and
   * `locked` for one that is no draft.
   */
  removeDraft: procedure({ ...member, effect: 'change' })
    .input(z.object({ commandId: z.string(), id: z.string() }))
    .output(z.object({ id: z.string() })),

  /**
   * Erases a checklist at once with its answers, earlier answers, photos and reports, a complete and a
   * locked one too, whatever else it hangs on. For who manages the members and may read it, and for a
   * person only. The reason is one of four and never typed text, for it stands in the audit log for
   * good. `records` is how many records referred to it, those the caller may not read included; 0 for
   * a command that was carried out before.
   */
  erase: procedure({ ...member, grant: 'manageMembers', effect: 'change' })
    .input(
      z.object({
        commandId: z.string(),
        id: z.string(),
        reason: z.enum(['person_asked', 'by_mistake', 'not_needed', 'other']),
      }),
    )
    .output(z.object({ id: z.string(), records: z.number().int().min(0) })),

  templates: {
    /**
     * Every template of the workspace, archived ones too, and those of the origins that are not
     * written yet.
     */
    list: procedure({ ...member, effect: 'read' }).output(
      z.object({ templates: z.array(checklistTemplateSchema) }),
    ),

    /**
     * One template with the document of its live version and its draft. An origin that is not
     * written yet answers its own document as `doc`.
     */
    get: procedure({ ...member, effect: 'read' })
      .input(z.union([z.strictObject({ id: z.string() }), z.strictObject({ originKey })]))
      .output(
        z.object({
          template: checklistTemplateSchema,
          doc: jsonObjectSchema.nullable(),
          draft: jsonObjectSchema.nullable(),
        }),
      ),

    /**
     * Writes the draft. `expectedVersion` null makes a new template with the `id` the client made
     * (`too_large` at the limit `checklists.templates`). The name and where the template is offered
     * hold at once; the document holds from `publish` on.
     */
    save: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          commandId: z.string(),
          id: z.string(),
          expectedVersion: z.number().int().min(1).nullable(),
          name: localizedTextSchema,
          typeIds: z.array(z.string()).max(CHECKLIST_OFFER_MAX),
          classKeys: z
            .array(z.string().min(1).max(CHECKLIST_CLASS_KEY_MAX))
            .max(CHECKLIST_OFFER_MAX),
          doc: jsonObjectSchema,
        }),
      )
      .output(checklistTemplateSchema),

    /**
     * Makes the draft the live version. A document that was published before gets no second version.
     * `keys_changed` names each item or option whose key meant something else in a published
     * version.
     */
    publish: procedure({ ...admin, effect: 'change' })
      .input(change)
      .output(checklistTemplateSchema),

    /** Hides the template from starting, or brings it back; checklists under way keep it. */
    archive: procedure({ ...admin, effect: 'change' })
      .input(change.extend({ archived: z.boolean() }))
      .output(checklistTemplateSchema),

    /**
     * Takes the present document of the origin as the draft, in the place of a draft that is
     * there. `expectedVersion` null: only when no draft and no version of the company's own is there.
     */
    takeOrigin: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          commandId: z.string(),
          originKey,
          expectedVersion: z.number().int().min(1).nullable(),
        }),
      )
      .output(checklistTemplateSchema),
  },
};
