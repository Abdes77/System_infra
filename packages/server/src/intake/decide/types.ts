// The types the functions of this folder share (docs/design/part-40-changes.md 4.2, D3 to D8, D13
// and 5.4). They decide what a run of an import does with a source's rows and fields, from plain
// values: no database, no clock. No runtime code here.
import type { FieldTypeKey, FieldValue, Money } from '@erp/records/model';

/** A value in the stored form of docs/contracts/records.md 2.2; `null`: no value. */
export type Stored = FieldValue | null;
/** Which side a field changed on both sides goes to; `ask` leaves it to a person. */
export type Wins = 'source' | 'here' | 'ask';
/** What is known about one field of one record before it is decided. */
export interface FieldFacts {
  fieldId: string;
  required: boolean;
  /** What the plan says; `null`: nothing said. */
  wins: Wins | null;
  /** `read: false`: the value could not be read, or its option is unknown. */
  source: { read: true; value: Stored } | { read: false };
  here: Stored;
  /** `fieldHash` of the source's value both sides last agreed on, or `null`: not known. */
  base: string | null;
}
/** What happens to one field, and the base its link keeps from now on. */
export type FieldAnswer = {
  fieldId: string;
  does: 'same' | 'take' | 'keep' | 'ask';
  base: string | null;
  /** A first match keeps the value here although the source has another one. */
  differs: boolean;
  /** The take empties a value here. */
  cleared: boolean;
  /** The take fills an empty field here. */
  filled: boolean;
  issue: 'required_empty' | null;
};
/** What happens to one record: its fields' answers in the order they were given. */
export interface RecordAnswer {
  outcome: 'update' | 'same' | 'conflict';
  answers: FieldAnswer[];
}

/** The field types a match rule may name. */
export type MatchType = Extract<FieldTypeKey, 'email' | 'phone' | 'url' | 'text' | 'number'>;
/** The rows of one object without a link, and who holds their keys here. */
export interface MatchInput {
  /** `keys`: one per match field, in the order of the rule. */
  rows: readonly { rowNo: number; keys: readonly (string | null)[] }[];
  /** Per match field: key hash to the ids of the records that have it. */
  holders: readonly ReadonlyMap<string, readonly string[]>[];
  /** Records that have a link of the object already (design D7). */
  taken: ReadonlySet<string>;
}
/** Which record a row may be; `by` is the index of the match field that found it. */
export type RowMatch =
  | { found: 'none' }
  | { found: 'one'; recordId: string; by: number }
  | { found: 'several_records'; recordIds: string[] }
  | { found: 'several_rows'; recordId: string };

/** What a run would do to one object. A caller may count the last 24 hours together with the run. */
export interface GateObjectCounts {
  object: string;
  /** Links the object had before the run. */
  links: number;
  /** Records that would change. */
  updates: number;
  /** New records. */
  creates: number;
  /** Field values the run would write, those it empties included. */
  values: number;
  /** Of `values`, those it empties. */
  cleared: number;
  /** Rows read. */
  rows: number;
  /** Rows with a problem. */
  problems: number;
}
/** The counts of every object of a run. */
export interface GateCounts {
  objects: readonly GateObjectCounts[];
}
/** What the gate must know beside the counts of the run. */
export interface GateFacts {
  /** Open holds the project would have after the run. */
  openHolds: number;
}
/** Reasons in the counts. `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job. */
export type GateReason =
  | 'many_updates'
  | 'many_cleared'
  | 'many_new'
  | 'many_problems'
  | 'many_questions';
/** Whether a run may write unseen, or why a person must look first. */
export type GateAnswer = { go: true } | { go: false; reasons: GateReason[] };

/** One money field of one row; `open`: the field was kept here or is asking. */
export interface MoneyPair {
  source: Money | null;
  here: Money | null;
  open: boolean;
}
/** One row of the source, as the comparison at the end sees it. */
export interface CompareRow {
  /** Linked and here; linked and not here for this person; no link. */
  link: 'here' | 'away' | 'none';
  /** An open hold: `ambiguous_match`, `several_rows`, `suggested` or `retry`. */
  held: boolean;
  /** The reason code of a skip. */
  skipped: string | null;
  /** One per entry of `moneyFieldIds`, in that order. */
  money: readonly MoneyPair[];
}
/** One object of the source beside its records here. */
export interface CompareInput {
  /** Rows the run read in the source, counted by the reader. */
  read: number;
  rows: Iterable<CompareRow>;
  /** At most 10. */
  moneyFieldIds: readonly string[];
  /** The last four are shown as given. */
  vendorCount: number | null;
  goneThere: number;
  onlyHere: number;
  openFields: number;
}
/** Shown as numbers; whether sums are equal is decided on the exact ones. */
export interface MoneySum {
  currency: string;
  source: number;
  linked: number;
  here: number;
}
/** The comparison of one object: disjoint groups of rows, and the sums of its money fields. */
export interface ObjectComparison {
  read: number;
  linked: number;
  notHere: number;
  held: number;
  skipped: Record<string, number>;
  /** What no group explains; never rounded or cut. */
  unexplained: number;
  vendorCount: number | null;
  goneThere: number;
  onlyHere: number;
  openFields: number;
  money: { fieldId: string; open: number; sums: MoneySum[] }[];
  /**
   * `unexplained` is 0, and for every money field the sums of the linked rows are equal on both
   * sides in every currency or at least one linked row has the field open. The sum of the whole
   * source is shown, not compared.
   */
  agrees: boolean;
}
