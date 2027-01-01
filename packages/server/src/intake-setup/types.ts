// The shapes of track TIMPCB (docs/design/part-40-settings.md 4.2): what an old system had (the
// wishes), what is proposed for each wish (the set-up items), and the draft operations of the
// builder that come of them. Types only, and the list of problem codes.
import type { DraftOp, FeatureKey, GrantKey } from '@erp/config';
import type { FieldTypeKey } from '@erp/records/model';

export interface WishOption {
  key: string;
  label: string;
  order: number;
  outcome?: 'open' | 'won' | 'lost';
  /** The label is only the id the source has for it: nobody named it, so none is made of it. */
  open?: true;
  /** The person gave the label: it stays when the source names the option later. */
  given?: true;
}
export interface WishField {
  key: string;
  owner: { typeId: string } | { newType: string };
  label: string;
  type: FieldTypeKey | 'other';
  options?: WishOption[];
  target?: { typeId: string } | { newType: string };
  role?: 'stage' | 'pipeline' | 'tags';
}
export interface WishType {
  key: string;
  label: string;
  pluralLabel: string;
}
export interface Wishes {
  language: string;
  types: WishType[];
  fields: WishField[];
  options: { key: string; typeId: string; fieldId: string; options: WishOption[] }[];
  look?: { appName?: string; logoFileId?: string };
}
export type SetupItem = {
  key: string;
  kind: 'type' | 'field' | 'options' | 'look';
  parent?: string;
  label: string;
  detail: string;
  objectId: string;
  optionIds?: Record<string, string>;
  /** By the keys of `optionIds`: null for an option to add whose name is open, else the name given. */
  optionNames?: Record<string, string | null>;
  choice: 'create' | 'map' | 'leave';
  mapTo?: string;
  order?: 'first' | 'last';
  notes: SetupNote[];
};
/** `needs_roles_grant` means the grant `customize`, not `config.edit.roles`; the word is the design's. */
export type SetupNote =
  | 'other_type_exists'
  | 'too_many_options'
  | 'became_text'
  | 'shared_stage'
  | 'names_open'
  | 'needs_roles_grant';

/** The field that holds the stage of a record type (a field key) with its two closing option ids. */
export interface StageHint {
  field: string;
  won: string;
  lost: string;
}
/** What a template says about one record type; `tags` and `owner` are field keys. */
export interface TypeHints {
  stage?: StageHint;
  tags?: string;
  owner?: string;
}
/** By the key of a record type. */
export interface TemplateHints {
  types: Record<string, TypeHints>;
}

export const SETUP_PROBLEMS = [
  'unknown_item',
  'unknown_type',
  'parent_left',
  'target_left',
  'not_fitting',
  'too_many_options',
  'stale',
  'names_open',
  'id_taken',
  'too_large',
] as const;
export type SetupProblemCode = (typeof SETUP_PROBLEMS)[number];

/** Why the item with this key gave no operation. */
export interface SetupProblem {
  key: string;
  code: SetupProblemCode;
}
/** The draft operations of a set-up, with what a person needs to apply them. */
export interface SetupOps {
  batches: DraftOp[][];
  grants: GrantKey[];
  features: FeatureKey[];
  problems: SetupProblem[];
}
