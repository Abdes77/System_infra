// The condition editor: its types (autobuild/steps/TUI02-CONDITION.md, "Types"). No React here.
import type { LocalizedText } from '@erp/i18n';
import type { Expr, Literal } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';

export interface ConditionField {
  id: string; // a field id, or the name of a system field ('id', 'ownerId', 'createdAt', …)
  type: FieldTypeKey; // system fields: 'ownerId', 'createdBy', 'updatedBy' are 'user'; dates 'dateTime'; 'id' is 'reference'
  name: LocalizedText | string; // string: already in the reader's language (records:list.system.<id>)
  options?: readonly { id: string; label?: LocalizedText }[] | undefined;
  targetTypeId?: string | undefined; // reference, multiReference; for 'id' the record type itself
}
export interface ConditionVariable {
  name: string; // 'user.orgUnitsBelow', 'user.id', 'now', or a name the caller's own server knows
  kind: 'value' | 'list'; // 'list' stands only as an entry of the right side of `in`; 'value' wherever a value may
  label: string; // in the reader's language
  mayBeEmpty: boolean; // true for the units, the units below, the primary unit, the groups and the portal record of a person
  fits(field: ConditionField): boolean;
}
export interface ConditionLookups {
  // each absent: the editor takes the id as text and says what kind of id it is
  units?: readonly { id: string; label: string; depth: number; archived: boolean }[] | undefined;
  people?:
    | {
        search(text: string): Promise<readonly { id: string; name: string }[]>;
        names(ids: readonly string[]): Promise<Readonly<Record<string, string>>>;
      }
    | undefined;
  recordLabels?:
    | ((typeId: string, ids: readonly string[]) => Promise<Readonly<Record<string, string>>>)
    | undefined;
}

export interface Line {
  field: string;
  operator: string;
  value?: unknown;
} // react-querybuilder's rule
export interface Lines {
  combinator: 'and' | 'or';
  not?: boolean;
  rules: (Line | Lines)[];
}

export type ConditionChange =
  | { status: 'complete'; value: Expr } // every line complete, accepted by `check`
  | { status: 'empty' } // no line at all: the caller decides what that means
  | { status: 'incomplete'; open: number }; // `open` lines are not finished: nothing may be stored

export type WordsValue = { value: Literal | null } | { var: string } | { field: string };
export type WordsNode =
  | { kind: 'all' | 'any'; items: WordsNode[] } // and, or; an empty 'any' reads "never", an empty 'all' "always"
  | { kind: 'not'; item: WordsNode }
  | { kind: 'line'; field: string | null; op: string; values: WordsValue[] | null }
  | { kind: 'unknown' }; // a condition nobody here can read: "a condition this page does not know"

/** Every name the words may use. An id that has none is said in a neutral sentence; no raw id is ever shown. */
export interface ConditionNames {
  fields: Readonly<
    Record<
      string,
      {
        name: string;
        type: FieldTypeKey;
        targetTypeId?: string;
        options?: Readonly<Record<string, string>>;
      }
    >
  >;
  variables: Readonly<Record<string, string>>; // variable name to its words
  units?: Readonly<Record<string, string>>;
  people?: Readonly<Record<string, string>>;
  records?: Readonly<Record<string, string>>; // record id to its label, all types together; a file's or a legal entity's too
}
/** What to look up for a condition before it is shown. */
export interface ConditionIds {
  units: string[];
  people: string[];
  records: Record<string, string[]> /* by record type */;
}
