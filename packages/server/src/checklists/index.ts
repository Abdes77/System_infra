// Checklists on any record (docs/design/part-50.md 5.1, track TPREP1): what other modules and the
// procedures use.
//
// The order of locks, for everything here and for every module that calls it inside its own change:
//   1. the command (`claimCommand`);
//   2. the rows of records, by type and id;
//   3. the rows of checklists, by id;
//   4. the rows of files, by id.
// Nothing takes a row that comes before one it holds. A module that locks or attaches a checklist
// (`lockChecklist`, `attachChecklists`) holds the rows of its records before it calls, takes none
// afterwards, and goes through several checklists in the order of their ids. A holder
// (`holders.ts`) is asked under these locks and takes none.
export {
  accessTo,
  type ChecklistCaller,
  type ChecklistPerson,
  type ChecklistRights,
  type HeldChecklist,
  holdChecklist,
  type Subject,
} from './access.ts';
export { attachChecklists } from './attach.ts';
export { type ChecklistBlocked, type ChecklistCan, canOf } from './can.ts';
export { type AnswerTaken, type ChooseInput, type Chosen, chooseAnswer } from './choose.ts';
export { CHECKLIST_ERASED, type ErasedWhich, type Erasure, eraseChecklistsCore } from './erase.ts';
export {
  ERASE_REASONS,
  type EraseReason,
  eraseChecklist,
  eraseChecklists,
} from './erasure.ts';
export {
  CHECKLIST_LOCKED,
  CHECKLIST_REMOVED,
  CHECKLIST_REOPENED,
  lockChecklist,
  type Reopened,
  type ReopenInput,
  removeDraft,
  reopenChecklist,
} from './finish.ts';
export { type ChecklistHolder, type HolderContext, registerChecklistHolder } from './holders.ts';
export {
  type ChecklistChange,
  type ChecklistModule,
  type ChecklistSource,
  type ChecklistSourceContext,
  type EnsureTemplateInput,
  ensureChecklistTemplate,
  listTemplates,
  type OriginTemplate,
  readTemplate,
  registerChecklistModule,
  registerChecklistSource,
  registerSubjectClass,
  type StartableTemplate,
  type SubjectClassContext,
  type SubjectClassReader,
  subjectClassOf,
  type TakeOriginInput,
  type TemplateHead,
  type TemplateRef,
  type TemplateView,
  takeOrigin,
  templateOf,
} from './origins.ts';
export {
  addChecklistPhotos,
  addPhotos,
  CHECKLIST_PHOTO_SET_ASIDE,
  CHECKLIST_PHOTOS_ADDED,
  LINK_FILE_HOLDER,
  type NoPhotoReason,
  PHOTO_LINKS_MAX,
  type PhotoContext,
  type PhotoInput,
  type PhotoLink,
  type PhotoSetAside,
  type PhotosFrom,
  photoLinks,
  photosPossible,
  setPhotoAside,
} from './photos.ts';
export {
  type ChecklistHead,
  type ChecklistReader,
  type ChecklistView,
  checklistOf,
  checklistsOn,
  openChecklist,
  openRecord,
} from './read.ts';
export { REOPEN_REASON_MAX } from './reopenings.ts';
export {
  type AnswerInput,
  CHECKLIST_COMPLETED,
  CHECKLIST_SAVED,
  type SaveAnswer,
  type SavedItem,
  type SaveInput,
  type SaveOutcome,
  saveChecklist,
} from './save.ts';
export { saveChecklistAnswers } from './save-link.ts';
export {
  CHECKLIST_STARTED,
  type ChecklistWriter,
  type StartInput,
  startChecklist,
  startOnRecord,
} from './start.ts';
export {
  archiveTemplate,
  CHECKLIST_TEMPLATE_CHANGED,
  ChecklistConflictError,
  offeredFor,
  publishTemplate,
  type SaveTemplateInput,
  saveTemplate,
  type TemplateAdmin,
  type TemplateChangeInput,
} from './templates.ts';
