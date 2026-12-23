// How the assistant may use a procedure of the client API (docs/design/part-46.md D2, D4 and 4.1):
// one row per procedure, one file per contract group beside this one. The class says what happens,
// whatever a model says: `read` runs; `write` saves something that can be seen and changed back,
// and runs unasked only with a permit; `always` is asked every time; `never` is not offered.
// Files of this folder import types and pure helpers only, so the check `assistant-actions` loads
// them without a server.
import type { TenantContext } from '../../middleware/context.ts';

/** Record ids by record type id: the records an answer was made of. */
// TAS1 joins this with the `Grounds` of `../../ai/grounds.ts` (track T13D), once that is in the tree.
export type Grounds = Record<string, string[]>;

export type CardValue =
  | string
  | number
  | boolean
  | null
  | { amount: number; currency: string }
  | string[];
/** One line of the card that asks: a field's label map or a catalog key, the value, the old one. */
export type CardRow = {
  label?: Record<string, string>;
  labelKey?: string;
  type?: string;
  value: CardValue;
  old?: CardValue;
};
/** What the user's own words or file allow to be saved without asking, change by change. */
export type Permit = {
  source: 'words' | 'file';
  changes: {
    kind: 'create' | 'update';
    typeId: string;
    recordId?: string;
    values: { fieldId: string; value: unknown }[];
    used: boolean;
  }[];
};

export type ActionClass = 'read' | 'write' | 'always' | 'never';
/** The rows of an action's card and the ids it used; `hidden` when the user may not see them. */
export type CardOf = (
  ctx: TenantContext,
  input: unknown,
) => Promise<{ rows: CardRow[]; used: string[] } | 'hidden'>;
/** The index of the permit's change that covers this call, or null. */
export type CoversOf = (permit: Permit | null, input: unknown) => number | null;

export type ActionRule =
  | {
      class: 'read';
      /** One English line for a model: what it does and when to use it; at most 160 characters. */
      about: string;
      /** Synonyms, for finding the action. */
      words?: string[];
      /**
       * The records the output holds. `none`: it can hold no record id and no record's value.
       * `overflow`: it holds values, or an id, of records it does not name with their type; a
       * function answers it for one output of that kind.
       */
      grounds: 'none' | 'overflow' | ((output: unknown, input: unknown) => Grounds | 'overflow');
    }
  | {
      class: 'write' | 'always';
      about: string;
      /**
       * `command`: the input has a `commandId`, and the same one again returns the first result;
       * `safe`: running it twice gives the same state; `once`: neither.
       */
      repeat: 'command' | 'safe' | 'once';
      words?: string[];
      card?: CardOf;
      /** Without it the action never runs unasked. */
      covers?: CoversOf;
    }
  | {
      class: 'never';
      /** One line: why the assistant does not offer it. */
      why: string;
      /** The route of `apps/client/src/router.tsx` where the user does it, when there is one. */
      page?: string;
    };
