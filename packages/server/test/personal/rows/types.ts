// What a file of rows holds (../matrix.test.ts, docs/design/part-47.md section 9). Each track of the
// part has one, `<track id>.ts`, that exports `rows` typed `PersonalRows`: one row for each of its
// procedures of the group `personal`. The matrix takes the procedures from the contract, so one
// without a row fails, and so does a row whose part or kind is not what the contract says.
import type { FeatureKey } from '@erp/config';
import type { PersonalCallKind, PersonalCallPart } from '../../../src/personal/caller.ts';
import type { PersonalWorld, WireAnswer } from '../support.ts';

/** What `seed` made: ids and texts the other members need. */
export type PersonalIds = Readonly<Record<string, string>>;

/** A right answer that is not the one a wrong id gets, with the reason why it is right. */
export interface Differs {
  /** Why whoever is not the owner is served something here: a sentence, read by the reviewer. */
  why: string;
  /** Whether the answer is that right one, and holds nothing of the owner's. */
  holds(answer: WireAnswer, ids: PersonalIds): boolean;
}

export interface PersonalRow {
  /** The part `personalCaller` is asked for; the contract's feature is `personal.<part>`. */
  part: PersonalCallPart;
  /** `read` or `change`, as the contract's `effect`. */
  kind: PersonalCallKind;
  /**
   * Makes the owner's thing, and puts it back when an earlier case changed it: it runs before each
   * case. It writes as the owner, never as anybody else.
   */
  seed(world: PersonalWorld): Promise<PersonalIds>;
  /** The input with which the owner reaches the thing. Everybody who attacks sends this one. */
  input(ids: PersonalIds): unknown;
  /**
   * The same input with an id nobody has. For a procedure whose input names no thing (a list):
   * the input itself; what the attacker then gets must still not pass `control`.
   */
  wrongId(ids: PersonalIds): unknown;
  /**
   * Whether an answer is the owner's: it must hold for the owner and must not hold for the answer
   * to a wrong id, so one that is always true fails.
   */
  control(answer: WireAnswer, ids: PersonalIds): boolean;
  /**
   * The owner's rows, read from the database: what no attack may change. For a `change` the
   * owner's own call must change it, so a state that sees nothing fails.
   */
  state(world: PersonalWorld): Promise<unknown>;
  /**
   * Only for a procedure whose right answer to somebody else is not the one a wrong id gets, such
   * as a page that is shared with the colleague. The other five cases have no exception.
   */
  differs?: {
    /** `changesOwner`: the colleague may change the owner's rows (the reset by an admin). */
    colleague?: Differs & { changesOwner?: true };
    otherTenant?: Differs;
  };
  /**
   * Only for a change that answers everybody the same, so that no `control` can tell the owner's
   * answer from the one to a wrong id: why it does, in a sentence. The matrix then shows by `state`
   * that a wrong id sent by the owner changes nothing and that the owner's own call does.
   */
  sameAnswer?: string;
}

/** The rows of a track by the procedure's path (`personal.fields.list`). */
export type PersonalRows = Readonly<Record<string, PersonalRow>>;

/** What a file of this folder exports. */
export interface PersonalRowsFile {
  rows: PersonalRows;
  /** Features the procedures need beside the four of the part: the world has them on. */
  features?: readonly FeatureKey[];
}
